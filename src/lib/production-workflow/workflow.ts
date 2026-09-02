import crypto from 'crypto';
import { GraphExecutor, GraphKernelError, InMemoryCheckpointStore, InMemoryEventStore, cloneJson, isJsonObject, type CheckpointStore, type EventStore, type GraphCheckpoint, type GraphRunSnapshot, type JsonObject, type ReviewAction, type ReviewTask } from '../graph-kernel';
import type { ProfileAnamnesisOperationalPersistence } from '../profile-anamnesis/postgresOperationalStores';
import { createProductionNodeRegistry } from './handlers';
import { compileProductionGraph, PRODUCTION_INITIAL_STATE_SUFFIX } from './graph';
import type { ProductionRepository } from './repository';
import type { ApprovedScriptPort, ProductionAdapter, ProductionIdFactory, ProductionScope, ProductionVideoSpec, ResolveProductionReviewCommand, ScriptVersionRecord, SubmitMediaCommand } from './types';
import { stablePackageHash } from './validation';

export class CryptoProductionIdFactory implements ProductionIdFactory { next(prefix: string): string { return `${prefix}-${crypto.randomUUID()}`; } }

export class ProductionWorkflow {
  private readonly graph = compileProductionGraph();
  private readonly events: EventStore;
  private readonly checkpoints: CheckpointStore;
  private readonly operational?: ProfileAnamnesisOperationalPersistence;

  constructor(
    private readonly repository: ProductionRepository,
    private readonly scripts: ApprovedScriptPort,
    private readonly adapter: ProductionAdapter,
    private readonly ids: ProductionIdFactory,
    private readonly now: () => string = () => new Date().toISOString(),
    stores: { events?: EventStore; checkpoints?: CheckpointStore; operational?: ProfileAnamnesisOperationalPersistence } = {},
  ) {
    this.operational = stores.operational;
    this.events = stores.operational?.events ?? stores.events ?? new InMemoryEventStore();
    this.checkpoints = stores.operational?.checkpoints ?? stores.checkpoints ?? new InMemoryCheckpointStore();
  }

  async start(scope: ProductionScope, graphRunId: string, script: ScriptVersionRecord, videoSpec: ProductionVideoSpec): Promise<GraphRunSnapshot> {
    await this.prepareRun(scope, graphRunId);
    if (this.checkpoints.latest(graphRunId)) return this.inspect(graphRunId);
    const input = jsonObject({ tenantId: scope.tenantId, userId: scope.userId, profileId: scope.profileId, graphRunId, scriptVersionId: script.id, scriptImmutableHash: script.immutableHash, videoSpec, idempotencyKey: `${graphRunId}:package` });
    const snapshot = await this.executor(script).start(input, {
      graphRunId, tenantId: scope.tenantId, profileId: scope.profileId, id: (prefix) => this.ids.next(prefix), now: this.now,
      initialState: { tenantId: scope.tenantId, userId: scope.userId, profileId: scope.profileId, graphRunId, scriptVersionId: script.id, scriptImmutableHash: script.immutableHash, ...PRODUCTION_INITIAL_STATE_SUFFIX },
    });
    await this.commit(scope, snapshot);
    await this.sync(scope, snapshot);
    return snapshot;
  }

  async resolvePlan(scope: ProductionScope, command: ResolveProductionReviewCommand): Promise<GraphRunSnapshot> {
    return this.resolveReview(scope, command, 'production_plan_approval_gate', 'production_reviewer', command.action === 'approve' ? 'await_media' : 'terminal_review_action');
  }

  async submitMedia(scope: ProductionScope, command: SubmitMediaCommand): Promise<GraphRunSnapshot> {
    await this.prepareRun(scope, command.graphRunId);
    requireRole(scope, 'production_operator');
    const script = await this.scriptForRun(scope, command.graphRunId);
    const task = this.requireTask(command.graphRunId, command.reviewTaskId, 'media_validation_gate');
    const snapshot = await this.executor(script).resolveReview(command.graphRunId, task.id, {
      action: command.action, reviewerId: scope.userId, reviewerRole: 'production_operator', notes: command.notes,
      payload: jsonObject({ route: command.action === 'edit_and_approve' ? 'validate_media' : 'terminal_review_action', reviewTaskId: task.id, media: command.media, idempotencyKey: `${command.graphRunId}:media:${command.commandId}` }),
    }, { id: (prefix) => this.ids.next(prefix), now: this.now });
    await this.commit(scope, snapshot);
    await this.sync(scope, snapshot, command.action, 'media_validation_gate', task.id, command.notes);
    return snapshot;
  }

  async resolveFinal(scope: ProductionScope, command: ResolveProductionReviewCommand): Promise<GraphRunSnapshot> {
    return this.resolveReview(scope, command, 'final_media_approval_gate', 'production_reviewer', command.action === 'approve' ? 'persist_approved_media' : 'terminal_review_action');
  }

  inspect(graphRunId: string): GraphRunSnapshot {
    const checkpoint = this.checkpoints.latest(graphRunId);
    if (!checkpoint) throw new GraphKernelError('CHECKPOINT_NOT_FOUND', `No checkpoint exists for run ${graphRunId}`);
    return snapshotFromCheckpoint(checkpoint, this.events.list(graphRunId));
  }

  async prepareRun(scope: ProductionScope, graphRunId: string): Promise<void> { await this.operational?.hydrateRun(scope.tenantId, scope.profileId, graphRunId); }

  private async resolveReview(scope: ProductionScope, command: ResolveProductionReviewCommand, gateId: 'production_plan_approval_gate' | 'final_media_approval_gate', role: 'production_reviewer', route: string): Promise<GraphRunSnapshot> {
    await this.prepareRun(scope, command.graphRunId);
    requireRole(scope, role);
    const script = await this.scriptForRun(scope, command.graphRunId);
    const task = this.requireTask(command.graphRunId, command.reviewTaskId, gateId);
    const snapshot = await this.executor(script).resolveReview(command.graphRunId, task.id, {
      action: command.action, reviewerId: scope.userId, reviewerRole: role, notes: command.notes,
      payload: { route, reviewTaskId: task.id, idempotencyKey: `${command.graphRunId}:${gateId}:${command.commandId}` },
    }, { id: (prefix) => this.ids.next(prefix), now: this.now });
    await this.commit(scope, snapshot);
    await this.sync(scope, snapshot, command.action, gateId, task.id, command.notes);
    return snapshot;
  }

  private async scriptForRun(scope: ProductionScope, graphRunId: string): Promise<ScriptVersionRecord> {
    const run = (await this.repository.read(scope)).runs.find((record) => record.id === graphRunId);
    if (!run) throw new GraphKernelError('PRODUCTION_RUN_NOT_FOUND', 'Production run does not exist in actor scope');
    return this.scripts.requireApprovedScript(scope, scope.profileId, run.scriptVersionId);
  }

  private executor(script: ScriptVersionRecord): GraphExecutor {
    return new GraphExecutor(this.graph, createProductionNodeRegistry({ repository: this.repository, adapter: this.adapter, script, ids: this.ids, now: this.now }), { events: this.events, checkpoints: this.checkpoints });
  }

  private requireTask(runId: string, taskId: string, gateId: string): ReviewTask {
    const task = this.inspect(runId).pendingReviews.find((candidate) => candidate.id === taskId);
    if (!task) throw new GraphKernelError('REVIEW_TASK_NOT_FOUND', `Review task ${taskId} is not pending`);
    if (task.graphRunId !== runId || task.gateId !== gateId) throw new GraphKernelError('REVIEW_TASK_RUN_MISMATCH', 'Review task does not match the production run or gate');
    return task;
  }

  private async commit(scope: ProductionScope, snapshot: GraphRunSnapshot): Promise<void> {
    await this.operational?.commitRun({ tenantId: scope.tenantId, profileId: scope.profileId, definition: this.graph.definition, snapshot });
  }

  private async sync(scope: ProductionScope, snapshot: GraphRunSnapshot, action?: ReviewAction, gate?: string, resolvedTaskId?: string, notes?: string): Promise<void> {
    await this.repository.transaction(scope, (document) => {
      const run = document.runs.find((record) => record.id === snapshot.graphRunId);
      if (!run) return;
      const pending = snapshot.pendingReviews[0];
      run.pendingReviewTaskId = pending?.id;
      const productionPackage = document.packages.find((record) => record.id === run.packageId);
      if (pending?.gateId === 'production_plan_approval_gate') {
        run.status = 'awaiting_plan_review';
        if (productionPackage) { productionPackage.reviewTaskId = pending.id; rehashPackage(productionPackage, this.now()); }
      }
      if (pending?.gateId === 'media_validation_gate') {
        run.status = 'awaiting_media';
        if (gate === 'production_plan_approval_gate' && action === 'approve' && productionPackage) {
          productionPackage.status = 'approved';
          productionPackage.approval = { reviewTaskId: resolvedTaskId!, reviewerId: scope.userId, reviewerRole: 'production_reviewer', action: 'approve', notes, approvedAt: this.now() };
          rehashPackage(productionPackage, this.now());
        }
      }
      if (pending?.gateId === 'final_media_approval_gate') run.status = 'awaiting_final_review';
      if (snapshot.status === 'completed') run.status = 'completed';
      if (snapshot.status === 'cancelled') run.status = 'cancelled';
      if (snapshot.status === 'failed') run.status = action === 'reject' ? 'rejected' : 'failed';
      if ((action === 'reject' || action === 'cancel') && gate === 'production_plan_approval_gate' && productionPackage) {
        productionPackage.status = action === 'reject' ? 'rejected' : 'cancelled'; rehashPackage(productionPackage, this.now());
      }
      run.updatedAt = this.now();
    });
  }
}

function rehashPackage(record: import('./types').ProductionPackageRecord, now: string): void { record.updatedAt = now; const { immutableHash: _old, ...unsigned } = record; void _old; record.immutableHash = stablePackageHash(unsigned); }
function requireRole(scope: ProductionScope, role: string): void { if (!scope.roles.includes(role)) throw new GraphKernelError('REVIEW_ROLE_REQUIRED', `${role} role is required`); }
function jsonObject(value: unknown): JsonObject { const parsed = JSON.parse(JSON.stringify(value)) as unknown; if (!isJsonObject(parsed)) throw new GraphKernelError('INVALID_PRODUCTION_PAYLOAD', 'Production payload must be JSON'); return parsed; }
function snapshotFromCheckpoint(checkpoint: GraphCheckpoint, events: ReturnType<EventStore['list']>): GraphRunSnapshot { const snapshot: GraphRunSnapshot = { graphRunId: checkpoint.graphRunId, graphId: checkpoint.graphId, status: checkpoint.status, state: cloneJson(checkpoint.state), completedNodeIds: [...checkpoint.completedNodeIds], pendingReviews: cloneJson(checkpoint.pendingReviews), budget: cloneJson(checkpoint.budget), events: cloneJson(events) }; if (checkpoint.status === 'completed' && checkpoint.outputByNodeId.complete !== undefined) snapshot.output = cloneJson(checkpoint.outputByNodeId.complete); return snapshot; }
