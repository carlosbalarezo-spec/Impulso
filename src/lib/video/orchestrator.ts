import { randomUUID } from 'node:crypto';
import type { Candidate, EditorialPackage } from '../db';
import { buildVideoManifestFromEditorial, type SupportedScriptDuration } from './manifestBuilder';
import { VideoProjectRepository } from './repository';
import { findAssetTask, updateAssetTask } from './taskUtils';
import { validateVideoManifest } from './stateMachine';
import type {
  AssetTask,
  ProductionCostRecord,
  StateTransition,
  StructuredPipelineError,
  VideoArtifact,
  VideoProjectManifest,
  VideoProjectRecord,
} from './types';

export interface AssetTaskRunnerContext {
  project: VideoProjectRecord;
  task: AssetTask;
  signal: AbortSignal;
}

export interface AssetTaskRunResult {
  artifact?: VideoArtifact;
  cost?: ProductionCostRecord;
  logs: string[];
}

export interface AssetTaskRunner {
  readonly name: string;
  supports(task: AssetTask): boolean;
  estimateCost?(context: Omit<AssetTaskRunnerContext, 'signal'>): Promise<ProductionCostRecord | undefined>;
  run(context: AssetTaskRunnerContext): Promise<AssetTaskRunResult>;
}

export class OrchestrationError extends Error {
  constructor(
    public readonly code:
      | 'EDITORIAL_PACKAGE_NOT_FOUND'
      | 'CANDIDATE_NOT_FOUND'
      | 'INVALID_STATE'
      | 'INVALID_TASK_GRAPH'
      | 'TASK_NOT_FOUND'
      | 'TASK_NOT_RUNNABLE'
      | 'ADAPTER_UNAVAILABLE'
      | 'RETRY_EXHAUSTED'
      | 'BUDGET_EXCEEDED'
      | 'TASK_ALREADY_RUNNING',
    message: string,
  ) {
    super(message);
    this.name = 'OrchestrationError';
  }
}

export interface TaskGraphValidation {
  valid: boolean;
  errors: string[];
  runnableTaskIds: string[];
}

export function validateTaskGraph(project: VideoProjectRecord): TaskGraphValidation {
  const tasks = project.manifest.scenes.flatMap((scene) => scene.assetTasks);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const errors: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const visit = (task: AssetTask): void => {
    if (visiting.has(task.id)) {
      errors.push(`Dependency cycle includes task ${task.id}`);
      return;
    }
    if (visited.has(task.id)) return;
    visiting.add(task.id);
    for (const dependencyId of task.dependencyTaskIds) {
      const dependency = byId.get(dependencyId);
      if (!dependency) errors.push(`Task ${task.id} references missing dependency ${dependencyId}`);
      else visit(dependency);
    }
    visiting.delete(task.id);
    visited.add(task.id);
  };
  tasks.forEach(visit);
  const runnableTaskIds = tasks
    .filter((task) =>
      task.status === 'ready' &&
      task.dependencyTaskIds.every((dependencyId) => byId.get(dependencyId)?.status === 'completed'),
    )
    .map((task) => task.id);
  return { valid: errors.length === 0, errors: [...new Set(errors)], runnableTaskIds };
}

export function aggregateProjectCosts(project: VideoProjectRecord): {
  currency: string | undefined;
  knownAmount: number;
  unknownRecords: number;
} {
  const currencies = new Set(project.costs.map((cost) => cost.currency));
  const currency = currencies.size === 1 ? [...currencies][0] : project.budget?.currency;
  const knownAmount = project.costs.reduce(
    (sum, cost) => sum + (cost.actualCost ?? cost.estimatedCost ?? 0),
    0,
  );
  return {
    currency,
    knownAmount: Math.round(knownAmount * 10000) / 10000,
    unknownRecords: project.costs.filter(
      (cost) => cost.actualCost === undefined && cost.estimatedCost === undefined,
    ).length,
  };
}

function structuredError(
  error: unknown,
  stage: string,
  now: string,
): StructuredPipelineError {
  const message = error instanceof Error ? error.message : 'Unknown task failure';
  return {
    code: error instanceof OrchestrationError ? error.code : 'TASK_EXECUTION_FAILED',
    message,
    stage,
    recoverable: !(error instanceof OrchestrationError) ||
      !['BUDGET_EXCEEDED', 'INVALID_TASK_GRAPH'].includes(error.code),
    occurredAt: now,
  };
}

export class VideoOrchestrationService {
  private readonly activeTasks = new Map<string, AbortController>();

  constructor(
    private readonly repository: VideoProjectRepository,
    private readonly editorialPackageById: (id: string) => EditorialPackage | undefined,
    private readonly candidateById: (id: string) => Candidate | undefined,
    private readonly runners: readonly AssetTaskRunner[] = [],
    private readonly options: {
      id?: () => string;
      now?: () => string;
      maxRetries?: number;
    } = {},
  ) {}

  private get id(): () => string {
    return this.options.id ?? randomUUID;
  }

  private get now(): () => string {
    return this.options.now ?? (() => new Date().toISOString());
  }

  createProject(input: {
    projectId: string;
    editorialPackageId: string;
    duration: SupportedScriptDuration;
    actor: StateTransition['actor'];
    budget?: VideoProjectRecord['budget'];
  }): VideoProjectRecord {
    const pkg = this.editorialPackageById(input.editorialPackageId);
    if (!pkg) {
      throw new OrchestrationError('EDITORIAL_PACKAGE_NOT_FOUND', 'Editorial package was not found');
    }
    const candidate = this.candidateById(pkg.candidateId);
    if (!candidate) throw new OrchestrationError('CANDIDATE_NOT_FOUND', 'Candidate was not found');
    const manifest = buildVideoManifestFromEditorial({
      projectId: input.projectId,
      editorialPackage: pkg,
      candidate,
      duration: input.duration,
      now: this.now(),
    });
    let project = this.repository.create(manifest, input.actor, {
      budget: input.budget,
      reason: `Created from approved editorial package ${pkg.id}`,
    });
    project = this.repository.transition(
      project.id,
      'manifest_draft',
      { actor: input.actor, reason: 'Versioned video manifest generated' },
      project.revision,
    );
    return this.repository.transition(
      project.id,
      'manifest_review',
      { actor: input.actor, reason: 'Manifest ready for production approval' },
      project.revision,
    );
  }

  approveProduction(
    projectId: string,
    actor: StateTransition['actor'],
    expectedRevision: number,
  ): VideoProjectRecord {
    const project = this.repository.require(projectId);
    if (project.pipelineState !== 'manifest_review') {
      throw new OrchestrationError('INVALID_STATE', 'Project must be in manifest_review');
    }
    const validation = validateVideoManifest(project.manifest);
    if (!validation.valid) {
      throw new OrchestrationError('INVALID_STATE', validation.errors.join('; '));
    }
    return this.repository.transition(
      projectId,
      'approved_for_production',
      { actor, reason: 'Manifest explicitly approved for production' },
      expectedRevision,
    );
  }

  reviseManifest(
    projectId: string,
    manifest: VideoProjectManifest,
    actor: StateTransition['actor'],
    expectedRevision: number,
  ): VideoProjectRecord {
    let project = this.repository.require(projectId);
    if (project.pipelineState === 'manifest_review' || project.pipelineState === 'rejected') {
      project = this.repository.transition(
        projectId,
        'manifest_draft',
        { actor, reason: 'Manifest returned for a new version' },
        expectedRevision,
      );
    } else if (project.pipelineState !== 'manifest_draft') {
      throw new OrchestrationError(
        'INVALID_STATE',
        'Manifest can only be revised from draft, review or rejected state',
      );
    }
    project = this.repository.replaceManifest(projectId, manifest, project.revision);
    return this.repository.transition(
      projectId,
      'manifest_review',
      { actor, reason: `Manifest version ${manifest.version} ready for review` },
      project.revision,
    );
  }

  planAssets(
    projectId: string,
    actor: StateTransition['actor'],
    expectedRevision: number,
  ): VideoProjectRecord {
    const project = this.repository.require(projectId);
    if (project.pipelineState !== 'approved_for_production') {
      throw new OrchestrationError('INVALID_STATE', 'Project must be approved for production');
    }
    const graph = validateTaskGraph(project);
    if (!graph.valid) {
      throw new OrchestrationError('INVALID_TASK_GRAPH', graph.errors.join('; '));
    }
    return this.repository.transition(
      projectId,
      'asset_planning',
      {
        actor,
        reason: 'Asset task graph validated and scheduled',
        logs: [`runnable_tasks=${graph.runnableTaskIds.length}`],
      },
      expectedRevision,
    );
  }

  retryTask(
    projectId: string,
    taskId: string,
    expectedRevision: number,
  ): VideoProjectRecord {
    const maxRetries = this.options.maxRetries ?? 3;
    return this.repository.update(projectId, expectedRevision, (project) =>
      updateAssetTask(project, taskId, (task) => {
        if (task.status !== 'failed' && task.status !== 'cancelled') {
          throw new OrchestrationError('TASK_NOT_RUNNABLE', 'Only failed or cancelled tasks can retry');
        }
        if (!task.error?.recoverable || task.retryCount >= maxRetries) {
          throw new OrchestrationError('RETRY_EXHAUSTED', 'Task cannot be retried');
        }
        return {
          ...task,
          status: 'ready',
          retryCount: task.retryCount + 1,
          error: undefined,
          updatedAt: this.now(),
        };
      }),
    );
  }

  async executeTask(
    projectId: string,
    taskId: string,
    expectedRevision: number,
  ): Promise<VideoProjectRecord> {
    const activeKey = `${projectId}:${taskId}`;
    if (this.activeTasks.has(activeKey)) {
      throw new OrchestrationError('TASK_ALREADY_RUNNING', 'Task is already running');
    }
    const project = this.repository.require(projectId);
    const located = findAssetTask(project, taskId);
    if (!located) throw new OrchestrationError('TASK_NOT_FOUND', 'Asset task was not found');
    const graph = validateTaskGraph(project);
    if (!graph.valid) throw new OrchestrationError('INVALID_TASK_GRAPH', graph.errors.join('; '));
    if (!graph.runnableTaskIds.includes(taskId)) {
      throw new OrchestrationError('TASK_NOT_RUNNABLE', 'Task dependencies are incomplete');
    }
    const runner = this.runners.find((candidate) => candidate.supports(located.task));
    if (!runner) throw new OrchestrationError('ADAPTER_UNAVAILABLE', 'No adapter supports this task');
    const estimate = await runner.estimateCost?.({ project, task: located.task });
    this.assertWithinBudget(project, estimate);

    const running = this.repository.update(projectId, expectedRevision, (current) =>
      updateAssetTask(current, taskId, (task) => ({
        ...task,
        status: 'running',
        updatedAt: this.now(),
      })),
    );
    const controller = new AbortController();
    this.activeTasks.set(activeKey, controller);
    try {
      const latestTask = findAssetTask(running, taskId)?.task;
      if (!latestTask) throw new OrchestrationError('TASK_NOT_FOUND', 'Running task disappeared');
      const result = await runner.run({ project: running, task: latestTask, signal: controller.signal });
      return this.repository.update(projectId, running.revision, (current) => {
        if (result.artifact) {
          if (result.artifact.projectId !== projectId) {
            throw new Error('Task artifact project ID mismatch');
          }
          if (current.artifacts.some((artifact) => artifact.id === result.artifact?.id)) {
            throw new Error(`Task artifact already exists: ${result.artifact.id}`);
          }
        }
        if (result.cost) {
          if (result.cost.projectId !== projectId) throw new Error('Task cost project ID mismatch');
          if (current.costs.some((cost) => cost.id === result.cost?.id)) {
            throw new Error(`Task cost already exists: ${result.cost.id}`);
          }
        }
        let updated = updateAssetTask(current, taskId, (task) => ({
          ...task,
          status: 'completed',
          output: result.artifact ? {
            artifactId: result.artifact.id,
            kind: result.artifact.mediaMetadata.hasVideo ? 'video' : 'other',
            checksumSha256: result.artifact.checksumSha256,
            metadata: structuredClone(result.artifact.mediaMetadata),
          } : task.output,
          error: undefined,
          updatedAt: this.now(),
        }));
        if (result.artifact) updated = { ...updated, artifacts: [...updated.artifacts, result.artifact] };
        if (result.cost) updated = { ...updated, costs: [...updated.costs, result.cost] };
        return updated;
      });
    } catch (error) {
      const failure = structuredError(error, `asset_task:${taskId}`, this.now());
      return this.repository.update(projectId, running.revision, (current) => ({
        ...updateAssetTask(current, taskId, (task) => ({
          ...task,
          status: controller.signal.aborted ? 'cancelled' : 'failed',
          error: failure,
          updatedAt: this.now(),
        })),
        lastError: failure,
      }));
    } finally {
      this.activeTasks.delete(activeKey);
    }
  }

  cancelTask(projectId: string, taskId: string): boolean {
    const controller = this.activeTasks.get(`${projectId}:${taskId}`);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  private assertWithinBudget(
    project: VideoProjectRecord,
    estimate: ProductionCostRecord | undefined,
  ): void {
    if (!project.budget || !estimate?.estimatedCost) return;
    if (estimate.currency !== project.budget.currency) {
      throw new OrchestrationError('BUDGET_EXCEEDED', 'Cost currency does not match project budget');
    }
    const totals = aggregateProjectCosts(project);
    if (totals.knownAmount + estimate.estimatedCost > project.budget.maximumAmount) {
      throw new OrchestrationError('BUDGET_EXCEEDED', 'Estimated task cost exceeds project budget');
    }
  }
}
