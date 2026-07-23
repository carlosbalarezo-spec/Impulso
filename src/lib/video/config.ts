import path from 'node:path';
import { isVideoApiAuthenticationConfigured } from './apiAuth';

export interface VideoRuntimeConfig {
  ffmpegPath: string;
  ffprobePath: string;
  storagePath: string;
  renderTempPath: string;
  maxUploadBytes: number;
  maxConcurrentRenderJobs: number;
  maxConcurrentGenerationJobs: number;
  enableRemotion: boolean;
  enableHyperframes: boolean;
  enableVideoUse: boolean;
  enableExternalVideoGeneration: boolean;
  remotionLicenseAcknowledged: boolean;
  apiAuthenticationConfigured: boolean;
  aiVideoProvider?: string;
  aiVideoApiBaseUrl?: string;
  aiVideoApiKey?: string;
}

export interface ConfigurationHealth {
  status: 'ready' | 'configuration_required';
  checks: Array<{
    name: string;
    status: 'ready' | 'disabled' | 'configuration_required' | 'unsupported';
    message: string;
  }>;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function parsePositiveInteger(
  value: string | undefined,
  fallback: number,
  name: string,
  maximum: number,
): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > maximum) {
    throw new Error(`${name} must be a positive integer no greater than ${maximum}`);
  }
  return parsed;
}

function resolveConfiguredPath(value: string | undefined, fallback: string): string {
  const selected = value?.trim() || fallback;
  return path.isAbsolute(selected)
    ? path.normalize(selected)
    : path.resolve(/* turbopackIgnore: true */ process.cwd(), selected);
}

export function loadVideoConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): VideoRuntimeConfig {
  return {
    ffmpegPath: environment.FFMPEG_PATH?.trim() || 'ffmpeg',
    ffprobePath: environment.FFPROBE_PATH?.trim() || 'ffprobe',
    storagePath: resolveConfiguredPath(environment.VIDEO_STORAGE_PATH, 'storage/video-projects'),
    renderTempPath: resolveConfiguredPath(environment.VIDEO_RENDER_TEMP_PATH, '.video-tmp'),
    maxUploadBytes: parsePositiveInteger(
      environment.VIDEO_MAX_UPLOAD_BYTES,
      200 * 1024 * 1024,
      'VIDEO_MAX_UPLOAD_BYTES',
      2 * 1024 * 1024 * 1024,
    ),
    maxConcurrentRenderJobs: parsePositiveInteger(
      environment.MAX_CONCURRENT_RENDER_JOBS,
      1,
      'MAX_CONCURRENT_RENDER_JOBS',
      8,
    ),
    maxConcurrentGenerationJobs: parsePositiveInteger(
      environment.MAX_CONCURRENT_GENERATION_JOBS,
      2,
      'MAX_CONCURRENT_GENERATION_JOBS',
      16,
    ),
    enableRemotion: parseBoolean(environment.ENABLE_REMOTION, false),
    enableHyperframes: parseBoolean(environment.ENABLE_HYPERFRAMES, false),
    enableVideoUse: parseBoolean(environment.ENABLE_VIDEO_USE, false),
    enableExternalVideoGeneration: parseBoolean(
      environment.ENABLE_EXTERNAL_VIDEO_GENERATION,
      false,
    ),
    remotionLicenseAcknowledged: parseBoolean(
      environment.IMPULSO_REMOTION_LICENSE_ACK,
      false,
    ),
    apiAuthenticationConfigured: isVideoApiAuthenticationConfigured(environment),
    aiVideoProvider: environment.AI_VIDEO_PROVIDER?.trim() || undefined,
    aiVideoApiBaseUrl: environment.AI_VIDEO_API_BASE_URL?.trim() || undefined,
    aiVideoApiKey: environment.AI_VIDEO_API_KEY?.trim() || undefined,
  };
}

export function getSafeConfigurationHealth(config: VideoRuntimeConfig): ConfigurationHealth {
  const checks: ConfigurationHealth['checks'] = [
    {
      name: 'ffmpeg',
      status: 'ready',
      message: 'Path configured; runtime availability is checked separately.',
    },
    {
      name: 'storage',
      status: 'ready',
      message: 'Project-scoped storage path configured.',
    },
  ];

  checks.push({
    name: 'api_authentication',
    status: config.apiAuthenticationConfigured ? 'ready' : 'configuration_required',
    message: config.apiAuthenticationConfigured
      ? 'Video API bearer authentication is configured.'
      : 'Set IMPULSO_VIDEO_API_TOKEN before enabling video API writes.',
  });

  checks.push({
    name: 'remotion',
    status: !config.enableRemotion
      ? 'disabled'
      : config.remotionLicenseAcknowledged
        ? 'ready'
        : 'configuration_required',
    message: !config.enableRemotion
      ? 'Remotion is disabled.'
      : config.remotionLicenseAcknowledged
        ? 'Remotion enabled with operator license acknowledgement.'
        : 'Set IMPULSO_REMOTION_LICENSE_ACK after validating license eligibility.',
  });
  checks.push({
    name: 'hyperframes',
    status: config.enableHyperframes ? 'unsupported' : 'disabled',
    message: config.enableHyperframes
      ? 'HyperFrames has no verified published package; execution remains blocked.'
      : 'HyperFrames is disabled.',
  });
  checks.push({
    name: 'video_use',
    status: config.enableVideoUse ? 'unsupported' : 'disabled',
    message: config.enableVideoUse
      ? 'video-use is not an embeddable SDK; the native FFmpeg adapter is used.'
      : 'video-use is disabled; the native FFmpeg adapter remains available.',
  });

  const externalReady = Boolean(
    config.aiVideoProvider && config.aiVideoApiBaseUrl && config.aiVideoApiKey,
  );
  checks.push({
    name: 'external_video_generation',
    status: !config.enableExternalVideoGeneration
      ? 'disabled'
      : externalReady
        ? 'ready'
        : 'configuration_required',
    message: !config.enableExternalVideoGeneration
      ? 'External video generation is disabled; manual import is available.'
      : externalReady
        ? 'Provider name, API endpoint and credential are configured.'
        : 'Provider name, API endpoint or credential is missing; use manual import.',
  });

  return {
    status: checks.some((check) =>
      ['configuration_required', 'unsupported'].includes(check.status),
    )
      ? 'configuration_required'
      : 'ready',
    checks,
  };
}
