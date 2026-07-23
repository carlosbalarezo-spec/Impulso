export const VIDEO_STORE_SCHEMA_VERSION = 3 as const;

export type VideoPlatform =
  | 'tiktok'
  | 'instagram_reel'
  | 'youtube_short'
  | 'story'
  | 'generic';

export type VideoAspectRatio = '9:16' | '16:9' | '1:1' | '4:5';

export type VideoEditorialStatus =
  | 'draft'
  | 'script_review'
  | 'approved_for_production'
  | 'in_production'
  | 'qa_review'
  | 'human_review'
  | 'approved'
  | 'rejected';

export type PipelineState =
  | 'editorial_ready'
  | 'manifest_draft'
  | 'manifest_review'
  | 'approved_for_production'
  | 'asset_planning'
  | 'awaiting_external_assets'
  | 'assets_ready'
  | 'composing'
  | 'rendering'
  | 'automated_qa'
  | 'human_review'
  | 'approved'
  | 'exported'
  | 'configuration_required'
  | 'provider_unavailable'
  | 'manual_asset_required'
  | 'asset_generation_failed'
  | 'composition_failed'
  | 'render_failed'
  | 'qa_failed'
  | 'rejected'
  | 'cancelled';

export type AssetTaskType =
  | 'seedance_prompt'
  | 'external_video_generation'
  | 'real_footage_edit'
  | 'remotion_composition'
  | 'hyperframes_composition'
  | 'voiceover'
  | 'music'
  | 'sound_effect'
  | 'subtitle'
  | 'citation_overlay'
  | 'ffmpeg_transform';

export type AssetTaskStatus =
  | 'pending'
  | 'ready'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'manual_action_required';

export type VideoArtifactStatus =
  | 'pending'
  | 'available'
  | 'quarantined'
  | 'rejected'
  | 'superseded';

export interface VideoFormat {
  platform: VideoPlatform;
  aspectRatio: VideoAspectRatio;
  width: number;
  height: number;
  targetDurationSeconds: number;
  fps: number;
}

export interface VideoSourceCitation {
  id: string;
  sourceName: string;
  sourceUrl?: string;
  sourceType?: string;
  verificationStatus: 'mock' | 'unverified' | 'source_verified' | 'needs_review';
  narrativeCitation: string;
  overlayCitation: string;
  capturedAt: string;
}

export interface MediaMetadata {
  container?: string;
  mimeType?: string;
  sizeBytes?: number;
  durationSeconds?: number;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  hasVideo?: boolean;
  hasAudio?: boolean;
  loudnessLufs?: number;
}

export type MediaOperationType =
  | 'trim'
  | 'scale'
  | 'pad'
  | 'crop'
  | 'frame_rate_normalization'
  | 'audio_normalization'
  | 'audio_mix'
  | 'concatenate'
  | 'subtitle_burn'
  | 'thumbnail'
  | 'waveform'
  | 'mux'
  | 'render';

export interface MediaOperationRecord {
  id: string;
  projectId: string;
  manifestVersion: number;
  sceneId?: string;
  operation: MediaOperationType;
  tool: string;
  inputArtifactIds: string[];
  inputChecksums: string[];
  outputArtifactId?: string;
  outputChecksumSha256: string;
  parameters: Record<string, string | number | boolean>;
  status: 'completed' | 'failed' | 'cancelled';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  error?: StructuredPipelineError;
}

export interface EditDecisionRecord {
  id: string;
  projectId: string;
  manifestVersion: number;
  sceneId: string;
  sourceArtifactId: string;
  decisionType: 'automatic' | 'manual';
  inPointSeconds: number;
  outPointSeconds: number;
  targetDurationSeconds: number;
  reframeMode: 'crop' | 'fit';
  rationale: string;
  signals: Record<string, string | number | boolean>;
  createdBy: string;
  createdAt: string;
}

export interface AudioRightsMetadata {
  source: string;
  licenseType: string;
  attributionRequired: boolean;
  attributionText?: string;
  commercialUseAllowed: boolean;
  evidenceReference?: string;
}

export interface AssetReference {
  artifactId: string;
  kind: 'video' | 'audio' | 'image' | 'subtitle' | 'document' | 'composition' | 'other';
  checksumSha256: string;
  metadata: MediaMetadata;
}

export interface StructuredPipelineError {
  code: string;
  message: string;
  stage: string;
  recoverable: boolean;
  details?: Record<string, unknown>;
  occurredAt: string;
}

export interface AssetTask {
  id: string;
  sceneId: string;
  type: AssetTaskType;
  provider?: string;
  status: AssetTaskStatus;
  input: Record<string, unknown>;
  output?: AssetReference;
  error?: StructuredPipelineError;
  dependencyTaskIds: string[];
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TransitionDefinition {
  type: 'cut' | 'fade' | 'slide' | 'zoom' | 'none';
  durationSeconds: number;
  direction?: 'up' | 'down' | 'left' | 'right';
}

export interface VideoScene {
  id: string;
  order: number;
  startTimeSeconds?: number;
  durationSeconds: number;
  purpose:
    | 'hook'
    | 'context'
    | 'evidence'
    | 'analysis'
    | 'transition'
    | 'conclusion'
    | 'call_to_action';
  narrationText: string;
  onScreenText: string[];
  visualType:
    | 'ai_generated_video'
    | 'real_footage'
    | 'image'
    | 'motion_graphics'
    | 'data_visualization'
    | 'talking_head'
    | 'mixed';
  sourceIds: string[];
  assetTasks: AssetTask[];
  transition?: TransitionDefinition;
  safetyFlags: string[];
}

export interface NarrationTrack {
  language: string;
  script: string;
  voiceLabel?: string;
  asset?: AssetReference;
}

export interface AudioAsset {
  title: string;
  license: string;
  attribution?: string;
  asset?: AssetReference;
}

export interface VisualDirection {
  brand: 'impulso';
  palette: string[];
  typography: string[];
  tone: string;
  syntheticMediaDisclosure: boolean;
  visibleDisclosureText?: string;
}

export interface VideoProjectManifest {
  id: string;
  editorialPackageId: string;
  version: number;
  title: string;
  slug: string;
  language: string;
  format: VideoFormat;
  editorialStatus: VideoEditorialStatus;
  scenes: VideoScene[];
  sources: VideoSourceCitation[];
  narration: NarrationTrack;
  music?: AudioAsset;
  globalVisualDirection: VisualDirection;
  createdAt: string;
  updatedAt: string;
}

export interface VideoArtifact {
  id: string;
  projectId: string;
  sceneId?: string;
  manifestVersion: number;
  createdAt: string;
  producingTool: string;
  checksumSha256: string;
  storageKey: string;
  originalFilename?: string;
  mediaMetadata: MediaMetadata;
  provenance: {
    kind: 'generated' | 'uploaded' | 'derived' | 'editorial';
    sourceArtifactIds: string[];
    provider?: string;
    synthetic: boolean;
    license?: string;
    notes?: string;
  };
  status: VideoArtifactStatus;
}

export interface RenderConfiguration {
  width: number;
  height: number;
  fps: number;
  codec: 'h264' | 'h265' | 'vp8' | 'vp9' | 'prores';
  crf?: number;
  audioCodec?: 'aac' | 'opus' | 'pcm_s16le';
}

export interface RenderEvidence {
  narrationScriptSha256: string;
  sceneManifestSha256: string;
  subtitleCues: Array<{
    sceneId: string;
    startSeconds: number;
    endSeconds: number;
    textSha256: string;
  }>;
  citationOverlays: Array<{
    sceneId: string;
    sourceId: string;
    startSeconds: number;
    endSeconds: number;
    textSha256: string;
  }>;
  syntheticDisclosureRendered: boolean;
}

export interface RenderJob {
  id: string;
  projectId: string;
  manifestVersion: number;
  inputAssetHashes: Record<string, string>;
  renderEngine: 'remotion' | 'hyperframes' | 'ffmpeg';
  mode: 'preview' | 'final';
  configuration: RenderConfiguration;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  startedAt?: string;
  completedAt?: string;
  logs: string[];
  outputArtifactId?: string;
  checksumSha256?: string;
  failure?: StructuredPipelineError;
  retryCount: number;
  evidence?: RenderEvidence;
  createdAt: string;
  updatedAt: string;
}

export type QACheckStatus = 'passed' | 'failed' | 'warning' | 'not_run';

export type QACheckName =
  | 'expected_duration'
  | 'resolution'
  | 'aspect_ratio'
  | 'frame_rate'
  | 'audio_presence'
  | 'audio_loudness'
  | 'clipping'
  | 'black_frames'
  | 'frozen_frames'
  | 'missing_assets'
  | 'subtitle_coverage'
  | 'citation_visibility'
  | 'narration_script_correspondence'
  | 'scene_manifest_correspondence'
  | 'prohibited_language'
  | 'unresolved_safety_flags'
  | 'minors_review'
  | 'synthetic_media_disclosure'
  | 'asset_rights'
  | 'final_export_integrity';

export interface QACheckResult {
  name: QACheckName;
  status: QACheckStatus;
  message: string;
  measuredValue?: string | number | boolean;
  expectedValue?: string | number | boolean;
}

export interface VideoQAReport {
  id: string;
  projectId: string;
  renderJobId: string;
  manifestVersion: number;
  status: 'running' | 'passed' | 'failed' | 'needs_human_review';
  checks: QACheckResult[];
  generatedAt: string;
  completedAt?: string;
  renderChecksumSha256?: string;
  approvedBy?: string;
  approvalNotes?: string;
}

export interface HumanReviewRecord {
  id: string;
  projectId: string;
  renderJobId: string;
  qaReportId: string;
  manifestVersion: number;
  renderChecksumSha256: string;
  decision: 'approved' | 'rejected';
  reviewer: string;
  reviewerRole: 'approver' | 'admin';
  notes: string;
  reviewedAt: string;
}

export interface VideoExportRecord {
  id: string;
  projectId: string;
  renderJobId: string;
  artifactId: string;
  manifestVersion: number;
  renderChecksumSha256: string;
  humanReviewId: string;
  filename: string;
  exportedBy: string;
  exportedAt: string;
}

export interface StateTransition {
  id: string;
  projectId: string;
  previousState: PipelineState | null;
  newState: PipelineState;
  actor: {
    type: 'user' | 'process';
    id: string;
    role?: 'viewer' | 'editor' | 'approver' | 'admin' | 'orchestrator';
  };
  timestamp: string;
  reason: string;
  relatedArtifactId?: string;
  logs: string[];
}

export interface ProductionCostRecord {
  id: string;
  projectId: string;
  taskId?: string;
  provider: string;
  serviceType:
    | 'video_generation'
    | 'image_generation'
    | 'voiceover'
    | 'rendering'
    | 'storage'
    | 'other';
  quantity: number;
  unit: string;
  unitCost?: number;
  estimatedCost?: number;
  actualCost?: number;
  currency: string;
  pricingSource?: string;
  pricingDate?: string;
  amountStatus: 'unknown' | 'estimated' | 'actual';
  recordedAt: string;
}

export interface VideoProjectRecord {
  id: string;
  revision: number;
  manifest: VideoProjectManifest;
  pipelineState: PipelineState;
  artifacts: VideoArtifact[];
  renderJobs: RenderJob[];
  qaReports: VideoQAReport[];
  costs: ProductionCostRecord[];
  operations: MediaOperationRecord[];
  editDecisions: EditDecisionRecord[];
  humanReviews: HumanReviewRecord[];
  exports: VideoExportRecord[];
  transitions: StateTransition[];
  budget?: {
    currency: string;
    maximumAmount: number;
  };
  lastError?: StructuredPipelineError;
  createdAt: string;
  updatedAt: string;
}

export interface VideoStoreDocument {
  schemaVersion: typeof VIDEO_STORE_SCHEMA_VERSION;
  projects: VideoProjectRecord[];
  migratedAt?: string;
}

export interface TransitionContext {
  actor: StateTransition['actor'];
  reason: string;
  relatedArtifactId?: string;
  logs?: string[];
}
