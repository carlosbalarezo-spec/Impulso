import type { ReviewAction } from '../graph-kernel';
import type { ActorScope, ProfileScope } from '../profile-anamnesis';

export const EDITORIAL_GRAPH_ID = 'editorial_vertical_slice';
export const EDITORIAL_GRAPH_VERSION = 'v1.0.0';
export const EDITORIAL_SCHEMA_VERSION = 1;
export const EDITORIAL_POLICY_VERSION = 'phase4-editorial-policy-v1';

export type EditorialActor = ActorScope;
export type EditorialScope = ProfileScope;

export type EditorialRunStatus =
  | 'running'
  | 'awaiting_corroboration'
  | 'awaiting_editorial_review'
  | 'awaiting_script_review'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'failed';

export type SourceVerificationStatus = 'manual_unverified' | 'human_verified';
export type SourceRole = 'primary' | 'corroborating';

export interface SourceItemRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  role: SourceRole;
  title: string;
  sourceName: string;
  sourceUrl: string;
  publishedAt?: string;
  importedAt: string;
  importedBy: string;
  verificationStatus: SourceVerificationStatus;
  verifiedAt?: string;
  verifiedBy?: string;
  verificationReviewTaskId?: string;
  dataClassification: 'untrusted_manual_metadata';
  mock: boolean;
}

export interface EvidenceRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  sourceItemId: string;
  kind: 'paraphrase' | 'short_excerpt';
  text: string;
  capturedAt: string;
  capturedBy: string;
}

export type ClaimStatus = 'unsupported' | 'single_source' | 'corroborated' | 'contested';

export interface ClaimRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  text: string;
  status: ClaimStatus;
  evidenceIds: string[];
  sourceItemIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CitationRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  claimId: string;
  sourceItemId: string;
  spoken: string;
  onScreen: string;
  sourceUrl: string;
  createdAt: string;
}

export interface CandidateScoreBreakdown {
  relevance: number;
  sourceQuality: number;
  profileAlignment: number;
  pedagogicalValue: number;
  timeliness: number;
  safety: number;
}

export interface EditorialCandidateRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  title: string;
  sourceItemIds: string[];
  claimIds: string[];
  score: number;
  scoreBreakdown: CandidateScoreBreakdown;
  recommendation: 'advance' | 'review' | 'discard';
  status: 'evaluated' | 'needs_corroboration' | 'ready_for_note' | 'in_review' | 'approved' | 'rejected' | 'cancelled';
  policyDecisionId: string;
  evaluatedAt: string;
}

export interface EditorialPolicyDecisionRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  candidateId: string;
  policyVersion: typeof EDITORIAL_POLICY_VERSION;
  allowed: boolean;
  code: 'ADVANCE' | 'REVIEW_REQUIRED' | 'DISCARD';
  reasons: string[];
  createdAt: string;
}

export interface EditorialNoteContent {
  headline: string;
  summary: string;
  whyItMatters: string;
  angle: string;
  stance: string;
  counterArgument: string;
  safetyNotes: string[];
}

export interface EditorialNoteRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  candidateId: string;
  revision: number;
  parentNoteId?: string;
  content: EditorialNoteContent;
  claimIds: string[];
  citationIds: string[];
  status: 'draft' | 'pending_review' | 'revision_requested' | 'approved' | 'rejected' | 'cancelled';
  reviewTaskId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScriptSegment {
  id: string;
  order: number;
  kind: 'hook' | 'context' | 'analysis' | 'counterpoint' | 'close';
  narration: string;
  claimIds: string[];
  spokenCitationIds: string[];
  onScreenCitationIds: string[];
}

export interface ScriptDraftRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  editorialNoteId: string;
  revision: number;
  parentScriptId?: string;
  title: string;
  segments: ScriptSegment[];
  status: 'draft' | 'pending_review' | 'revision_requested' | 'approved' | 'rejected' | 'cancelled';
  reviewTaskId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalProvenance {
  reviewTaskId: string;
  reviewerId: string;
  reviewerRole: 'editorial_reviewer' | 'script_reviewer';
  action: Extract<ReviewAction, 'approve' | 'edit_and_approve'>;
  notes?: string;
  approvedAt: string;
}

export interface ScriptVersionRecord {
  id: string;
  tenantId: string;
  profileId: string;
  graphRunId: string;
  scriptDraftId: string;
  editorialNoteId: string;
  version: number;
  title: string;
  segments: ScriptSegment[];
  citations: CitationRecord[];
  approval: ApprovalProvenance;
  immutableHash: string;
  createdAt: string;
}

export interface EditorialRunRecord {
  id: string;
  tenantId: string;
  userId: string;
  profileId: string;
  identityVersionId: string;
  identityVersion: number;
  status: EditorialRunStatus;
  sourceItemIds: string[];
  candidateId?: string;
  editorialNoteId?: string;
  scriptDraftId?: string;
  scriptVersionId?: string;
  pendingReviewTaskId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EditorialCommandReceipt {
  tenantId: string;
  userId: string;
  profileId: string;
  commandId: string;
  graphRunId: string;
  recordedAt: string;
}

export interface EditorialDocument {
  schemaVersion: typeof EDITORIAL_SCHEMA_VERSION;
  runs: EditorialRunRecord[];
  sources: SourceItemRecord[];
  evidence: EvidenceRecord[];
  claims: ClaimRecord[];
  citations: CitationRecord[];
  candidates: EditorialCandidateRecord[];
  policyDecisions: EditorialPolicyDecisionRecord[];
  notes: EditorialNoteRecord[];
  scriptDrafts: ScriptDraftRecord[];
  scriptVersions: ScriptVersionRecord[];
  commandReceipts: EditorialCommandReceipt[];
}

export interface ManualSourceInput {
  title: string;
  sourceName: string;
  sourceUrl: string;
  publishedAt?: string;
  verificationStatus: SourceVerificationStatus;
  evidenceKind: EvidenceRecord['kind'];
  evidenceText: string;
  mock?: boolean;
}

export interface ClaimInput {
  text: string;
  evidenceIndexes: number[];
}

export interface StartEditorialRunCommand {
  commandId: string;
  profileId: string;
  sources: ManualSourceInput[];
  claims: ClaimInput[];
  note: EditorialNoteContent;
}

export interface ResolveEditorialReviewCommand {
  commandId: string;
  profileId: string;
  graphRunId: string;
  reviewTaskId: string;
  action: Extract<ReviewAction, 'approve' | 'reject' | 'request_revision' | 'cancel'>;
  notes?: string;
}

export interface ResolveCorroborationCommand {
  commandId: string;
  profileId: string;
  graphRunId: string;
  reviewTaskId: string;
  action: Extract<ReviewAction, 'edit_and_approve' | 'reject' | 'cancel'>;
  verifiedSourceIds?: string[];
  sources?: ManualSourceInput[];
  claimEvidence?: Array<{ claimId: string; evidenceIndexes: number[] }>;
  notes?: string;
}

export interface EditorialWorkspaceProjection {
  profileId: string;
  eligible: boolean;
  activeIdentityVersion?: number;
  runs: EditorialRunRecord[];
  sources: SourceItemRecord[];
  evidence: EvidenceRecord[];
  candidates: EditorialCandidateRecord[];
  claims: ClaimRecord[];
  citations: CitationRecord[];
  policyDecisions: EditorialPolicyDecisionRecord[];
  notes: EditorialNoteRecord[];
  scriptDrafts: ScriptDraftRecord[];
  scriptVersions: ScriptVersionRecord[];
  pendingReviews: Array<{
    id: string;
    graphRunId: string;
    gateId: string;
    requiredRole?: string;
    availableActions: ReviewAction[];
    createdAt: string;
  }>;
}

export interface EditorialIdFactory {
  next(prefix: string): string;
}

export interface EligibleIdentity {
  id: string;
  version: number;
}

export interface IdentityEligibilityPort {
  requireEligible(actor: EditorialActor, profileId: string): Promise<EligibleIdentity>;
}

export interface EditorialNodeMetadata {
  deterministic: true;
  policyVersion?: string;
}
