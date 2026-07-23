import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FFmpegService } from './ffmpeg';
import type { VideoProjectRepository } from './repository';
import { checksumFile, type VideoAssetStorage } from './storage';
import { buildBrandedSubtitleDocument } from './subtitles';
import { updateAssetTask } from './taskUtils';
import type {
  AssetReference,
  MediaOperationRecord,
  ProductionCostRecord,
  RenderJob,
  StateTransition,
  StructuredPipelineError,
  VideoArtifact,
  VideoProjectRecord,
} from './types';

export class VideoRenderError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_STATE'
      | 'ASSETS_NOT_READY'
      | 'NARRATION_REQUIRED'
      | 'NARRATION_NOT_FOUND'
      | 'ASSET_INTEGRITY_FAILED'
      | 'CONCURRENCY_LIMIT'
      | 'RENDER_NOT_ACTIVE'
      | 'RENDER_FAILED',
    message: string,
  ) {
    super(message);
    this.name = 'VideoRenderError';
  }
}

interface RenderServiceOptions {
  temporaryDirectory: string;
  maxConcurrentJobs?: number;
  id?: () => string;
  now?: () => string;
}

const LOCALLY_RENDERED_TASKS = new Set([
  'subtitle',
  'citation_overlay',
  'remotion_composition',
  'ffmpeg_transform',
]);

function toReference(artifact: VideoArtifact, kind: AssetReference['kind']): AssetReference {
  return {
    artifactId: artifact.id,
    kind,
    checksumSha256: artifact.checksumSha256,
    metadata: structuredClone(artifact.mediaMetadata),
  };
}

export class NativeVideoRenderService {
  private readonly active = new Map<string, AbortController>();
  private readonly temporaryDirectory: string;
  private readonly maxConcurrentJobs: number;
  private readonly id: () => string;
  private readonly now: () => string;

  constructor(
    private readonly repository: VideoProjectRepository,
    private readonly storage: VideoAssetStorage,
    private readonly ffmpeg: FFmpegService,
    options: RenderServiceOptions,
  ) {
    this.temporaryDirectory = path.resolve(options.temporaryDirectory);
    this.maxConcurrentJobs = Math.max(1, Math.min(8, options.maxConcurrentJobs ?? 1));
    this.id = options.id ?? randomUUID;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async render(input: {
    projectId: string;
    mode: 'preview' | 'final';
    actor: StateTransition['actor'];
    expectedRevision: number;
  }): Promise<VideoProjectRecord> {
    if (this.active.size >= this.maxConcurrentJobs) {
      throw new VideoRenderError('CONCURRENCY_LIMIT', 'Render concurrency limit is reached');
    }
    let project = this.repository.require(input.projectId);
    this.assertReadiness(project, input.mode);
    if (project.pipelineState === 'asset_planning') {
      project = this.repository.transition(
        project.id,
        'assets_ready',
        {
          actor: input.actor,
          reason: 'All non-local asset dependencies are complete; local composition is ready',
        },
        input.expectedRevision,
      );
    } else if (project.revision !== input.expectedRevision) {
      this.repository.update(project.id, input.expectedRevision, (current) => current);
    }
    if (['assets_ready', 'qa_failed', 'human_review', 'render_failed'].includes(project.pipelineState)) {
      project = this.repository.transition(
        project.id,
        'composing',
        { actor: input.actor, reason: `${input.mode} composition requested` },
        project.revision,
      );
    }
    if (project.pipelineState !== 'composing') {
      throw new VideoRenderError('INVALID_STATE', 'Project cannot enter rendering from its current state');
    }

    const jobId = this.id();
    const timestamp = this.now();
    const job: RenderJob = {
      id: jobId,
      projectId: project.id,
      manifestVersion: project.manifest.version,
      inputAssetHashes: Object.fromEntries(
        project.artifacts.map((artifact) => [artifact.id, artifact.checksumSha256]),
      ),
      renderEngine: 'ffmpeg',
      mode: input.mode,
      configuration: {
        width: project.manifest.format.width,
        height: project.manifest.format.height,
        fps: project.manifest.format.fps,
        codec: 'h264',
        crf: input.mode === 'preview' ? 26 : 20,
        audioCodec: 'aac',
      },
      status: 'queued',
      logs: ['engine=native_ffmpeg', `mode=${input.mode}`],
      retryCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    project = this.repository.addRenderJob(project.id, job, project.revision);
    project = this.repository.transition(
      project.id,
      'rendering',
      { actor: input.actor, reason: `${input.mode} render started`, logs: [`render_job_id=${jobId}`] },
      project.revision,
    );
    project = this.repository.update(project.id, project.revision, (current) => ({
      ...current,
      renderJobs: current.renderJobs.map((item) => item.id === jobId
        ? { ...item, status: 'running', startedAt: this.now(), updatedAt: this.now() }
        : item),
    }));

    const controller = new AbortController();
    this.active.set(`${project.id}:${jobId}`, controller);
    const started = performance.now();
    const jobDirectory = path.join(
      this.temporaryDirectory,
      project.id,
      `${jobId}-${randomUUID()}`,
    );
    const canvasPath = path.join(jobDirectory, 'canvas.mp4');
    const assPath = path.join(jobDirectory, 'captions.ass');
    const subtitledPath = path.join(jobDirectory, 'subtitled.mp4');
    const outputPath = path.join(jobDirectory, `${input.mode}.mp4`);
    fs.mkdirSync(jobDirectory, { recursive: true, mode: 0o700 });

    try {
      const subtitleDocument = buildBrandedSubtitleDocument(project.manifest);
      fs.writeFileSync(assPath, subtitleDocument.ass, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await this.ffmpeg.renderBrandedCanvas(
        canvasPath,
        project.manifest.format,
        project.manifest.format.targetDurationSeconds,
        controller.signal,
      );
      await this.ffmpeg.burnSubtitles(canvasPath, assPath, subtitledPath, controller.signal);

      const narrationArtifact = project.manifest.narration.asset
        ? project.artifacts.find((artifact) => artifact.id === project.manifest.narration.asset?.artifactId)
        : undefined;
      if (input.mode === 'final' && !narrationArtifact) {
        throw new VideoRenderError(
          'NARRATION_REQUIRED',
          'Final render requires a validated narration artifact in the manifest',
        );
      }
      const narrationPath = narrationArtifact
        ? this.storage.resolveStorageKey(project.id, narrationArtifact.storageKey)
        : undefined;
      const musicArtifact = project.manifest.music?.asset
        ? project.artifacts.find((artifact) => artifact.id === project.manifest.music?.asset?.artifactId)
        : undefined;
      const musicPath = musicArtifact
        ? this.storage.resolveStorageKey(project.id, musicArtifact.storageKey)
        : undefined;
      for (const artifact of [narrationArtifact, musicArtifact]) {
        if (!artifact) continue;
        const artifactPath = this.storage.resolveStorageKey(project.id, artifact.storageKey);
        if (await checksumFile(artifactPath) !== artifact.checksumSha256) {
          throw new VideoRenderError(
            'ASSET_INTEGRITY_FAILED',
            `Input artifact integrity check failed: ${artifact.id}`,
          );
        }
      }
      if (narrationPath) {
        await this.ffmpeg.mixAudio(
          subtitledPath,
          narrationPath,
          musicPath,
          outputPath,
          { targetLufs: -16, musicGain: 0.16, fadeInSeconds: 0.1, fadeOutSeconds: 0.1 },
          controller.signal,
        );
      } else {
        fs.copyFileSync(subtitledPath, outputPath, fs.constants.COPYFILE_EXCL);
      }

      const inspection = await this.ffmpeg.validateMedia(outputPath, 'video');
      const subtitleArtifact = await this.storage.writeTextArtifact({
        projectId: project.id,
        manifestVersion: project.manifest.version,
        category: 'subtitles',
        text: subtitleDocument.ass,
        extension: '.ass',
        producingTool: 'impulso-ass-generator/1.0.0',
        provenance: {
          kind: 'editorial',
          sourceArtifactIds: [],
          provider: 'impulso',
          synthetic: false,
          license: 'IMPULSO editorial text',
          notes: `Generated from manifest v${project.manifest.version}`,
        },
      });
      const sourceArtifactIds = [narrationArtifact?.id, musicArtifact?.id]
        .filter((value): value is string => Boolean(value));
      const outputArtifact = await this.storage.storeMedia({
        projectId: project.id,
        manifestVersion: project.manifest.version,
        sourcePath: outputPath,
        category: input.mode === 'preview' ? 'previews' : 'renders',
        kind: 'video',
        producingTool: 'ffmpeg-native-render/1.0.0',
        mediaMetadata: inspection.metadata,
        originalFilename: `${project.manifest.slug}-${input.mode}.mp4`,
        provenance: {
          kind: 'derived',
          sourceArtifactIds,
          provider: 'native_ffmpeg',
          synthetic: project.manifest.globalVisualDirection.syntheticMediaDisclosure,
          license: 'IMPULSO original composition with approved editorial sources',
          notes: `Render job ${jobId}; citations and subtitles burned from manifest evidence`,
        },
      });
      const completedAt = this.now();
      const operation: MediaOperationRecord = {
        id: this.id(),
        projectId: project.id,
        manifestVersion: project.manifest.version,
        operation: 'render',
        tool: 'ffmpeg-native-render/1.0.0',
        inputArtifactIds: sourceArtifactIds,
        inputChecksums: [narrationArtifact?.checksumSha256, musicArtifact?.checksumSha256]
          .filter((value): value is string => Boolean(value)),
        outputArtifactId: outputArtifact.id,
        outputChecksumSha256: outputArtifact.checksumSha256,
        parameters: {
          mode: input.mode,
          width: project.manifest.format.width,
          height: project.manifest.format.height,
          fps: project.manifest.format.fps,
          durationSeconds: project.manifest.format.targetDurationSeconds,
          subtitleCueCount: subtitleDocument.evidence.subtitleCues.length,
          citationOverlayCount: subtitleDocument.evidence.citationOverlays.length,
        },
        status: 'completed',
        startedAt: timestamp,
        completedAt,
        durationMs: Math.round(performance.now() - started),
      };
      const cost: ProductionCostRecord = {
        id: this.id(),
        projectId: project.id,
        provider: 'native_ffmpeg',
        serviceType: 'rendering',
        quantity: project.manifest.format.targetDurationSeconds,
        unit: 'rendered_second',
        currency: project.budget?.currency ?? 'USD',
        amountStatus: 'unknown',
        pricingSource: 'Local compute; no provider price configured',
        pricingDate: completedAt.slice(0, 10),
        recordedAt: completedAt,
      };
      project = this.repository.update(project.id, project.revision, (current) => {
        const subtitleReference = toReference(subtitleArtifact, 'subtitle');
        const outputReference = toReference(outputArtifact, 'video');
        let withTasks = current;
        for (const task of current.manifest.scenes.flatMap((scene) => scene.assetTasks)) {
          if (!LOCALLY_RENDERED_TASKS.has(task.type)) continue;
          withTasks = updateAssetTask(withTasks, task.id, (item) => ({
            ...item,
            status: 'completed',
            output: item.type === 'subtitle' || item.type === 'citation_overlay'
              ? subtitleReference
              : outputReference,
            error: undefined,
            updatedAt: completedAt,
          }));
        }
        return {
          ...withTasks,
          artifacts: [...withTasks.artifacts, subtitleArtifact, outputArtifact],
          operations: [...withTasks.operations, operation],
          costs: [...withTasks.costs, cost],
          renderJobs: withTasks.renderJobs.map((item) => item.id === jobId
            ? {
                ...item,
                status: 'completed',
                completedAt,
                updatedAt: completedAt,
                outputArtifactId: outputArtifact.id,
                checksumSha256: outputArtifact.checksumSha256,
                evidence: subtitleDocument.evidence,
                logs: [...item.logs, `artifact_id=${outputArtifact.id}`, `checksum=${outputArtifact.checksumSha256}`],
              }
            : item),
        };
      });
      return this.repository.transition(
        project.id,
        'automated_qa',
        {
          actor: { type: 'process', id: 'native-renderer', role: 'orchestrator' },
          reason: `${input.mode} render completed; automated QA required`,
          relatedArtifactId: outputArtifact.id,
          logs: [`render_job_id=${jobId}`, `duration_ms=${operation.durationMs}`],
        },
        project.revision,
      );
    } catch (error) {
      const occurredAt = this.now();
      const failure: StructuredPipelineError = {
        code: error instanceof VideoRenderError ? error.code : 'RENDER_FAILED',
        message: error instanceof Error ? error.message : 'Unknown render failure',
        stage: 'rendering',
        recoverable: !(error instanceof VideoRenderError) || error.code !== 'NARRATION_REQUIRED',
        occurredAt,
      };
      project = this.repository.require(project.id);
      project = this.repository.update(project.id, project.revision, (current) => ({
        ...current,
        lastError: failure,
        renderJobs: current.renderJobs.map((item) => item.id === jobId
          ? {
              ...item,
              status: controller.signal.aborted ? 'cancelled' : 'failed',
              completedAt: occurredAt,
              updatedAt: occurredAt,
              failure,
              logs: [...item.logs, `error_code=${failure.code}`],
            }
          : item),
      }));
      if (project.pipelineState === 'rendering') {
        project = this.repository.transition(
          project.id,
          controller.signal.aborted ? 'cancelled' : 'render_failed',
          {
            actor: { type: 'process', id: 'native-renderer', role: 'orchestrator' },
            reason: failure.message,
            logs: [`render_job_id=${jobId}`, `error_code=${failure.code}`],
          },
          project.revision,
        );
      }
      throw error instanceof VideoRenderError
        ? error
        : new VideoRenderError('RENDER_FAILED', failure.message);
    } finally {
      this.active.delete(`${project.id}:${jobId}`);
      if (
        jobDirectory.startsWith(`${this.temporaryDirectory}${path.sep}`) &&
        fs.existsSync(jobDirectory)
      ) {
        fs.rmSync(jobDirectory, { recursive: true, force: true });
      }
    }
  }

  cancel(projectId: string, renderJobId: string): void {
    const controller = this.active.get(`${projectId}:${renderJobId}`);
    if (!controller) throw new VideoRenderError('RENDER_NOT_ACTIVE', 'Render job is not active');
    controller.abort();
  }

  private assertReadiness(project: VideoProjectRecord, mode: 'preview' | 'final'): void {
    if (!['asset_planning', 'assets_ready', 'qa_failed', 'human_review', 'render_failed'].includes(project.pipelineState)) {
      throw new VideoRenderError('INVALID_STATE', `Cannot render from ${project.pipelineState}`);
    }
    const blockingTasks = project.manifest.scenes.flatMap((scene) => scene.assetTasks)
      .filter((task) => {
        if (LOCALLY_RENDERED_TASKS.has(task.type)) {
          return ['failed', 'manual_action_required', 'running', 'cancelled'].includes(task.status);
        }
        return task.status !== 'completed';
      });
    if (blockingTasks.length > 0) {
      throw new VideoRenderError(
        'ASSETS_NOT_READY',
        `Blocking asset tasks: ${blockingTasks.map((task) => task.id).join(', ')}`,
      );
    }
    if (mode === 'final' && !project.manifest.narration.asset) {
      throw new VideoRenderError(
        'NARRATION_REQUIRED',
        'Final render requires a narration asset; preview remains available',
      );
    }
    const narrationReference = project.manifest.narration.asset;
    if (mode === 'final' && narrationReference) {
      const artifact = project.artifacts.find((item) => item.id === narrationReference.artifactId);
      const referenceIsValid = artifact !== undefined &&
        artifact.status === 'available' &&
        artifact.checksumSha256 === narrationReference.checksumSha256 &&
        artifact.mediaMetadata.hasAudio === true;
      if (!artifact || !referenceIsValid) {
        throw new VideoRenderError(
          'NARRATION_NOT_FOUND',
          'The manifest narration reference does not resolve to an available validated audio artifact',
        );
      }
      try {
        this.storage.resolveStorageKey(project.id, artifact.storageKey);
      } catch {
        throw new VideoRenderError(
          'NARRATION_NOT_FOUND',
          'The manifest narration artifact is missing from project storage',
        );
      }
    }
  }
}
