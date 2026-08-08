import type { GraphRunSnapshot, JsonObject, ReviewAction } from '../graph-kernel';

export const PROFILE_ANAMNESIS_GRAPH_ID = 'profile_anamnesis';
export const PROFILE_ANAMNESIS_GRAPH_VERSION = 'v1.0.0';
export const PROFILE_ANAMNESIS_SCHEMA_VERSION = 1;
export const PROFILE_ANAMNESIS_MAX_TURNS = 6;

export interface ActorScope {
  tenantId: string;
  userId: string;
  roles: string[];
}

export interface ProfileScope extends ActorScope {
  profileId: string;
}

export type ProfileLifecycleStatus =
  | 'anamnesis_required'
  | 'anamnesis_in_progress'
  | 'identity_review'
  | 'eligible'
  | 'archived';

export interface ProfileRecord {
  id: string;
  tenantId: string;
  ownerUserId: string;
  name: string;
  status: ProfileLifecycleStatus;
  currentProfileVersionId: string;
  activeIdentityVersionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileVersionRecord {
  id: string;
  tenantId: string;
  profileId: string;
  ownerUserId: string;
  version: number;
  name: string;
  status: ProfileLifecycleStatus;
  identityVersionId?: string;
  reason: 'created' | 'lifecycle_transition' | 'identity_activated';
  graphRunId?: string;
  createdAt: string;
}

export interface ProfileSelectionRecord {
  tenantId: string;
  userId: string;
  profileId: string;
  selectedAt: string;
}

export type InterviewSessionStatus =
  | 'active'
  | 'draft_ready'
  | 'awaiting_identity_review'
  | 'revision_requested'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'failed';

export interface InterviewSessionRecord {
  id: string;
  tenantId: string;
  userId: string;
  profileId: string;
  graphRunId: string;
  graphId: typeof PROFILE_ANAMNESIS_GRAPH_ID;
  graphVersion: typeof PROFILE_ANAMNESIS_GRAPH_VERSION;
  status: InterviewSessionStatus;
  locale: string;
  turnCount: number;
  maxTurns: number;
  pendingQuestionId?: string;
  currentDraftId?: string;
  pendingReviewTaskId?: string;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
}

export type IdentityDimension =
  | 'profileName'
  | 'purpose'
  | 'underlyingImpulse'
  | 'audienceTransformation'
  | 'audienceSegments'
  | 'positioning'
  | 'mission'
  | 'vision'
  | 'values'
  | 'voice'
  | 'toneBoundaries'
  | 'narrativeTerritories'
  | 'prohibitedThemes'
  | 'editorialPrinciples'
  | 'sourcePolicy'
  | 'safetyConstraints'
  | 'visualIdentityBrief'
  | 'colorGuidance'
  | 'typographyGuidance';

export const IDENTITY_DIMENSIONS: readonly IdentityDimension[] = [
  'profileName',
  'purpose',
  'underlyingImpulse',
  'audienceTransformation',
  'audienceSegments',
  'positioning',
  'mission',
  'vision',
  'values',
  'voice',
  'toneBoundaries',
  'narrativeTerritories',
  'prohibitedThemes',
  'editorialPrinciples',
  'sourcePolicy',
  'safetyConstraints',
  'visualIdentityBrief',
  'colorGuidance',
  'typographyGuidance',
];

export interface AdaptiveQuestionRecord {
  id: string;
  tenantId: string;
  profileId: string;
  sessionId: string;
  graphRunId: string;
  ordinal: number;
  text: string;
  rationale: string;
  targetDimensions: IdentityDimension[];
  isClarification: boolean;
  basedOnEvidenceIds: string[];
  createdAt: string;
}

export interface InterviewTurnRecord {
  id: string;
  clientAnswerId: string;
  tenantId: string;
  userId: string;
  profileId: string;
  sessionId: string;
  graphRunId: string;
  questionId: string;
  ordinal: number;
  answer: string;
  answerHash: string;
  createdAt: string;
}

export type EvidenceKind = 'user_statement' | 'system_interpretation' | 'reviewer_decision';
export type EvidenceRelationship = 'supports' | 'contradicts' | 'context';

export interface EvidenceRecord {
  id: string;
  tenantId: string;
  profileId: string;
  sessionId: string;
  graphRunId: string;
  interviewTurnId: string;
  questionId: string;
  kind: EvidenceKind;
  relationship: EvidenceRelationship;
  dimensions: IdentityDimension[];
  excerpt: string;
  createdByNodeId: string;
  createdAt: string;
}

export type HypothesisStatus = 'active' | 'contested' | 'resolved' | 'rejected';

export interface HypothesisRecord {
  id: string;
  tenantId: string;
  profileId: string;
  sessionId: string;
  graphRunId: string;
  dimension: IdentityDimension;
  statement: string;
  confidence: number;
  supportingEvidenceIds: string[];
  contradictingEvidenceIds: string[];
  unresolvedAssumptions: string[];
  status: HypothesisStatus;
  revision: number;
  updatedAt: string;
}

export interface GapRecord {
  id: string;
  tenantId: string;
  profileId: string;
  sessionId: string;
  graphRunId: string;
  dimension: IdentityDimension;
  description: string;
  severity: 'blocking' | 'non_blocking';
  clarificationStatus: 'unrequested' | 'requested' | 'resolved' | 'deferred';
  suggestedQuestion: string;
  detectedByNodeId: 'detect_gaps';
  updatedAt: string;
}

export interface ContradictionRecord {
  id: string;
  tenantId: string;
  profileId: string;
  sessionId: string;
  graphRunId: string;
  dimension: IdentityDimension;
  description: string;
  severity: 'blocking' | 'non_blocking';
  evidenceIds: string[];
  clarificationStatus: 'unrequested' | 'requested' | 'resolved' | 'deferred';
  detectedByNodeId: 'detect_contradictions';
  updatedAt: string;
}

export type IdentityFieldStatus = 'supported' | 'inference' | 'unresolved';

export interface IdentityField<T> {
  value: T | null;
  status: IdentityFieldStatus;
  confidence: number;
  evidenceIds: string[];
  unresolvedReason?: string;
}

export interface IdentityPackage {
  profileName: IdentityField<string>;
  purpose: IdentityField<string>;
  underlyingImpulse: IdentityField<string>;
  audienceTransformation: IdentityField<string>;
  audienceSegments: IdentityField<string[]>;
  positioning: IdentityField<string>;
  mission: IdentityField<string>;
  vision: IdentityField<string>;
  values: IdentityField<string[]>;
  voice: IdentityField<string>;
  toneBoundaries: IdentityField<string[]>;
  narrativeTerritories: IdentityField<string[]>;
  prohibitedThemes: IdentityField<string[]>;
  editorialPrinciples: IdentityField<string[]>;
  sourcePolicy: IdentityField<string[]>;
  safetyConstraints: IdentityField<string[]>;
  visualIdentityBrief: IdentityField<string>;
  colorGuidance: IdentityField<string[]>;
  typographyGuidance: IdentityField<string[]>;
  unresolvedAssumptions: string[];
  evidenceReferences: string[];
}

export type IdentityDraftStatus = 'draft' | 'submitted' | 'revision_requested' | 'approved' | 'rejected';

export interface IdentityDraftRecord {
  id: string;
  tenantId: string;
  ownerUserId: string;
  profileId: string;
  sessionId: string;
  graphRunId: string;
  graphVersion: typeof PROFILE_ANAMNESIS_GRAPH_VERSION;
  revision: number;
  parentDraftId?: string;
  status: IdentityDraftStatus;
  identity: IdentityPackage;
  createdAt: string;
  submittedAt?: string;
  reviewTaskId?: string;
}

export interface ApprovalProvenance {
  reviewTaskId: string;
  reviewerId: string;
  reviewerRole: string;
  approvedAt: string;
  reviewerNotes?: string;
}

export interface IdentityVersionRecord {
  id: string;
  tenantId: string;
  profileId: string;
  version: number;
  lifecycle: 'active' | 'superseded';
  sourceDraftId: string;
  sourceSessionId: string;
  sourceGraphRunId: string;
  sourceGraphVersion: typeof PROFILE_ANAMNESIS_GRAPH_VERSION;
  supersedesIdentityVersionId?: string;
  supersededAt?: string;
  identity: IdentityPackage;
  approval: ApprovalProvenance;
  identityHash: string;
  createdAt: string;
}

export interface ProfileAnamnesisDocument {
  schemaVersion: number;
  profiles: ProfileRecord[];
  profileVersions: ProfileVersionRecord[];
  selections: ProfileSelectionRecord[];
  sessions: InterviewSessionRecord[];
  questions: AdaptiveQuestionRecord[];
  turns: InterviewTurnRecord[];
  evidence: EvidenceRecord[];
  hypotheses: HypothesisRecord[];
  gaps: GapRecord[];
  contradictions: ContradictionRecord[];
  drafts: IdentityDraftRecord[];
  identityVersions: IdentityVersionRecord[];
}

export interface QuestionGenerationInput {
  profile: ProfileRecord;
  session: InterviewSessionRecord;
  hypotheses: HypothesisRecord[];
  gaps: GapRecord[];
  contradictions: ContradictionRecord[];
  evidence: EvidenceRecord[];
}

export interface AnswerInterpretationInput {
  session: InterviewSessionRecord;
  question: AdaptiveQuestionRecord;
  turn: InterviewTurnRecord;
}

export interface InterpretedSignal {
  dimension: IdentityDimension;
  statement: string;
  confidence: number;
  relationship: EvidenceRelationship;
  excerpt: string;
}

export interface AnswerInterpretationOutput {
  signals: InterpretedSignal[];
  injectionLikeContentDetected: boolean;
  tokenUsage: number;
}

export type Awaitable<T> = T | Promise<T>;

export interface AnamnesisModelExecutionMetadata {
  provider: string;
  model: string;
  capability: string;
  protocol: string;
  tokenUsage: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostMicros?: string;
  reportedCostMicros?: string;
  reconciledCostMicros?: string;
  pricingState: 'configured' | 'unknown' | 'stale';
  budgetWarning: boolean;
  attempts: number;
  repairAttempts: number;
  latencyMs: number;
  providerLatencyMs: number;
  validationLatencyMs: number;
  providerInputTokens?: number;
  providerOutputTokens?: number;
  providerTotalTokens?: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
  schemaValidFirstResponse: boolean;
  schemaFailures: number;
  unsupportedAssertionRejections: number;
  evidenceReferenceValidationFailures: number;
  requestedReasoningLevel: 'economy' | 'balanced' | 'deep' | 'maximum';
  effectiveReasoningLevel: 'economy' | 'balanced' | 'deep' | 'maximum';
  reasoningPolicy: JsonObject;
  contextSelection: {
    policyId: string;
    includedRecordCounts: Record<string, number>;
    excludesOtherProfiles: true;
    excludesSecrets: true;
  };
  outputSchemaValid: boolean;
  fallbackUsed: boolean;
}

export interface AnamnesisCapabilitySet {
  generateQuestion(input: QuestionGenerationInput): Awaitable<AdaptiveQuestionRecord>;
  interpretAnswer(input: AnswerInterpretationInput): Awaitable<AnswerInterpretationOutput>;
  updateHypotheses(input: {
    session: InterviewSessionRecord;
    previous: HypothesisRecord[];
    evidence: EvidenceRecord[];
  }): Awaitable<HypothesisRecord[]>;
  detectGaps(input: {
    session: InterviewSessionRecord;
    hypotheses: HypothesisRecord[];
  }): Awaitable<GapRecord[]>;
  detectContradictions(input: {
    session: InterviewSessionRecord;
    hypotheses: HypothesisRecord[];
    evidence: EvidenceRecord[];
  }): Awaitable<ContradictionRecord[]>;
  synthesizeIdentity(input: {
    profile: ProfileRecord;
    session: InterviewSessionRecord;
    hypotheses: HypothesisRecord[];
    evidence: EvidenceRecord[];
    gaps: GapRecord[];
    contradictions: ContradictionRecord[];
  }): Awaitable<IdentityPackage>;
  reviseIdentity(input: {
    draft: IdentityDraftRecord;
    reviewerNotes: string;
    evidence: EvidenceRecord[];
  }): Awaitable<IdentityPackage>;
  executionMetadata?(value: object): AnamnesisModelExecutionMetadata | undefined;
}

export interface InterviewInputEnvelope {
  kind: 'text';
  text: string;
  clientAnswerId: string;
  questionId: string;
}

export interface InterviewInputAdapter {
  toTextEnvelope(input: unknown): InterviewInputEnvelope;
}

export interface CurrentInterviewProjection {
  profile: ProfileRecord;
  session?: InterviewSessionRecord;
  pendingQuestion?: AdaptiveQuestionRecord;
  turns: InterviewTurnRecord[];
  evidence: EvidenceRecord[];
  hypotheses: HypothesisRecord[];
  gaps: GapRecord[];
  contradictions: ContradictionRecord[];
  draft?: IdentityDraftRecord;
  pendingReview?: {
    id: string;
    gateId: string;
    status: string;
    availableActions: ReviewAction[];
    requiredRole?: string;
  };
  approvedIdentity?: IdentityVersionRecord;
  graph?: Pick<GraphRunSnapshot, 'graphRunId' | 'status' | 'budget' | 'completedNodeIds'>;
  progress: {
    answeredTurns: number;
    maxTurns: number;
    coveredDimensions: number;
    totalDimensions: number;
    description: string;
  };
}

export interface ProfileSummaryProjection {
  id: string;
  name: string;
  lifecycleStatus: ProfileLifecycleStatus;
  selected: boolean;
  eligible: boolean;
  activeIdentityVersionId?: string;
  activeSessionStatus?: InterviewSessionStatus;
}

export interface ProfileAnamnesisIdFactory {
  next(prefix: string): string;
}
