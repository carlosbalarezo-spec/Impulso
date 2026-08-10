import type { ReviewAction } from '../graph-kernel';
import type { ActorScope, ProfileScope } from '../profile-anamnesis';
import type { ScriptSegment, ScriptVersionRecord } from '../editorial-workflow/types';

export const PRODUCTION_GRAPH_ID = 'production_package_qa';
export const PRODUCTION_GRAPH_VERSION = 'v1.0.0';
export const PRODUCTION_SCHEMA_VERSION = 1;
export const PRODUCTION_POLICY_VERSION = 'phase5-production-qa-v1';

export type ProductionActor = ActorScope;
export type ProductionScope = ProfileScope;

export type ProductionRunStatus =
  | 'awaiting_plan_review'
  | 'awaiting_media'
  | 'awaiting_final_review'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'failed';

export interface ProductionRunRecord {
  id: string;
  tenantId: string;
  userId: string;
  profileId: string;
  scriptVersionId: string;
  scriptImmutableHash: string;
  status: ProductionRunStatus;
  packageId?: string;
  latestMediaOutputId?: string;
  latestQaReportId?: string;
  approvedMediaVersionId?: string;
  pendingReviewTaskId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoryboardScene {
  id: string;
  order: number;
  scriptSegmentId: string;
  narration: string;
  visualDirection: string;
  overlayText: string;
  spokenCitationIds: string[];
  onScreenCitationIds: string[];
  assetIds: string[];
}

export interface AssetManifestItem {
  id: string;
  sceneId: string;
  kind: 'generated_visual' | 'graphic_overlay';
  description: string;
  provenance: {
    source: 'script_version';
    scriptVersionId: string;
    scriptSegmentId: string;
    generatedBy: 'deterministic_production_adapter';
  };
  rightsStatus: 'approved_for_use';
  checksum: string;
  disclosureRequired: boolean;
}

export interface ProductionPackageRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  scriptVersionId: string;
  scriptImmutableHash: string;
  version: number;
  title: string;
  storyboard: StoryboardScene[];
  assets: AssetManifestItem[];
  brandTokens: string[];
  requiredDisclosure: string;
  status: 'pending_review' | 'approved' | 'rejected' | 'cancelled';
  reviewTaskId?: string;
  approval?: ProductionApprovalProvenance;
  immutableHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaOutputInput {
  fileName: string;
  mimeType: 'video/mp4';
  codec: 'h264';
  width: number;
  height: number;
  durationMs: number;
  sizeBytes: number;
  sha256: string;
  transcript: string;
  renderedCitationIds: string[];
  assetChecksums: string[];
  brandTokens: string[];
  disclosureText: string;
  synthetic: boolean;
}

export interface MediaOutputRecord extends MediaOutputInput {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  productionPackageId: string;
  submittedBy: string;
  submittedAt: string;
}

export interface ProductionQaCheck {
  id:
    | 'container'
    | 'codec'
    | 'portrait'
    | 'resolution'
    | 'duration'
    | 'size'
    | 'checksum'
    | 'transcript'
    | 'spoken_citations'
    | 'onscreen_citations'
    | 'asset_checksums'
    | 'asset_rights'
    | 'branding'
    | 'disclosure';
  passed: boolean;
  detail: string;
}

export interface ProductionQaReportRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  productionPackageId: string;
  mediaOutputId: string;
  policyVersion: typeof PRODUCTION_POLICY_VERSION;
  checks: ProductionQaCheck[];
  passed: boolean;
  createdAt: string;
}

export interface ProductionApprovalProvenance {
  reviewTaskId: string;
  reviewerId: string;
  reviewerRole: 'production_reviewer';
  action: Extract<ReviewAction, 'approve'>;
  notes?: string;
  approvedAt: string;
}

export interface ApprovedMediaVersionRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  productionPackageId: string;
  scriptVersionId: string;
  mediaOutputId: string;
  qaReportId: string;
  version: number;
  approval: ProductionApprovalProvenance;
  immutableHash: string;
  createdAt: string;
}

export interface ProductionCommandReceipt {
  tenantId: string;
  userId: string;
  profileId: string;
  commandId: string;
  graphRunId: string;
  recordedAt: string;
}

export interface ProductionDocument {
  schemaVersion: typeof PRODUCTION_SCHEMA_VERSION;
  runs: ProductionRunRecord[];
  packages: ProductionPackageRecord[];
  mediaOutputs: MediaOutputRecord[];
  qaReports: ProductionQaReportRecord[];
  approvedMediaVersions: ApprovedMediaVersionRecord[];
  commandReceipts: ProductionCommandReceipt[];
}

export interface StartProductionRunCommand {
  commandId: string;
  profileId: string;
  scriptVersionId: string;
}

export interface ResolveProductionReviewCommand {
  commandId: string;
  profileId: string;
  graphRunId: string;
  reviewTaskId: string;
  action: Extract<ReviewAction, 'approve' | 'reject' | 'cancel'>;
  notes?: string;
}

export interface SubmitMediaCommand {
  commandId: string;
  profileId: string;
  graphRunId: string;
  reviewTaskId: string;
  action: Extract<ReviewAction, 'edit_and_approve' | 'reject' | 'cancel'>;
  media?: MediaOutputInput;
  notes?: string;
}

export interface ProductionWorkspaceProjection {
  profileId: string;
  approvedScripts: Array<Pick<ScriptVersionRecord, 'id' | 'version' | 'title' | 'immutableHash' | 'createdAt'>>;
  runs: ProductionRunRecord[];
  packages: ProductionPackageRecord[];
  mediaOutputs: MediaOutputRecord[];
  qaReports: ProductionQaReportRecord[];
  approvedMediaVersions: ApprovedMediaVersionRecord[];
  pendingReviews: Array<{
    id: string;
    graphRunId: string;
    gateId: string;
    requiredRole?: string;
    availableActions: ReviewAction[];
    createdAt: string;
  }>;
}

export interface ApprovedScriptPort {
  requireApprovedScript(actor: ProductionActor, profileId: string, scriptVersionId: string): Promise<ScriptVersionRecord>;
  listApprovedScripts(actor: ProductionActor, profileId: string): Promise<ScriptVersionRecord[]>;
}

export interface ProductionPackageDraft {
  title: string;
  storyboard: StoryboardScene[];
  assets: AssetManifestItem[];
  brandTokens: string[];
  requiredDisclosure: string;
}

export interface ProductionAdapter {
  readonly id: string;
  buildPackage(script: ScriptVersionRecord): ProductionPackageDraft;
}

export interface ProductionIdFactory {
  next(prefix: string): string;
}

export interface ProductionNodeMetadata {
  deterministic: true;
  policyVersion?: string;
}

export type { ScriptSegment, ScriptVersionRecord };
