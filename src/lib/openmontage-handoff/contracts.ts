import { z } from 'zod';
import { GraphKernelError } from '../graph-kernel';

export const OPENMONTAGE_REPOSITORY = 'https://github.com/calesthio/OpenMontage';
export const OPENMONTAGE_INSPECTED_COMMIT = 'cd9f3c1f03368be87b140af494914b8ee4e3c7a4';
export const VIDEO_BRIEF_V1 = 'impulso.video-brief/v1' as const;
export const VIDEO_RESULT_MANIFEST_V1 = 'impulso.video-result-manifest/v1' as const;
export const OPENMONTAGE_ADAPTER_ID = 'openmontage-file-handoff/v1' as const;
export const OPENMONTAGE_MAX_COST_MICROS = 2_000_000;
export const OPENMONTAGE_ACTION_APPROVAL_MICROS = 500_000;

const Identifier = z.string().trim().min(1).max(200);
const BoundedText = z.string().trim().min(1).max(10_000);
const Sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const GitSha = z.string().regex(/^[a-f0-9]{40}$/);
const Timestamp = z.string().datetime({ offset: true });
const SafeRelativePath = z.string().trim().min(1).max(240).refine(
  (value) => !value.includes('\\') && !value.startsWith('/') && !value.split('/').some((segment) => !segment || segment === '.' || segment === '..'),
  'Artifact path must be a safe relative path',
);

const ScriptSegmentSchema = z.object({
  id: Identifier,
  order: z.number().int().positive(),
  kind: z.enum(['hook', 'context', 'analysis', 'counterpoint', 'close']),
  narration: BoundedText,
  claimIds: z.array(Identifier).max(100),
  spokenCitationIds: z.array(Identifier).max(100),
  onScreenCitationIds: z.array(Identifier).max(100),
}).strict();

export const VideoBriefV1Schema = z.object({
  contract: z.literal(VIDEO_BRIEF_V1),
  jobId: Identifier,
  contentId: Identifier,
  profileId: Identifier,
  productionPackageId: Identifier,
  scriptVersionId: Identifier,
  scriptHash: Sha256,
  language: z.literal('es-PE'),
  approvedScript: z.object({
    title: BoundedText,
    segments: z.array(ScriptSegmentSchema).min(1).max(100),
    approvedAt: Timestamp,
    approvalReviewTaskId: Identifier,
  }).strict(),
  format: z.object({
    targetDurationSeconds: z.number().int().min(5).max(180),
    durationToleranceSeconds: z.number().int().positive().max(30),
    platforms: z.array(z.enum(['youtube_shorts', 'instagram_reels', 'tiktok'])).min(1).max(3),
    width: z.literal(1080),
    height: z.literal(1920),
    aspectRatio: z.literal('9:16'),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]),
  }).strict(),
  brand: z.object({
    profile: z.literal('impulso'),
    requiredTokens: z.array(Identifier).min(1).max(50),
    subtitleStyle: z.object({
      placement: z.literal('portrait_safe_area'),
      maxLines: z.literal(2),
      highContrast: z.literal(true),
      wordAccurate: z.literal(true),
    }).strict(),
    requiredDisclosure: BoundedText,
  }).strict(),
  voice: z.object({
    language: z.literal('es-PE'),
    profile: z.literal('neutral_peruvian_editorial'),
    interpretation: BoundedText,
    pronunciations: z.array(z.object({ term: Identifier, pronunciation: Identifier }).strict()).max(100),
  }).strict(),
  editorialTone: BoundedText,
  scenes: z.array(z.object({
    id: Identifier,
    order: z.number().int().positive(),
    scriptSegmentId: Identifier,
    lockedNarration: BoundedText,
    visualDirection: BoundedText,
    overlayText: BoundedText,
    restrictions: z.array(BoundedText).min(1).max(20),
  }).strict()).min(1).max(100),
  verifiedClaims: z.array(z.object({
    claimId: Identifier,
    approvedNarrationContexts: z.array(BoundedText).min(1).max(20),
    citationIds: z.array(Identifier).max(100),
  }).strict()).max(500),
  verifiedSources: z.array(z.object({
    citationId: Identifier,
    claimId: Identifier,
    sourceItemId: Identifier,
    sourceUrl: z.string().trim().url().max(2_000),
    spoken: BoundedText,
    onScreen: BoundedText,
  }).strict()).max(500),
  assetPolicy: z.object({
    allowed: z.array(z.enum(['owned', 'generated', 'authorized_stock', 'compatible_license'])).length(4),
    prohibited: z.array(BoundedText).min(1).max(20),
    requireLicenseEvidence: z.literal(true),
    referenceVideoUse: z.literal('structure_rhythm_style_only'),
  }).strict(),
  approvalsRequired: z.array(z.enum(['scene_plan', 'asset_selection', 'impulso_final_review'])).length(3),
  budget: z.object({
    currency: z.literal('USD'),
    maximumMicros: z.literal(OPENMONTAGE_MAX_COST_MICROS),
    perActionApprovalMicros: z.literal(OPENMONTAGE_ACTION_APPROVAL_MICROS),
    paidCallsAuthorized: z.literal(false),
  }).strict(),
  provenancePolicy: z.object({
    recordEveryAsset: z.literal(true),
    recordProvidersAndModels: z.literal(true),
    recordTransforms: z.literal(true),
    secretsForbidden: z.literal(true),
  }).strict(),
  editorialProhibitions: z.array(BoundedText).min(1).max(30),
  openMontage: z.object({
    repository: z.literal(OPENMONTAGE_REPOSITORY),
    commitSha: z.literal(OPENMONTAGE_INSPECTED_COMMIT),
    pipeline: z.literal('hybrid'),
    executionMode: z.literal('external_file_handoff'),
  }).strict(),
  createdAt: Timestamp,
}).strict().superRefine((value, context) => {
  if (value.format.durationToleranceSeconds >= value.format.targetDurationSeconds) {
    context.addIssue({ code: 'custom', path: ['format', 'durationToleranceSeconds'], message: 'Tolerance must be below target duration' });
  }
  const segmentIds = new Set(value.approvedScript.segments.map((segment) => segment.id));
  if (value.scenes.some((scene) => !segmentIds.has(scene.scriptSegmentId))) {
    context.addIssue({ code: 'custom', path: ['scenes'], message: 'Every scene must bind an approved script segment' });
  }
  for (const [index, source] of value.verifiedSources.entries()) {
    const url = new URL(source.sourceUrl);
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) context.addIssue({ code: 'custom', path: ['verifiedSources', index, 'sourceUrl'], message: 'Source URL must be HTTP(S) without embedded credentials' });
  }
});

const ArtifactRole = z.enum(['final_video', 'captions', 'thumbnail', 'asset_manifest', 'qa_report']);

export const VideoResultManifestV1Schema = z.object({
  contract: z.literal(VIDEO_RESULT_MANIFEST_V1),
  jobId: Identifier,
  contentId: Identifier,
  profileId: Identifier,
  productionPackageId: Identifier,
  scriptVersionId: Identifier,
  scriptHash: Sha256,
  openMontage: z.object({
    repository: z.literal(OPENMONTAGE_REPOSITORY),
    commitSha: GitSha,
    pipeline: z.literal('hybrid'),
    renderer: z.enum(['remotion', 'hyperframes', 'ffmpeg']),
  }).strict(),
  providers: z.array(z.object({
    capability: Identifier,
    provider: Identifier,
    model: z.string().trim().min(1).max(200).optional(),
  }).strict()).max(50),
  artifacts: z.array(z.object({
    role: ArtifactRole,
    path: SafeRelativePath,
    mimeType: z.enum(['video/mp4', 'application/x-subrip', 'image/png', 'image/jpeg', 'application/json']),
    sha256: Sha256,
    sizeBytes: z.number().int().positive().max(250_000_000),
  }).strict()).length(5),
  assetProvenance: z.array(z.object({
    assetId: Identifier,
    kind: Identifier,
    source: BoundedText,
    license: BoundedText,
    commercialUseAllowed: z.boolean(),
    synthetic: z.boolean(),
    transformations: z.array(BoundedText).max(50),
    sha256: Sha256,
  }).strict()).min(1).max(500),
  costs: z.object({
    currency: z.literal('USD'),
    maximumMicros: z.literal(OPENMONTAGE_MAX_COST_MICROS),
    perActionApprovalMicros: z.literal(OPENMONTAGE_ACTION_APPROVAL_MICROS),
    estimatedMicros: z.number().int().nonnegative().max(OPENMONTAGE_MAX_COST_MICROS),
    actualMicros: z.number().int().nonnegative().max(OPENMONTAGE_MAX_COST_MICROS),
    approvedPaidActions: z.array(z.object({ action: Identifier, costMicros: z.number().int().positive(), approvedBy: Identifier, approvedAt: Timestamp }).strict()).max(100),
  }).strict(),
  qa: z.object({
    passed: z.boolean(),
    checks: z.array(z.object({ id: Identifier, status: z.enum(['passed', 'failed', 'warning']), detail: BoundedText }).strict()).min(1).max(100),
  }).strict(),
  media: z.object({
    durationMs: z.number().int().positive().max(180_000),
    width: z.literal(1080),
    height: z.literal(1920),
    codec: z.literal('h264'),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]),
    audio: z.object({ present: z.literal(true), codec: Identifier, channels: z.number().int().positive().max(16) }).strict(),
  }).strict(),
  renderedContent: z.object({
    transcript: BoundedText,
    renderedCitationIds: z.array(Identifier).max(500),
    assetChecksums: z.array(Sha256).max(500),
    brandTokens: z.array(Identifier).max(100),
    disclosureText: BoundedText,
    synthetic: z.boolean(),
  }).strict(),
  warnings: z.array(BoundedText).max(100),
  degradations: z.array(BoundedText).max(100),
  failures: z.array(z.object({ stage: Identifier, code: Identifier, message: BoundedText, recoverable: z.boolean() }).strict()).max(100),
  approvals: z.array(z.object({ gate: z.enum(['scene_plan', 'asset_selection', 'render']), decision: z.enum(['approved', 'rejected']), actorId: Identifier, decidedAt: Timestamp, notes: z.string().trim().max(2_000).optional() }).strict()).min(1).max(100),
  publication: z.object({ attempted: z.literal(false), destinations: z.tuple([]) }).strict(),
  completedAt: Timestamp,
}).strict().superRefine((value, context) => {
  const roles = value.artifacts.map((artifact) => artifact.role);
  if (new Set(roles).size !== roles.length) context.addIssue({ code: 'custom', path: ['artifacts'], message: 'Artifact roles must be unique' });
  const paths = value.artifacts.map((artifact) => artifact.path);
  if (new Set(paths).size !== paths.length) context.addIssue({ code: 'custom', path: ['artifacts'], message: 'Artifact paths must be unique' });
  const expectedMimes: Record<z.infer<typeof ArtifactRole>, string[]> = {
    final_video: ['video/mp4'], captions: ['application/x-subrip'], thumbnail: ['image/png', 'image/jpeg'],
    asset_manifest: ['application/json'], qa_report: ['application/json'],
  };
  for (const artifact of value.artifacts) {
    if (!expectedMimes[artifact.role].includes(artifact.mimeType)) context.addIssue({ code: 'custom', path: ['artifacts'], message: `MIME does not match role ${artifact.role}` });
  }
  if (value.costs.approvedPaidActions.some((action) => action.costMicros > OPENMONTAGE_ACTION_APPROVAL_MICROS && !action.approvedBy)) {
    context.addIssue({ code: 'custom', path: ['costs'], message: 'Paid actions above threshold require approval' });
  }
});

export type VideoBriefV1 = z.infer<typeof VideoBriefV1Schema>;
export type VideoResultManifestV1 = z.infer<typeof VideoResultManifestV1Schema>;
export type VideoResultArtifact = VideoResultManifestV1['artifacts'][number];

export function parseVideoBriefV1(input: unknown): VideoBriefV1 {
  return parseContract(VideoBriefV1Schema, input, 'INVALID_VIDEO_BRIEF', 'VideoBrief v1');
}

export function parseVideoResultManifestV1(input: unknown): VideoResultManifestV1 {
  return parseContract(VideoResultManifestV1Schema, input, 'INVALID_VIDEO_RESULT_MANIFEST', 'VideoResultManifest v1');
}

export function canonicalContractJson(input: VideoBriefV1 | VideoResultManifestV1): string {
  return `${JSON.stringify(input, null, 2)}\n`;
}

function parseContract<T>(schema: z.ZodType<T>, input: unknown, code: string, label: string): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const location = issue?.path.length ? ` at ${issue.path.join('.')}` : '';
    throw new GraphKernelError(code, `${label} is invalid${location}: ${issue?.message ?? 'schema mismatch'}`);
  }
  const serialized = JSON.stringify(parsed.data);
  if (/(?:Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,})/i.test(serialized)) {
    throw new GraphKernelError('OPENMONTAGE_SECRET_MATERIAL_FORBIDDEN', `${label} contains secret-like material`);
  }
  return parsed.data;
}
