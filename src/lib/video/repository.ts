import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  transitionVideoProject,
  validateVideoManifest,
} from './stateMachine';
import {
  VIDEO_STORE_SCHEMA_VERSION,
  type EditDecisionRecord,
  type HumanReviewRecord,
  type MediaOperationRecord,
  type PipelineState,
  type ProductionCostRecord,
  type RenderJob,
  type StateTransition,
  type TransitionContext,
  type VideoArtifact,
  type VideoExportRecord,
  type VideoProjectManifest,
  type VideoProjectRecord,
  type VideoQAReport,
  type VideoStoreDocument,
} from './types';

export type VideoRepositoryErrorCode =
  | 'CORRUPT_STORE'
  | 'UNSUPPORTED_SCHEMA'
  | 'PROJECT_EXISTS'
  | 'PROJECT_NOT_FOUND'
  | 'REVISION_CONFLICT'
  | 'INVALID_MANIFEST';

export class VideoRepositoryError extends Error {
  constructor(
    public readonly code: VideoRepositoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'VideoRepositoryError';
  }
}

interface RepositoryOptions {
  filePath?: string;
  now?: () => string;
  id?: () => string;
}

interface LegacyVideoStoreDocument {
  schemaVersion?: number;
  projects?: unknown[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function getDefaultStorePath(): string {
  const configured = process.env.VIDEO_PROJECT_DB_PATH?.trim();
  if (!configured) {
    return path.join(/* turbopackIgnore: true */ process.cwd(), 'data', 'video-projects.json');
  }
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(/* turbopackIgnore: true */ process.cwd(), configured);
}

function normalizeLegacyProject(value: unknown, now: string): VideoProjectRecord {
  if (!isObject(value) || !isObject(value.manifest)) {
    throw new VideoRepositoryError('CORRUPT_STORE', 'A migrated project is missing its manifest');
  }

  const candidate = value as unknown as Partial<VideoProjectRecord> & {
    manifest: VideoProjectManifest;
  };
  if (typeof candidate.id !== 'string' || candidate.id.trim() === '') {
    throw new VideoRepositoryError('CORRUPT_STORE', 'A migrated project is missing its ID');
  }
  if (candidate.manifest.id !== candidate.id) {
    throw new VideoRepositoryError('CORRUPT_STORE', `Project ${candidate.id} has a mismatched manifest ID`);
  }

  const validation = validateVideoManifest(candidate.manifest);
  if (!validation.valid) {
    throw new VideoRepositoryError(
      'INVALID_MANIFEST',
      `Project ${candidate.id} has an invalid manifest: ${validation.errors.join('; ')}`,
    );
  }

  const renderJobs = Array.isArray(candidate.renderJobs)
    ? candidate.renderJobs.map((job) => ({
        ...clone(job),
        mode: job.mode === 'final' ? 'final' as const : 'preview' as const,
      }))
    : [];

  return {
    id: candidate.id,
    revision: Number.isInteger(candidate.revision) && (candidate.revision ?? 0) > 0
      ? candidate.revision as number
      : 1,
    manifest: clone(candidate.manifest),
    pipelineState: candidate.pipelineState ?? 'editorial_ready',
    artifacts: Array.isArray(candidate.artifacts) ? clone(candidate.artifacts) : [],
    renderJobs,
    qaReports: Array.isArray(candidate.qaReports) ? clone(candidate.qaReports) : [],
    costs: Array.isArray(candidate.costs) ? clone(candidate.costs) : [],
    operations: Array.isArray(candidate.operations) ? clone(candidate.operations) : [],
    editDecisions: Array.isArray(candidate.editDecisions) ? clone(candidate.editDecisions) : [],
    humanReviews: Array.isArray(candidate.humanReviews) ? clone(candidate.humanReviews) : [],
    exports: Array.isArray(candidate.exports) ? clone(candidate.exports) : [],
    transitions: Array.isArray(candidate.transitions) ? clone(candidate.transitions) : [],
    budget: candidate.budget ? clone(candidate.budget) : undefined,
    lastError: candidate.lastError ? clone(candidate.lastError) : undefined,
    createdAt: candidate.createdAt ?? now,
    updatedAt: candidate.updatedAt ?? now,
  };
}

export function migrateVideoStore(raw: unknown, now = new Date().toISOString()): {
  document: VideoStoreDocument;
  migrated: boolean;
} {
  if (!isObject(raw)) {
    throw new VideoRepositoryError('CORRUPT_STORE', 'Video project store must be a JSON object');
  }

  const legacy = raw as LegacyVideoStoreDocument;
  if (typeof legacy.schemaVersion === 'number' && legacy.schemaVersion > VIDEO_STORE_SCHEMA_VERSION) {
    throw new VideoRepositoryError(
      'UNSUPPORTED_SCHEMA',
      `Video project store schema ${legacy.schemaVersion} is newer than supported schema ${VIDEO_STORE_SCHEMA_VERSION}`,
    );
  }
  if (!Array.isArray(legacy.projects)) {
    throw new VideoRepositoryError('CORRUPT_STORE', 'Video project store is missing its projects array');
  }

  const projects = legacy.projects.map((project) => normalizeLegacyProject(project, now));
  const projectIds = new Set<string>();
  for (const project of projects) {
    if (projectIds.has(project.id)) {
      throw new VideoRepositoryError('CORRUPT_STORE', `Duplicate project ID: ${project.id}`);
    }
    projectIds.add(project.id);
  }

  const migrated = legacy.schemaVersion !== VIDEO_STORE_SCHEMA_VERSION;
  return {
    document: {
      schemaVersion: VIDEO_STORE_SCHEMA_VERSION,
      projects,
      migratedAt: migrated ? now : (raw as Partial<VideoStoreDocument>).migratedAt,
    },
    migrated,
  };
}

export class VideoProjectRepository {
  private readonly filePath: string;
  private readonly now: () => string;
  private readonly id: () => string;

  constructor(options: RepositoryOptions = {}) {
    this.filePath = path.resolve(
      /* turbopackIgnore: true */ options.filePath ?? getDefaultStorePath(),
    );
    this.now = options.now ?? (() => new Date().toISOString());
    this.id = options.id ?? randomUUID;
  }

  get storageFilePath(): string {
    return this.filePath;
  }

  list(): VideoProjectRecord[] {
    return clone(this.read().projects);
  }

  get(projectId: string): VideoProjectRecord | undefined {
    const project = this.read().projects.find((item) => item.id === projectId);
    return project ? clone(project) : undefined;
  }

  require(projectId: string): VideoProjectRecord {
    const project = this.get(projectId);
    if (!project) {
      throw new VideoRepositoryError('PROJECT_NOT_FOUND', `Video project not found: ${projectId}`);
    }
    return project;
  }

  create(
    manifest: VideoProjectManifest,
    actor: StateTransition['actor'],
    options: { budget?: VideoProjectRecord['budget']; reason?: string } = {},
  ): VideoProjectRecord {
    const validation = validateVideoManifest(manifest);
    if (!validation.valid) {
      throw new VideoRepositoryError(
        'INVALID_MANIFEST',
        `Cannot create video project: ${validation.errors.join('; ')}`,
      );
    }

    const document = this.read();
    if (document.projects.some((project) => project.id === manifest.id)) {
      throw new VideoRepositoryError('PROJECT_EXISTS', `Video project already exists: ${manifest.id}`);
    }

    const timestamp = this.now();
    const initialTransition: StateTransition = {
      id: this.id(),
      projectId: manifest.id,
      previousState: null,
      newState: 'editorial_ready',
      actor: clone(actor),
      timestamp,
      reason: options.reason?.trim() || 'Video project created from editorial package',
      logs: [],
    };
    const project: VideoProjectRecord = {
      id: manifest.id,
      revision: 1,
      manifest: {
        ...clone(manifest),
        editorialStatus: 'draft',
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      pipelineState: 'editorial_ready',
      artifacts: [],
      renderJobs: [],
      qaReports: [],
      costs: [],
      operations: [],
      editDecisions: [],
      humanReviews: [],
      exports: [],
      transitions: [initialTransition],
      budget: options.budget ? clone(options.budget) : undefined,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    document.projects.push(project);
    this.write(document);
    return clone(project);
  }

  replaceManifest(
    projectId: string,
    manifest: VideoProjectManifest,
    expectedRevision: number,
  ): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (manifest.id !== projectId) {
        throw new VideoRepositoryError('INVALID_MANIFEST', 'Manifest ID cannot be changed');
      }
      if (manifest.version !== project.manifest.version + 1) {
        throw new VideoRepositoryError(
          'INVALID_MANIFEST',
          'A replacement manifest must increment the manifest version by exactly one',
        );
      }
      const validation = validateVideoManifest(manifest);
      if (!validation.valid) {
        throw new VideoRepositoryError('INVALID_MANIFEST', validation.errors.join('; '));
      }
      return { ...project, manifest: clone(manifest) };
    });
  }

  transition(
    projectId: string,
    to: PipelineState,
    context: TransitionContext,
    expectedRevision?: number,
  ): VideoProjectRecord {
    const document = this.read();
    const index = document.projects.findIndex((project) => project.id === projectId);
    if (index === -1) {
      throw new VideoRepositoryError('PROJECT_NOT_FOUND', `Video project not found: ${projectId}`);
    }
    const current = document.projects[index];
    this.assertRevision(current, expectedRevision);
    const transitioned = transitionVideoProject(current, to, context, {
      now: this.now,
      id: this.id,
    });
    document.projects[index] = transitioned;
    this.write(document);
    return clone(transitioned);
  }

  addArtifact(projectId: string, artifact: VideoArtifact, expectedRevision: number): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (artifact.projectId !== projectId) {
        throw new Error('Artifact project ID does not match the target project');
      }
      if (project.artifacts.some((item) => item.id === artifact.id)) {
        throw new Error(`Artifact already exists: ${artifact.id}`);
      }
      return { ...project, artifacts: [...project.artifacts, clone(artifact)] };
    });
  }

  addRenderJob(projectId: string, job: RenderJob, expectedRevision: number): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (job.projectId !== projectId) throw new Error('Render job project ID mismatch');
      if (project.renderJobs.some((item) => item.id === job.id)) {
        throw new Error(`Render job already exists: ${job.id}`);
      }
      return { ...project, renderJobs: [...project.renderJobs, clone(job)] };
    });
  }

  addQAReport(projectId: string, report: VideoQAReport, expectedRevision: number): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (report.projectId !== projectId) throw new Error('QA report project ID mismatch');
      if (project.qaReports.some((item) => item.id === report.id)) {
        throw new Error(`QA report already exists: ${report.id}`);
      }
      return { ...project, qaReports: [...project.qaReports, clone(report)] };
    });
  }

  addCost(projectId: string, cost: ProductionCostRecord, expectedRevision: number): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (cost.projectId !== projectId) throw new Error('Cost record project ID mismatch');
      if (project.costs.some((item) => item.id === cost.id)) {
        throw new Error(`Cost record already exists: ${cost.id}`);
      }
      return { ...project, costs: [...project.costs, clone(cost)] };
    });
  }

  addOperation(
    projectId: string,
    operation: MediaOperationRecord,
    expectedRevision: number,
  ): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (operation.projectId !== projectId) throw new Error('Media operation project ID mismatch');
      if (project.operations.some((item) => item.id === operation.id)) {
        throw new Error(`Media operation already exists: ${operation.id}`);
      }
      return { ...project, operations: [...project.operations, clone(operation)] };
    });
  }

  addEditDecision(
    projectId: string,
    decision: EditDecisionRecord,
    expectedRevision: number,
  ): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (decision.projectId !== projectId) throw new Error('Edit decision project ID mismatch');
      if (project.editDecisions.some((item) => item.id === decision.id)) {
        throw new Error(`Edit decision already exists: ${decision.id}`);
      }
      return { ...project, editDecisions: [...project.editDecisions, clone(decision)] };
    });
  }

  recordFootageProcessing(
    projectId: string,
    result: {
      artifact: VideoArtifact;
      decision: EditDecisionRecord;
      operations: MediaOperationRecord[];
    },
    expectedRevision: number,
  ): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (result.artifact.projectId !== projectId || result.decision.projectId !== projectId) {
        throw new Error('Footage processing result project ID mismatch');
      }
      if (
        result.operations.length === 0 ||
        result.operations.some((operation) => operation.projectId !== projectId)
      ) {
        throw new Error('Footage processing must include project-scoped operation records');
      }
      const ids = new Set([
        ...project.artifacts.map((item) => item.id),
        ...project.operations.map((item) => item.id),
        ...project.editDecisions.map((item) => item.id),
      ]);
      for (const id of [
        result.artifact.id,
        result.decision.id,
        ...result.operations.map((operation) => operation.id),
      ]) {
        if (ids.has(id)) throw new Error(`Footage processing record already exists: ${id}`);
        ids.add(id);
      }
      return {
        ...project,
        artifacts: [...project.artifacts, clone(result.artifact)],
        operations: [...project.operations, ...clone(result.operations)],
        editDecisions: [...project.editDecisions, clone(result.decision)],
      };
    });
  }

  addHumanReview(
    projectId: string,
    review: HumanReviewRecord,
    expectedRevision: number,
  ): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (review.projectId !== projectId) throw new Error('Human review project ID mismatch');
      if (project.humanReviews.some((item) => item.id === review.id)) {
        throw new Error(`Human review already exists: ${review.id}`);
      }
      return { ...project, humanReviews: [...project.humanReviews, clone(review)] };
    });
  }

  addExport(
    projectId: string,
    exportRecord: VideoExportRecord,
    expectedRevision: number,
  ): VideoProjectRecord {
    return this.update(projectId, expectedRevision, (project) => {
      if (exportRecord.projectId !== projectId) throw new Error('Export project ID mismatch');
      if (project.exports.some((item) => item.id === exportRecord.id)) {
        throw new Error(`Export already exists: ${exportRecord.id}`);
      }
      return { ...project, exports: [...project.exports, clone(exportRecord)] };
    });
  }

  update(
    projectId: string,
    expectedRevision: number,
    updater: (project: VideoProjectRecord) => VideoProjectRecord,
  ): VideoProjectRecord {
    const document = this.read();
    const index = document.projects.findIndex((project) => project.id === projectId);
    if (index === -1) {
      throw new VideoRepositoryError('PROJECT_NOT_FOUND', `Video project not found: ${projectId}`);
    }
    const current = document.projects[index];
    this.assertRevision(current, expectedRevision);
    const candidate = updater(clone(current));
    if (candidate.id !== current.id || candidate.manifest.id !== current.id) {
      throw new Error('Project and manifest IDs are immutable');
    }
    const validation = validateVideoManifest(candidate.manifest);
    if (!validation.valid) {
      throw new VideoRepositoryError('INVALID_MANIFEST', validation.errors.join('; '));
    }
    const timestamp = this.now();
    const updated: VideoProjectRecord = {
      ...candidate,
      revision: current.revision + 1,
      manifest: { ...candidate.manifest, updatedAt: timestamp },
      updatedAt: timestamp,
    };
    document.projects[index] = updated;
    this.write(document);
    return clone(updated);
  }

  private assertRevision(project: VideoProjectRecord, expectedRevision?: number): void {
    if (expectedRevision !== undefined && project.revision !== expectedRevision) {
      throw new VideoRepositoryError(
        'REVISION_CONFLICT',
        `Expected revision ${expectedRevision}, found ${project.revision} for project ${project.id}`,
      );
    }
  }

  private read(): VideoStoreDocument {
    if (!fs.existsSync(this.filePath)) {
      return { schemaVersion: VIDEO_STORE_SCHEMA_VERSION, projects: [] };
    }

    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as unknown;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown JSON parsing error';
      throw new VideoRepositoryError(
        'CORRUPT_STORE',
        `Cannot read video project store without risking data loss: ${message}`,
      );
    }

    const result = migrateVideoStore(raw, this.now());
    if (result.migrated) this.write(result.document);
    return result.document;
  }

  private write(document: VideoStoreDocument): void {
    const directory = path.dirname(this.filePath);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporaryFile = path.join(
      directory,
      `.${path.basename(this.filePath)}.${process.pid}.${this.id()}.tmp`,
    );
    let descriptor: number | undefined;
    try {
      descriptor = fs.openSync(temporaryFile, 'wx', 0o600);
      fs.writeFileSync(descriptor, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
      fs.fsyncSync(descriptor);
      fs.closeSync(descriptor);
      descriptor = undefined;
      fs.renameSync(temporaryFile, this.filePath);
    } catch (error) {
      if (descriptor !== undefined) fs.closeSync(descriptor);
      if (fs.existsSync(temporaryFile)) fs.unlinkSync(temporaryFile);
      throw error;
    }
  }
}
