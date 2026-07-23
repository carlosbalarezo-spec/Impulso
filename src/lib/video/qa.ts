import { randomUUID } from 'node:crypto';
import { checkScriptCompliance } from '../compliance';
import type { FFmpegService, FootageInspection, MediaQualityAnalysis } from './ffmpeg';
import { sha256SceneEditorialPlan, sha256Text } from './integrity';
import type { VideoProjectRepository } from './repository';
import type { VideoAssetStorage } from './storage';
import { checksumFile } from './storage';
import type {
  QACheckResult,
  RenderJob,
  VideoArtifact,
  VideoProjectRecord,
  VideoQAReport,
} from './types';

export class VideoQAError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_STATE'
      | 'RENDER_NOT_FOUND'
      | 'RENDER_NOT_COMPLETE'
      | 'ARTIFACT_NOT_FOUND',
    message: string,
  ) {
    super(message);
    this.name = 'VideoQAError';
  }
}

function result(
  name: QACheckResult['name'],
  passed: boolean,
  message: string,
  measuredValue?: QACheckResult['measuredValue'],
  expectedValue?: QACheckResult['expectedValue'],
  warning = false,
): QACheckResult {
  return {
    name,
    status: passed ? (warning ? 'warning' : 'passed') : 'failed',
    message,
    measuredValue,
    expectedValue,
  };
}

function mediaArtifacts(project: VideoProjectRecord): VideoArtifact[] {
  return project.artifacts.filter((artifact) =>
    artifact.mediaMetadata.hasVideo ||
    artifact.mediaMetadata.hasAudio ||
    artifact.mediaMetadata.mimeType?.startsWith('image/'),
  );
}

export function evaluateAutomatedQA(input: {
  project: VideoProjectRecord;
  renderJob: RenderJob;
  artifact: VideoArtifact;
  actualChecksumSha256: string;
  inspection: FootageInspection;
  quality: MediaQualityAnalysis;
  id?: string;
  now?: string;
}): VideoQAReport {
  const { project, renderJob, artifact, inspection, quality } = input;
  const manifest = project.manifest;
  const metadata = inspection.metadata;
  const evidence = renderJob.evidence;
  const checks: QACheckResult[] = [];
  const duration = metadata.durationSeconds ?? 0;
  const durationTolerance = Math.max(0.5, manifest.format.targetDurationSeconds * 0.03);
  checks.push(result(
    'expected_duration',
    Math.abs(duration - manifest.format.targetDurationSeconds) <= durationTolerance,
    'Rendered duration must match the approved manifest.',
    duration,
    manifest.format.targetDurationSeconds,
  ));
  checks.push(result(
    'resolution',
    metadata.width === manifest.format.width && metadata.height === manifest.format.height,
    'Rendered dimensions must match the approved format.',
    `${metadata.width ?? 0}x${metadata.height ?? 0}`,
    `${manifest.format.width}x${manifest.format.height}`,
  ));
  const actualRatio = (metadata.width ?? 0) / Math.max(1, metadata.height ?? 0);
  const expectedRatio = manifest.format.width / manifest.format.height;
  checks.push(result(
    'aspect_ratio',
    Math.abs(actualRatio - expectedRatio) <= 0.01,
    'Rendered aspect ratio must match the manifest.',
    Math.round(actualRatio * 1000) / 1000,
    Math.round(expectedRatio * 1000) / 1000,
  ));
  checks.push(result(
    'frame_rate',
    Math.abs((metadata.fps ?? 0) - manifest.format.fps) <= 0.1,
    'Frame rate must match the manifest.',
    metadata.fps ?? 0,
    manifest.format.fps,
  ));
  checks.push(result(
    'audio_presence',
    metadata.hasAudio === true,
    'A final video requires an audio stream.',
    metadata.hasAudio ?? false,
    true,
  ));
  const loudness = quality.integratedLufs;
  checks.push(result(
    'audio_loudness',
    loudness !== undefined && loudness >= -19 && loudness <= -13,
    'Integrated loudness should remain within the IMPULSO delivery window.',
    loudness ?? 'unavailable',
    '-16 LUFS ±3',
  ));
  const maximumVolume = quality.maximumVolumeDb;
  checks.push(result(
    'clipping',
    maximumVolume !== undefined && maximumVolume <= -0.5,
    'Maximum audio level must retain headroom and avoid clipping.',
    maximumVolume ?? 'unavailable',
    '<= -0.5 dB',
  ));
  const blackLimit = Math.max(0.5, duration * 0.1);
  checks.push(result(
    'black_frames',
    quality.blackDurationSeconds <= blackLimit,
    'Extended black frames are not allowed.',
    quality.blackDurationSeconds,
    `<= ${blackLimit}s`,
  ));
  const freezeLimit = Math.max(0.75, duration * 0.2);
  checks.push(result(
    'frozen_frames',
    quality.frozenDurationSeconds <= freezeLimit,
    'Extended frozen sequences require editorial review.',
    quality.frozenDurationSeconds,
    `<= ${freezeLimit}s`,
  ));

  const blockingTasks = manifest.scenes.flatMap((scene) => scene.assetTasks)
    .filter((task) => ['failed', 'manual_action_required', 'running', 'cancelled'].includes(task.status));
  checks.push(result(
    'missing_assets',
    blockingTasks.length === 0,
    'No failed, cancelled, running or manual asset task may remain.',
    blockingTasks.length,
    0,
  ));

  const subtitleCoverage = evidence !== undefined && manifest.scenes.every((scene) =>
    evidence.subtitleCues.some((cue) =>
      cue.sceneId === scene.id &&
      cue.textSha256 === sha256Text(scene.narrationText) &&
      cue.endSeconds > cue.startSeconds,
    ),
  );
  checks.push(result(
    'subtitle_coverage',
    subtitleCoverage,
    'Every scene narration must have a version-matched subtitle cue.',
    evidence?.subtitleCues.length ?? 0,
    manifest.scenes.length,
  ));

  const requiredCitations = manifest.scenes.reduce((sum, scene) => sum + scene.sourceIds.length, 0);
  const citationCoverage = evidence !== undefined && manifest.scenes.every((scene) =>
    scene.sourceIds.every((sourceId) => evidence.citationOverlays.some((overlay) => {
      const source = manifest.sources.find((item) => item.id === sourceId);
      return overlay.sceneId === scene.id &&
        overlay.sourceId === sourceId &&
        overlay.textSha256 === sha256Text(source?.overlayCitation ?? '') &&
        overlay.endSeconds - overlay.startSeconds >= Math.min(1.5, scene.durationSeconds);
    })),
  );
  checks.push(result(
    'citation_visibility',
    citationCoverage,
    'Every source association requires a readable on-screen citation.',
    evidence?.citationOverlays.length ?? 0,
    requiredCitations,
  ));
  checks.push(result(
    'narration_script_correspondence',
    evidence?.narrationScriptSha256 === sha256Text(manifest.narration.script),
    'Rendered narration evidence must match the approved script hash.',
    evidence?.narrationScriptSha256 ?? 'missing',
    sha256Text(manifest.narration.script),
  ));
  checks.push(result(
    'scene_manifest_correspondence',
    evidence?.sceneManifestSha256 === sha256SceneEditorialPlan(manifest.scenes),
    'Rendered scene evidence must match the approved scene manifest.',
    evidence?.sceneManifestSha256 ?? 'missing',
    sha256SceneEditorialPlan(manifest.scenes),
  ));
  const compliance = checkScriptCompliance(
    [manifest.title, manifest.narration.script, ...manifest.scenes.flatMap((scene) => scene.onScreenText)].join(' | '),
  );
  checks.push(result(
    'prohibited_language',
    compliance.isCompliant,
    compliance.isCompliant
      ? 'Rendered text passes the existing IMPULSO language policy.'
      : `Detected ${compliance.violations.length} prohibited expression(s).`,
    compliance.violations.length,
    0,
  ));
  const safetyFlags = manifest.scenes.flatMap((scene) => scene.safetyFlags);
  checks.push(result(
    'unresolved_safety_flags',
    safetyFlags.length === 0,
    'All scene safety flags must be resolved before approval.',
    safetyFlags.length,
    0,
  ));
  const minorFlags = safetyFlags.filter((flag) => /minor|menor|child|niñ/i.test(flag));
  checks.push(result(
    'minors_review',
    minorFlags.length === 0,
    'Content involving minors requires a dedicated resolved review.',
    minorFlags.length,
    0,
  ));
  const syntheticMedia = manifest.globalVisualDirection.syntheticMediaDisclosure ||
    mediaArtifacts(project).some((item) => item.provenance.synthetic);
  checks.push(result(
    'synthetic_media_disclosure',
    !syntheticMedia || (
      manifest.globalVisualDirection.syntheticMediaDisclosure &&
      evidence?.syntheticDisclosureRendered === true
    ),
    'Synthetic media must be tagged in metadata and visibly disclosed when policy requires it.',
    evidence?.syntheticDisclosureRendered ?? false,
    syntheticMedia,
  ));
  const unlicensedAssets = mediaArtifacts(project).filter((item) => !item.provenance.license?.trim());
  checks.push(result(
    'asset_rights',
    unlicensedAssets.length === 0,
    'Every media asset must include license or usage-rights metadata.',
    unlicensedAssets.length,
    0,
  ));
  const integrityValid =
    input.actualChecksumSha256 === artifact.checksumSha256 &&
    renderJob.checksumSha256 === artifact.checksumSha256 &&
    renderJob.outputArtifactId === artifact.id &&
    renderJob.manifestVersion === manifest.version;
  checks.push(result(
    'final_export_integrity',
    integrityValid,
    'Render job, stored artifact, current manifest and file checksum must agree.',
    input.actualChecksumSha256,
    artifact.checksumSha256,
  ));

  const failed = checks.some((check) => check.status === 'failed');
  const timestamp = input.now ?? new Date().toISOString();
  return {
    id: input.id ?? randomUUID(),
    projectId: project.id,
    renderJobId: renderJob.id,
    manifestVersion: manifest.version,
    status: failed ? 'failed' : 'needs_human_review',
    checks,
    generatedAt: timestamp,
    completedAt: timestamp,
    renderChecksumSha256: artifact.checksumSha256,
  };
}

export class VideoQAService {
  constructor(
    private readonly repository: VideoProjectRepository,
    private readonly storage: VideoAssetStorage,
    private readonly ffmpeg: FFmpegService,
    private readonly options: { id?: () => string; now?: () => string } = {},
  ) {}

  async run(
    projectId: string,
    renderJobId: string,
    expectedRevision: number,
  ): Promise<VideoProjectRecord> {
    const project = this.repository.require(projectId);
    if (project.pipelineState !== 'automated_qa') {
      throw new VideoQAError('INVALID_STATE', 'Project must be in automated_qa');
    }
    const job = project.renderJobs.find((item) => item.id === renderJobId);
    if (!job) throw new VideoQAError('RENDER_NOT_FOUND', 'Render job was not found');
    if (job.status !== 'completed' || !job.outputArtifactId || !job.checksumSha256) {
      throw new VideoQAError('RENDER_NOT_COMPLETE', 'Render job is not complete');
    }
    const artifact = project.artifacts.find((item) => item.id === job.outputArtifactId);
    if (!artifact) throw new VideoQAError('ARTIFACT_NOT_FOUND', 'Render artifact was not found');
    const filePath = this.storage.resolveStorageKey(projectId, artifact.storageKey);
    const [inspection, quality, actualChecksumSha256] = await Promise.all([
      this.ffmpeg.validateMedia(filePath, 'video'),
      this.ffmpeg.analyzeQuality(filePath),
      checksumFile(filePath),
    ]);
    const report = evaluateAutomatedQA({
      project,
      renderJob: job,
      artifact,
      actualChecksumSha256,
      inspection,
      quality,
      id: this.options.id?.(),
      now: this.options.now?.(),
    });
    let updated = this.repository.addQAReport(projectId, report, expectedRevision);
    updated = this.repository.transition(
      projectId,
      report.status === 'failed' ? 'qa_failed' : 'human_review',
      {
        actor: { type: 'process', id: 'automated-qa', role: 'orchestrator' },
        reason: report.status === 'failed'
          ? 'Automated QA found blocking failures'
          : 'Automated QA complete; explicit human review required',
        relatedArtifactId: artifact.id,
        logs: [`qa_report_id=${report.id}`, `failed_checks=${report.checks.filter((check) => check.status === 'failed').length}`],
      },
      updated.revision,
    );
    return updated;
  }
}
