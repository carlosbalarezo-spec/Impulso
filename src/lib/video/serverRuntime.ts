import 'server-only';
import { getCandidateById, getEditorialPackageById } from '../db';
import { loadVideoConfig } from './config';
import { FFmpegService } from './ffmpeg';
import { ManualImportAdapter } from './manualImportAdapter';
import { VideoOrchestrationService } from './orchestrator';
import { VideoProjectRepository } from './repository';
import { VideoAssetStorage } from './storage';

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

export function getVideoServerRuntime(): {
  config: typeof config;
  repository: typeof repository;
  storage: typeof storage;
  ffmpeg: typeof ffmpeg;
  orchestrator: typeof orchestrator;
  manualImport: typeof manualImport;
} {
  return { config, repository, storage, ffmpeg, orchestrator, manualImport };
}
