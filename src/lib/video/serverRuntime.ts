import 'server-only';
import { getCandidateById, getEditorialPackageById } from '../db';
import { loadVideoConfig } from './config';
import { FFmpegService } from './ffmpeg';
import { ManualImportAdapter } from './manualImportAdapter';
import { VideoOrchestrationService } from './orchestrator';
import { VideoProjectRepository } from './repository';
import { VideoAssetStorage } from './storage';
import { VideoQAService } from './qa';
import { VideoGovernanceService } from './governance';
import { NativeVideoRenderService } from './renderService';

const config = loadVideoConfig();
const repository = new VideoProjectRepository();
const storage = new VideoAssetStorage({ rootPath: config.storagePath });
const ffmpeg = new FFmpegService({
  ffmpegPath: config.ffmpegPath,
  ffprobePath: config.ffprobePath,
  maxUploadBytes: config.maxUploadBytes,
});
const orchestrator = new VideoOrchestrationService(
  repository,
  getEditorialPackageById,
  getCandidateById,
);
const manualImport = new ManualImportAdapter(repository, storage, ffmpeg);
const qa = new VideoQAService(repository, storage, ffmpeg);
const governance = new VideoGovernanceService(repository);
const render = new NativeVideoRenderService(repository, storage, ffmpeg, {
  temporaryDirectory: config.renderTempPath,
  maxConcurrentJobs: config.maxConcurrentRenderJobs,
});

export function getVideoServerRuntime(): {
  config: typeof config;
  repository: typeof repository;
  storage: typeof storage;
  ffmpeg: typeof ffmpeg;
  orchestrator: typeof orchestrator;
  manualImport: typeof manualImport;
  qa: typeof qa;
  governance: typeof governance;
  render: typeof render;
} {
  return {
    config,
    repository,
    storage,
    ffmpeg,
    orchestrator,
    manualImport,
    qa,
    governance,
    render,
  };
}
