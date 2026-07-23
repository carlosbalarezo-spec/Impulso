import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { bundle } from '@remotion/bundler';
import {
  makeCancelSignal,
  renderMedia,
  selectComposition,
} from '@remotion/renderer';
import type { ImpulseVideoProps } from '../../../../remotion/types';
import type { FFmpegService } from '../ffmpeg';
import { assertVideoIdentifier, type VideoAssetStorage } from '../storage';
import { validateVideoManifest } from '../stateMachine';
import type { VideoProjectManifest } from '../types';
import type {
  CompositionAdapter,
  CompositionInput,
  CompositionRenderResult,
  CompositionValidationResult,
} from './types';

export class RemotionAdapterError extends Error {
  constructor(
    public readonly code:
      | 'CONFIGURATION_REQUIRED'
      | 'INVALID_PROJECT'
      | 'UNSAFE_ASSET_URL'
      | 'RENDER_FAILED'
      | 'RENDER_CANCELLED',
    message: string,
  ) {
    super(message);
    this.name = 'RemotionAdapterError';
  }
}

export interface RemotionAdapterOptions {
  enabled: boolean;
  licenseAcknowledged: boolean;
  licenseKey?: string;
  rootDirectory?: string;
  entryPoint?: string;
  temporaryDirectory: string;
  browserExecutable?: string;
  concurrency?: number;
}

const REMOTION_VERSION = '4.0.496';
const REMOTION_ZOD_VERSION = '4.3.6';

function isLocalAssetUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'data:' ||
      ((url.protocol === 'http:' || url.protocol === 'https:') &&
        ['127.0.0.1', 'localhost', '::1'].includes(url.hostname))
    );
  } catch {
    return false;
  }
}

export class RemotionCompositionAdapter implements CompositionAdapter {
  readonly engine = 'remotion' as const;
  private readonly rootDirectory: string;
  private readonly entryPoint: string;
  private readonly temporaryDirectory: string;

  constructor(
    private readonly options: RemotionAdapterOptions,
    private readonly storage: VideoAssetStorage,
    private readonly ffmpeg: FFmpegService,
  ) {
    this.rootDirectory = path.resolve(options.rootDirectory ?? process.cwd());
    this.entryPoint = path.resolve(options.entryPoint ?? path.join(this.rootDirectory, 'remotion/index.ts'));
    this.temporaryDirectory = path.resolve(options.temporaryDirectory);
  }

  async validateConfiguration(): Promise<CompositionValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    if (!this.options.enabled) errors.push('Remotion is disabled');
    if (!this.options.licenseAcknowledged) {
      errors.push('Remotion license eligibility has not been acknowledged by the operator');
    }
    if (
      this.options.concurrency !== undefined &&
      (!Number.isInteger(this.options.concurrency) ||
        this.options.concurrency < 1 ||
        this.options.concurrency > 8)
    ) {
      errors.push('Remotion concurrency must be an integer between 1 and 8');
    }
    if (!fs.existsSync(this.entryPoint) || !fs.statSync(this.entryPoint).isFile()) {
      errors.push('Remotion entry point is missing');
    }
    if (this.options.browserExecutable) {
      if (
        !path.isAbsolute(this.options.browserExecutable) ||
        !fs.existsSync(this.options.browserExecutable) ||
        !fs.statSync(this.options.browserExecutable).isFile()
      ) {
        errors.push('Configured Remotion browser executable is invalid');
      }
    } else {
      warnings.push('No browser executable is configured; Remotion may download a compatible browser');
    }

    try {
      os.networkInterfaces();
    } catch {
      errors.push(
        'Node runtime cannot enumerate network interfaces; Remotion cannot start its loopback render server on this host',
      );
    }

    try {
      const packageDocument = JSON.parse(
        fs.readFileSync(path.join(this.rootDirectory, 'package.json'), 'utf8'),
      ) as { dependencies?: Record<string, string> };
      for (const packageName of [
        'remotion',
        '@remotion/bundler',
        '@remotion/cli',
        '@remotion/player',
        '@remotion/renderer',
      ]) {
        if (packageDocument.dependencies?.[packageName] !== REMOTION_VERSION) {
          errors.push(`${packageName} must be pinned exactly to ${REMOTION_VERSION}`);
        }
      }
      if (packageDocument.dependencies?.zod !== REMOTION_ZOD_VERSION) {
        errors.push(`zod must be pinned exactly to ${REMOTION_ZOD_VERSION} for Remotion CLI`);
      }
    } catch {
      errors.push('Unable to verify installed Remotion package versions');
    }

    return { valid: errors.length === 0, errors, warnings, engine: this.engine };
  }

  async validateProject(manifest: VideoProjectManifest): Promise<CompositionValidationResult> {
    const domainValidation = validateVideoManifest(manifest);
    const errors = [...domainValidation.errors];
    const warnings = [...domainValidation.warnings];
    if (!['9:16', '4:5'].includes(manifest.format.aspectRatio)) {
      errors.push('The initial Remotion template supports vertical 9:16 and 4:5 formats only');
    }
    if (manifest.scenes.some((scene) => scene.onScreenText.some((text) => text.length > 180))) {
      errors.push('On-screen text exceeds the 180-character mobile-safe limit');
    }
    for (const scene of manifest.scenes) {
      if (scene.sourceIds.length > 0) {
        const hasCitation = scene.sourceIds.some((sourceId) =>
          manifest.sources.some(
            (source) => source.id === sourceId && source.overlayCitation.trim().length > 0,
          ),
        );
        if (!hasCitation) errors.push(`Scene ${scene.id} has no renderable source citation`);
      }
    }
    return { valid: errors.length === 0, errors, warnings, engine: this.engine };
  }

  async render(input: CompositionInput): Promise<CompositionRenderResult> {
    const projectValidation = await this.validateProject(input.project.manifest);
    if (!projectValidation.valid) {
      throw new RemotionAdapterError('INVALID_PROJECT', projectValidation.errors.join('; '));
    }
    assertVideoIdentifier(input.project.id, 'Project ID');
    assertVideoIdentifier(input.renderJobId, 'Render job ID');
    for (const assetUrl of Object.values(input.sceneAssetUrls ?? {})) {
      if (!isLocalAssetUrl(assetUrl)) {
        throw new RemotionAdapterError(
          'UNSAFE_ASSET_URL',
          'Remotion asset URLs must be data URLs or loopback URLs served by IMPULSO',
        );
      }
    }
    const configuration = await this.validateConfiguration();
    if (!configuration.valid) {
      throw new RemotionAdapterError('CONFIGURATION_REQUIRED', configuration.errors.join('; '));
    }

    const startedAt = performance.now();
    const logs = [`remotion_version=${REMOTION_VERSION}`, `mode=${input.mode}`];
    const jobDirectory = path.join(
      this.temporaryDirectory,
      input.project.id,
      `${input.renderJobId}-${randomUUID()}`,
    );
    const bundleDirectory = path.join(jobDirectory, 'bundle');
    const outputPath = path.join(jobDirectory, 'output.mp4');
    fs.mkdirSync(jobDirectory, { recursive: true, mode: 0o700 });
    const cancellation = makeCancelSignal();
    const onAbort = (): void => cancellation.cancel();
    input.signal?.addEventListener('abort', onAbort, { once: true });
    if (input.signal?.aborted) onAbort();

    try {
      const serveUrl = await bundle({
        entryPoint: this.entryPoint,
        outDir: bundleDirectory,
        rootDir: this.rootDirectory,
        publicDir: null,
        enableCaching: true,
        onProgress: (progress) => {
          const percent = Math.round(progress * 100);
          if (percent % 25 === 0) logs.push(`bundle_progress=${percent}`);
        },
        onSymlinkDetected: (symlinkPath) => {
          throw new RemotionAdapterError(
            'INVALID_PROJECT',
            `Symlink detected while bundling: ${path.basename(symlinkPath)}`,
          );
        },
      });
      const props: ImpulseVideoProps = {
        manifest: structuredClone(input.project.manifest),
        sceneAssetUrls: structuredClone(input.sceneAssetUrls ?? {}),
        showSafeAreas: input.mode === 'preview',
        renderMode: input.mode,
      };
      const composition = await selectComposition({
        serveUrl,
        id: 'ImpulseVerticalVideo',
        inputProps: props,
        browserExecutable: this.options.browserExecutable ?? null,
        timeoutInMilliseconds: 60_000,
        logLevel: 'error',
      });
      let reportedProgress = -1;
      await renderMedia({
        serveUrl,
        composition,
        inputProps: props,
        codec: 'h264',
        audioCodec: 'aac',
        pixelFormat: 'yuv420p',
        crf: input.mode === 'preview' ? 28 : 20,
        outputLocation: outputPath,
        overwrite: false,
        concurrency: this.options.concurrency ?? 1,
        browserExecutable: this.options.browserExecutable ?? null,
        cancelSignal: cancellation.cancelSignal,
        licenseKey: this.options.licenseKey ?? null,
        logLevel: 'error',
        metadata: {
          impulso_project_id: input.project.id,
          impulso_manifest_version: String(input.project.manifest.version),
          impulso_synthetic_media: String(
            input.project.manifest.globalVisualDirection.syntheticMediaDisclosure,
          ),
        },
        onProgress: ({ progress }) => {
          const rounded = Math.floor(progress * 10) * 10;
          if (rounded > reportedProgress) {
            reportedProgress = rounded;
            logs.push(`render_progress=${rounded}`);
          }
        },
      });
      const inspection = await this.ffmpeg.validateMedia(outputPath, 'video');
      const artifact = await this.storage.storeMedia({
        projectId: input.project.id,
        manifestVersion: input.project.manifest.version,
        sourcePath: outputPath,
        category: input.outputCategory,
        kind: 'video',
        producingTool: `remotion-${REMOTION_VERSION}`,
        mediaMetadata: inspection.metadata,
        originalFilename: `${input.project.manifest.slug}-${input.mode}.mp4`,
        provenance: {
          kind: 'derived',
          sourceArtifactIds: input.project.artifacts.map((artifactItem) => artifactItem.id),
          provider: 'remotion',
          synthetic: input.project.manifest.globalVisualDirection.syntheticMediaDisclosure,
          license: 'Operator acknowledged applicable Remotion license and asset rights',
          notes: `Render job ${input.renderJobId}`,
        },
      });
      logs.push(`artifact_id=${artifact.id}`);
      return {
        engine: this.engine,
        artifact,
        durationMs: Math.round(performance.now() - startedAt),
        logs,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Remotion failure';
      if (input.signal?.aborted || /cancel/i.test(message)) {
        throw new RemotionAdapterError('RENDER_CANCELLED', 'Remotion render was cancelled');
      }
      const configurationFailure = /browser|chrome|download|executable/i.test(message);
      throw new RemotionAdapterError(
        configurationFailure ? 'CONFIGURATION_REQUIRED' : 'RENDER_FAILED',
        `Remotion render failed: ${message}`,
      );
    } finally {
      input.signal?.removeEventListener('abort', onAbort);
      if (
        jobDirectory.startsWith(`${this.temporaryDirectory}${path.sep}`) &&
        fs.existsSync(jobDirectory)
      ) {
        fs.rmSync(jobDirectory, { recursive: true, force: true });
      }
    }
  }
}
