import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { FFmpegService, type FootageInspection } from './ffmpeg';
import {
  VideoAssetStorage,
  assertVideoIdentifier,
  checksumFile,
} from './storage';
import type {
  EditDecisionRecord,
  MediaOperationRecord,
  VideoArtifact,
  VideoFormat,
  VideoScene,
} from './types';

export interface FootageCandidateSegment {
  inPointSeconds: number;
  outPointSeconds: number;
  durationSeconds: number;
  score: number;
  rationale: string;
}

export interface FootageProcessingInput {
  projectId: string;
  manifestVersion: number;
  scene: VideoScene;
  format: Pick<VideoFormat, 'width' | 'height' | 'fps'>;
  sourceArtifact: VideoArtifact;
  sourcePath: string;
  inPointSeconds?: number;
  reframeMode?: 'crop' | 'fit';
  decisionType?: 'automatic' | 'manual';
  rationale?: string;
  signal?: AbortSignal;
}

export interface FootageProcessingResult {
  artifact: VideoArtifact;
  decision: EditDecisionRecord;
  operations: MediaOperationRecord[];
  inspection: FootageInspection;
}

export interface FootageProcessingAdapter {
  readonly engine: 'native_ffmpeg' | 'video_use';
  inspect(sourcePath: string): Promise<FootageInspection>;
  suggestSegments(sourcePath: string, targetDurationSeconds: number): Promise<FootageCandidateSegment[]>;
  process(input: FootageProcessingInput): Promise<FootageProcessingResult>;
}

export interface NativeFootageAdapterOptions {
  temporaryDirectory: string;
  id?: () => string;
  now?: () => string;
}

export class FootageProcessingError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_INPUT'
      | 'CHECKSUM_MISMATCH'
      | 'RIGHTS_REQUIRED'
      | 'SOURCE_TOO_SHORT',
    message: string,
  ) {
    super(message);
    this.name = 'FootageProcessingError';
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export class NativeFootageProcessingAdapter implements FootageProcessingAdapter {
  readonly engine = 'native_ffmpeg' as const;
  private readonly temporaryDirectory: string;
  private readonly id: () => string;
  private readonly now: () => string;

  constructor(
    options: NativeFootageAdapterOptions,
    private readonly ffmpeg: FFmpegService,
    private readonly storage: VideoAssetStorage,
  ) {
    this.temporaryDirectory = path.resolve(options.temporaryDirectory);
    this.id = options.id ?? randomUUID;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async inspect(sourcePath: string): Promise<FootageInspection> {
    return await this.ffmpeg.validateMedia(sourcePath, 'video');
  }

  async suggestSegments(
    sourcePath: string,
    targetDurationSeconds: number,
  ): Promise<FootageCandidateSegment[]> {
    if (!Number.isFinite(targetDurationSeconds) || targetDurationSeconds <= 0) {
      throw new FootageProcessingError('INVALID_INPUT', 'Target duration must be positive');
    }
    const inspection = await this.inspect(sourcePath);
    const sourceDuration = inspection.metadata.durationSeconds ?? 0;
    if (sourceDuration + 0.05 < targetDurationSeconds) {
      throw new FootageProcessingError(
        'SOURCE_TOO_SHORT',
        'Source footage is shorter than the authoritative scene duration',
      );
    }
    const latestStart = Math.max(0, sourceDuration - targetDurationSeconds);
    const starts = [0, latestStart / 2, latestStart]
      .map((value) => Math.round(value * 1000) / 1000)
      .filter((value, index, values) => values.indexOf(value) === index);
    return starts.map((inPointSeconds, index) => ({
      inPointSeconds,
      outPointSeconds: inPointSeconds + targetDurationSeconds,
      durationSeconds: targetDurationSeconds,
      score: Math.round((1 - Math.abs(index - (starts.length - 1) / 2) * 0.1) * 100) / 100,
      rationale:
        'Timing-only candidate; semantic content requires editor review against the approved scene',
    }));
  }

  async process(input: FootageProcessingInput): Promise<FootageProcessingResult> {
    assertVideoIdentifier(input.projectId, 'Project ID');
    assertVideoIdentifier(input.scene.id, 'Scene ID');
    if (!Number.isInteger(input.manifestVersion) || input.manifestVersion < 1) {
      throw new FootageProcessingError('INVALID_INPUT', 'Manifest version must be positive');
    }
    if (input.sourceArtifact.projectId !== input.projectId) {
      throw new FootageProcessingError('INVALID_INPUT', 'Source artifact belongs to another project');
    }
    if (input.sourceArtifact.status !== 'available') {
      throw new FootageProcessingError('INVALID_INPUT', 'Source artifact is not available');
    }
    if (!input.sourceArtifact.provenance.license?.trim()) {
      throw new FootageProcessingError(
        'RIGHTS_REQUIRED',
        'Real footage requires recorded license or rights metadata before processing',
      );
    }
    const actualChecksum = await checksumFile(input.sourcePath);
    if (actualChecksum !== input.sourceArtifact.checksumSha256) {
      throw new FootageProcessingError(
        'CHECKSUM_MISMATCH',
        'Source file checksum does not match the selected artifact',
      );
    }

    const inspection = await this.inspect(input.sourcePath);
    const candidates = await this.suggestSegments(input.sourcePath, input.scene.durationSeconds);
    const maximumStart = (inspection.metadata.durationSeconds ?? 0) - input.scene.durationSeconds;
    const selectedInPoint = input.inPointSeconds === undefined
      ? candidates[Math.floor(candidates.length / 2)].inPointSeconds
      : input.inPointSeconds;
    if (!Number.isFinite(selectedInPoint) || selectedInPoint < 0 || selectedInPoint > maximumStart + 0.05) {
      throw new FootageProcessingError('INVALID_INPUT', 'Selected in-point is outside source footage');
    }
    const inPointSeconds = clamp(selectedInPoint, 0, Math.max(0, maximumStart));
    const outPointSeconds = inPointSeconds + input.scene.durationSeconds;
    const reframeMode = input.reframeMode ?? 'crop';
    const decisionType = input.decisionType ?? (input.inPointSeconds === undefined ? 'automatic' : 'manual');
    const jobDirectory = path.join(
      this.temporaryDirectory,
      input.projectId,
      `${input.scene.id}-${randomUUID()}`,
    );
    const trimmedPath = path.join(jobDirectory, 'trimmed.mp4');
    const reframedPath = path.join(jobDirectory, 'reframed.mp4');
    fs.mkdirSync(jobDirectory, { recursive: true, mode: 0o700 });

    try {
      const trimStarted = performance.now();
      const trimStartedAt = this.now();
      await this.ffmpeg.trimVideo(
        input.sourcePath,
        trimmedPath,
        inPointSeconds,
        input.scene.durationSeconds,
        input.signal,
      );
      const trimmedChecksum = await checksumFile(trimmedPath);
      const trimCompletedAt = this.now();
      const trimOperation: MediaOperationRecord = {
        id: this.id(),
        projectId: input.projectId,
        manifestVersion: input.manifestVersion,
        sceneId: input.scene.id,
        operation: 'trim',
        tool: 'ffmpeg-native',
        inputArtifactIds: [input.sourceArtifact.id],
        inputChecksums: [input.sourceArtifact.checksumSha256],
        outputChecksumSha256: trimmedChecksum,
        parameters: {
          inPointSeconds,
          outPointSeconds,
          durationSeconds: input.scene.durationSeconds,
        },
        status: 'completed',
        startedAt: trimStartedAt,
        completedAt: trimCompletedAt,
        durationMs: Math.round(performance.now() - trimStarted),
      };

      const reframeStarted = performance.now();
      const reframeStartedAt = this.now();
      const reframedInspection = await this.ffmpeg.reframeVideo(
        trimmedPath,
        reframedPath,
        input.format,
        reframeMode,
        input.signal,
      );
      const reframeCompletedAt = this.now();
      const artifact = await this.storage.storeMedia({
        projectId: input.projectId,
        sceneId: input.scene.id,
        manifestVersion: input.manifestVersion,
        sourcePath: reframedPath,
        category: 'generated-assets',
        kind: 'video',
        producingTool: 'ffmpeg-native-footage-adapter',
        mediaMetadata: reframedInspection.metadata,
        originalFilename: `${input.scene.id}-footage.mp4`,
        provenance: {
          kind: 'derived',
          sourceArtifactIds: [input.sourceArtifact.id],
          provider: 'native_ffmpeg',
          synthetic: false,
          license: input.sourceArtifact.provenance.license,
          notes: 'Prepared from approved real footage; edit decision record required',
        },
      });
      const reframeOperation: MediaOperationRecord = {
        id: this.id(),
        projectId: input.projectId,
        manifestVersion: input.manifestVersion,
        sceneId: input.scene.id,
        operation: reframeMode === 'crop' ? 'crop' : 'pad',
        tool: 'ffmpeg-native',
        inputArtifactIds: [input.sourceArtifact.id],
        inputChecksums: [trimmedChecksum],
        outputArtifactId: artifact.id,
        outputChecksumSha256: artifact.checksumSha256,
        parameters: {
          mode: reframeMode,
          width: input.format.width,
          height: input.format.height,
          fps: input.format.fps,
        },
        status: 'completed',
        startedAt: reframeStartedAt,
        completedAt: reframeCompletedAt,
        durationMs: Math.round(performance.now() - reframeStarted),
      };
      const decision: EditDecisionRecord = {
        id: this.id(),
        projectId: input.projectId,
        manifestVersion: input.manifestVersion,
        sceneId: input.scene.id,
        sourceArtifactId: input.sourceArtifact.id,
        decisionType,
        inPointSeconds,
        outPointSeconds,
        targetDurationSeconds: input.scene.durationSeconds,
        reframeMode,
        rationale:
          input.rationale?.trim() ||
          'Centered timing candidate selected automatically; editor must verify semantic alignment',
        signals: {
          sourceDurationSeconds: inspection.metadata.durationSeconds ?? 0,
          sourceWidth: inspection.metadata.width ?? 0,
          sourceHeight: inspection.metadata.height ?? 0,
          semanticAnalysisPerformed: false,
        },
        createdBy: this.engine,
        createdAt: this.now(),
      };
      return {
        artifact,
        decision,
        operations: [trimOperation, reframeOperation],
        inspection,
      };
    } finally {
      if (
        jobDirectory.startsWith(`${this.temporaryDirectory}${path.sep}`) &&
        fs.existsSync(jobDirectory)
      ) {
        fs.rmSync(jobDirectory, { recursive: true, force: true });
      }
    }
  }
}
