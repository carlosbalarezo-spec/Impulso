import type { FFmpegService, FootageInspection } from './ffmpeg';
import type { VideoProjectRepository } from './repository';
import { assertVideoIdentifier, type VideoAssetStorage } from './storage';
import { findAssetTask, updateAssetTask } from './taskUtils';
import type {
  AssetReference,
  StructuredPipelineError,
  VideoArtifact,
  VideoProjectRecord,
} from './types';
import type {
  ConfigurationStatus,
  ExternalGenerationStatus,
  ExternalGenerationTask,
  ProviderCapabilities,
  VideoGenerationAdapter,
  VideoGenerationInput,
} from './providers';
import { ProviderAdapterError } from './providers';

export interface ManualImportResult {
  artifact: VideoArtifact;
  inspection: FootageInspection;
  project: VideoProjectRecord;
}

export class ManualImportAdapter implements VideoGenerationAdapter {
  constructor(
    private readonly repository: VideoProjectRepository,
    private readonly storage: VideoAssetStorage,
    private readonly ffmpeg: FFmpegService,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async getCapabilities(): Promise<ProviderCapabilities> {
    return {
      provider: 'manual_import',
      asynchronous: true,
      supportedAspectRatios: ['9:16', '16:9', '1:1', '4:5'],
      minimumDurationSeconds: 0.5,
      acceptsTextPrompt: true,
      supportsManualImport: true,
    };
  }

  async validateConfiguration(): Promise<ConfigurationStatus> {
    const availability = await this.ffmpeg.checkAvailability();
    const issues: string[] = [];
    if (!availability.ffmpeg.available) issues.push('FFmpeg is unavailable');
    if (!availability.ffprobe.available) issues.push('FFprobe is unavailable');
    return {
      status: issues.length === 0 ? 'ready' : 'configuration_required',
      issues,
      manualImportAvailable: issues.length === 0,
    };
  }

  async createGenerationTask(input: VideoGenerationInput): Promise<ExternalGenerationTask> {
    assertVideoIdentifier(input.projectId, 'Project ID');
    assertVideoIdentifier(input.sceneId, 'Scene ID');
    assertVideoIdentifier(input.assetTaskId, 'Asset task ID');
    const project = this.repository.require(input.projectId);
    if (project.revision !== input.expectedProjectRevision) {
      throw new Error(
        `Expected revision ${input.expectedProjectRevision}, found ${project.revision}`,
      );
    }
    if (project.manifest.version !== input.manifestVersion) {
      throw new Error('Manual generation task manifest version mismatch');
    }
    if (
      input.prompt.sceneId !== input.sceneId ||
      input.prompt.provenance.manifestId !== input.projectId ||
      input.prompt.provenance.manifestVersion !== input.manifestVersion
    ) {
      throw new Error('Manual generation task prompt provenance mismatch');
    }
    const located = findAssetTask(project, input.assetTaskId);
    if (!located || located.scene.id !== input.sceneId) {
      throw new ProviderAdapterError('TASK_NOT_FOUND', `Asset task not found: ${input.assetTaskId}`);
    }
    if (located.task.status === 'completed') {
      return this.toExternalTask(project, located.scene.id, located.task.id);
    }
    if (located.task.status !== 'manual_action_required') {
      this.repository.update(input.projectId, input.expectedProjectRevision, (current) =>
        updateAssetTask(current, input.assetTaskId, (task) => ({
          ...task,
          provider: 'manual_import',
          status: 'manual_action_required',
          input: {
            ...task.input,
            promptInputSha256: input.prompt.provenance.inputSha256,
            promptVersion: input.prompt.version,
          },
          error: undefined,
          updatedAt: this.now(),
        })),
      );
    }
    return this.toExternalTask(
      this.repository.require(input.projectId),
      input.sceneId,
      input.assetTaskId,
    );
  }

  async getTaskStatus(taskId: string): Promise<ExternalGenerationStatus> {
    const { projectId, assetTaskId } = this.parseExternalTaskId(taskId);
    const project = this.repository.require(projectId);
    const located = findAssetTask(project, assetTaskId);
    if (!located) throw new ProviderAdapterError('TASK_NOT_FOUND', `Asset task not found: ${assetTaskId}`);
    const task = this.toExternalTask(project, located.scene.id, assetTaskId);
    return { ...task, progressPercent: task.status === 'completed' ? 100 : 0 };
  }

  async retrieveAsset(taskId: string): Promise<AssetReference> {
    const { projectId, assetTaskId } = this.parseExternalTaskId(taskId);
    const located = findAssetTask(this.repository.require(projectId), assetTaskId);
    if (!located) throw new ProviderAdapterError('TASK_NOT_FOUND', `Asset task not found: ${assetTaskId}`);
    if (located.task.status !== 'completed' || !located.task.output) {
      throw new ProviderAdapterError('TASK_NOT_COMPLETE', `Asset task is not complete: ${assetTaskId}`);
    }
    return structuredClone(located.task.output);
  }

  async importAsset(input: {
    projectId: string;
    sceneId: string;
    assetTaskId: string;
    expectedProjectRevision: number;
    filePath: string;
    originalFilename: string;
    license: string;
    importedBy: string;
    syntheticDisclosureConfirmed: boolean;
  }): Promise<ManualImportResult> {
    assertVideoIdentifier(input.projectId, 'Project ID');
    assertVideoIdentifier(input.sceneId, 'Scene ID');
    assertVideoIdentifier(input.assetTaskId, 'Asset task ID');
    if (!input.license.trim()) throw new Error('A license or usage-rights statement is required');
    if (!input.importedBy.trim()) throw new Error('The importing editor ID is required');
    if (!input.syntheticDisclosureConfirmed) {
      throw new Error('Synthetic-media disclosure must be confirmed before import');
    }

    const project = this.repository.require(input.projectId);
    if (project.revision !== input.expectedProjectRevision) {
      throw new Error(
        `Expected revision ${input.expectedProjectRevision}, found ${project.revision}`,
      );
    }
    const located = findAssetTask(project, input.assetTaskId);
    if (!located || located.scene.id !== input.sceneId) {
      throw new ProviderAdapterError('TASK_NOT_FOUND', `Asset task not found: ${input.assetTaskId}`);
    }
    if (located.task.status !== 'manual_action_required' && located.task.status !== 'failed') {
      throw new Error(`Task ${input.assetTaskId} is not awaiting a manual import`);
    }

    const inspection = await this.ffmpeg.validateMedia(input.filePath, 'video');
    this.validateImportedClip(project, located.scene.durationSeconds, inspection);
    const reserved = this.repository.update(
      input.projectId,
      input.expectedProjectRevision,
      (current) =>
        updateAssetTask(current, input.assetTaskId, (task) => ({
          ...task,
          status: 'running',
          provider: 'manual_import',
          error: undefined,
          updatedAt: this.now(),
        })),
    );

    let artifact: VideoArtifact;
    try {
      artifact = await this.storage.storeMedia({
        projectId: input.projectId,
        sceneId: input.sceneId,
        manifestVersion: project.manifest.version,
        sourcePath: input.filePath,
        category: 'generated-assets',
        kind: 'video',
        producingTool: 'manual-import-adapter/1.0.0',
        mediaMetadata: inspection.metadata,
        originalFilename: input.originalFilename,
        provenance: {
          kind: 'uploaded',
          sourceArtifactIds: [],
          provider: 'manual_external_generation',
          synthetic: true,
          license: input.license.trim(),
          notes: `Imported by ${input.importedBy.trim()}; disclosure confirmed`,
        },
      });
    } catch (error) {
      this.recordImportFailure(input.projectId, input.assetTaskId, error);
      throw error;
    }

    const reference: AssetReference = {
      artifactId: artifact.id,
      kind: 'video',
      checksumSha256: artifact.checksumSha256,
      metadata: structuredClone(artifact.mediaMetadata),
    };
    const completed = this.repository.update(input.projectId, reserved.revision, (current) => {
      const withArtifact = current.artifacts.some((item) => item.id === artifact.id)
        ? current
        : { ...current, artifacts: [...current.artifacts, artifact] };
      return updateAssetTask(withArtifact, input.assetTaskId, (task) => ({
        ...task,
        status: 'completed',
        output: reference,
        error: undefined,
        updatedAt: this.now(),
      }));
    });

    return { artifact, inspection, project: completed };
  }

  private validateImportedClip(
    project: VideoProjectRecord,
    expectedDuration: number,
    inspection: FootageInspection,
  ): void {
    const metadata = inspection.metadata;
    const duration = metadata.durationSeconds ?? 0;
    const durationTolerance = Math.max(1, expectedDuration * 0.2);
    if (Math.abs(duration - expectedDuration) > durationTolerance) {
      throw new Error(
        `Imported clip duration ${duration}s differs from expected ${expectedDuration}s by more than ${durationTolerance}s`,
      );
    }
    if (!metadata.width || !metadata.height || metadata.width < 240 || metadata.height < 240) {
      throw new Error('Imported clip resolution is missing or below 240 pixels');
    }
    const expectedRatios: Record<string, number> = {
      '9:16': 9 / 16,
      '16:9': 16 / 9,
      '1:1': 1,
      '4:5': 4 / 5,
    };
    const actualRatio = metadata.width / metadata.height;
    if (Math.abs(actualRatio - expectedRatios[project.manifest.format.aspectRatio]) > 0.03) {
      throw new Error('Imported clip dimensions do not match the project aspect ratio');
    }
  }

  private recordImportFailure(projectId: string, taskId: string, error: unknown): void {
    const project = this.repository.require(projectId);
    const occurredAt = this.now();
    const structuredError: StructuredPipelineError = {
      code: 'MANUAL_IMPORT_FAILED',
      message: error instanceof Error ? error.message : 'Unknown manual import failure',
      stage: 'manual_import',
      recoverable: true,
      occurredAt,
    };
    this.repository.update(projectId, project.revision, (current) =>
      updateAssetTask(current, taskId, (task) => ({
        ...task,
        status: 'failed',
        error: structuredError,
        updatedAt: occurredAt,
      })),
    );
  }

  private toExternalTask(
    project: VideoProjectRecord,
    sceneId: string,
    taskId: string,
  ): ExternalGenerationTask {
    const located = findAssetTask(project, taskId);
    if (!located) throw new ProviderAdapterError('TASK_NOT_FOUND', `Asset task not found: ${taskId}`);
    const statusMap = {
      pending: 'pending',
      ready: 'pending',
      running: 'running',
      completed: 'completed',
      failed: 'failed',
      cancelled: 'cancelled',
      manual_action_required: 'manual_action_required',
    } as const;
    return {
      id: this.externalTaskId(project.id, taskId),
      provider: 'manual_import',
      projectId: project.id,
      sceneId,
      assetTaskId: taskId,
      status: statusMap[located.task.status],
      createdAt: located.task.createdAt,
      updatedAt: located.task.updatedAt,
      providerReference: `manual-import:${project.id}:${taskId}`,
      errorCode: located.task.error?.code,
      message: located.task.error?.message,
    };
  }

  private externalTaskId(projectId: string, assetTaskId: string): string {
    return `manual:${projectId}:${assetTaskId}`;
  }

  private parseExternalTaskId(value: string): { projectId: string; assetTaskId: string } {
    const [prefix, projectId, assetTaskId, ...extra] = value.split(':');
    if (prefix !== 'manual' || !projectId || !assetTaskId || extra.length > 0) {
      throw new ProviderAdapterError('TASK_NOT_FOUND', 'Malformed manual import task ID');
    }
    assertVideoIdentifier(projectId, 'Project ID');
    assertVideoIdentifier(assetTaskId, 'Asset task ID');
    return { projectId, assetTaskId };
  }
}
