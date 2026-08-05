import { GraphKernelError, cloneJson } from '../graph-kernel';
import {
  PROFILE_ANAMNESIS_GRAPH_ID,
  PROFILE_ANAMNESIS_GRAPH_VERSION,
  PROFILE_ANAMNESIS_SCHEMA_VERSION,
  type ActorScope,
  type AdaptiveQuestionRecord,
  type ApprovalProvenance,
  type ContradictionRecord,
  type EvidenceRecord,
  type GapRecord,
  type HypothesisRecord,
  type IdentityDraftRecord,
  type IdentityDraftStatus,
  type IdentityPackage,
  type IdentityVersionRecord,
  type InterviewSessionRecord,
  type InterviewSessionStatus,
  type InterviewTurnRecord,
  type ProfileAnamnesisDocument,
  type ProfileLifecycleStatus,
  type ProfileRecord,
  type ProfileScope,
  type ProfileSelectionRecord,
  type ProfileVersionRecord,
} from './types';
import {
  assertConfidence,
  assertIdentifier,
  assertIdentityPackage,
  stableIdentityHash,
} from './validation';

export interface CreateProfileInput {
  scope: ActorScope;
  profileId: string;
  profileVersionId: string;
  name: string;
  now: string;
}

export interface CreateSessionInput {
  scope: ProfileScope;
  sessionId: string;
  graphRunId: string;
  locale: string;
  maxTurns: number;
  now: string;
}

export interface ActivateIdentityInput {
  scope: ProfileScope;
  identityVersionId: string;
  profileVersionId: string;
  draftId: string;
  sessionId: string;
  graphRunId: string;
  identity: IdentityPackage;
  approval: ApprovalProvenance;
  now: string;
}

export interface ProfileAnamnesisRepository {
  createProfile(input: CreateProfileInput): Promise<ProfileRecord>;
  listProfiles(scope: ActorScope): Promise<ProfileRecord[]>;
  getProfile(scope: ProfileScope): Promise<ProfileRecord | undefined>;
  listProfileVersions(scope: ProfileScope): Promise<ProfileVersionRecord[]>;
  selectProfile(scope: ProfileScope, selectedAt: string): Promise<ProfileSelectionRecord>;
  getSelection(scope: ActorScope): Promise<ProfileSelectionRecord | undefined>;
  transitionProfile(input: {
    scope: ProfileScope;
    expected: ProfileLifecycleStatus[];
    status: Exclude<ProfileLifecycleStatus, 'eligible'>;
    profileVersionId: string;
    graphRunId?: string;
    now: string;
  }): Promise<ProfileRecord>;

  createSession(input: CreateSessionInput): Promise<InterviewSessionRecord>;
  getSession(scope: ProfileScope, sessionId: string): Promise<InterviewSessionRecord | undefined>;
  getSessionByRun(scope: ProfileScope, graphRunId: string): Promise<InterviewSessionRecord | undefined>;
  findActiveSession(scope: ProfileScope): Promise<InterviewSessionRecord | undefined>;
  updateSession(input: {
    scope: ProfileScope;
    sessionId: string;
    status?: InterviewSessionStatus;
    pendingQuestionId?: string | null;
    currentDraftId?: string;
    pendingReviewTaskId?: string | null;
    now: string;
  }): Promise<InterviewSessionRecord>;

  saveQuestion(scope: ProfileScope, question: AdaptiveQuestionRecord): Promise<AdaptiveQuestionRecord>;
  getQuestion(scope: ProfileScope, sessionId: string, questionId: string): Promise<AdaptiveQuestionRecord | undefined>;
  getPendingQuestion(scope: ProfileScope, sessionId: string): Promise<AdaptiveQuestionRecord | undefined>;
  listQuestions(scope: ProfileScope, sessionId: string): Promise<AdaptiveQuestionRecord[]>;
  appendTurn(scope: ProfileScope, turn: InterviewTurnRecord): Promise<InterviewTurnRecord>;
  listTurns(scope: ProfileScope, sessionId: string): Promise<InterviewTurnRecord[]>;

  replaceEvidence(scope: ProfileScope, sessionId: string, evidence: EvidenceRecord[]): Promise<EvidenceRecord[]>;
  listEvidence(scope: ProfileScope, sessionId: string): Promise<EvidenceRecord[]>;
  replaceHypotheses(scope: ProfileScope, sessionId: string, hypotheses: HypothesisRecord[]): Promise<HypothesisRecord[]>;
  listHypotheses(scope: ProfileScope, sessionId: string): Promise<HypothesisRecord[]>;
  replaceGaps(scope: ProfileScope, sessionId: string, gaps: GapRecord[]): Promise<GapRecord[]>;
  listGaps(scope: ProfileScope, sessionId: string): Promise<GapRecord[]>;
  replaceContradictions(
    scope: ProfileScope,
    sessionId: string,
    contradictions: ContradictionRecord[],
  ): Promise<ContradictionRecord[]>;
  listContradictions(scope: ProfileScope, sessionId: string): Promise<ContradictionRecord[]>;

  createDraft(scope: ProfileScope, draft: IdentityDraftRecord): Promise<IdentityDraftRecord>;
  getDraft(scope: ProfileScope, draftId: string): Promise<IdentityDraftRecord | undefined>;
  getLatestDraft(scope: ProfileScope, sessionId: string): Promise<IdentityDraftRecord | undefined>;
  listDrafts(scope: ProfileScope, sessionId: string): Promise<IdentityDraftRecord[]>;
  updateDraftReview(input: {
    scope: ProfileScope;
    draftId: string;
    status: IdentityDraftStatus;
    reviewTaskId?: string;
    now: string;
  }): Promise<IdentityDraftRecord>;
  activateIdentityVersion(input: ActivateIdentityInput): Promise<IdentityVersionRecord>;
  getActiveIdentity(scope: ProfileScope): Promise<IdentityVersionRecord | undefined>;
  listIdentityVersions(scope: ProfileScope): Promise<IdentityVersionRecord[]>;
}

export interface ProfileAnamnesisDocumentStore {
  initialize(): Promise<void>;
  read(): Promise<ProfileAnamnesisDocument>;
  transaction<T>(mutate: (document: ProfileAnamnesisDocument) => T | Promise<T>): Promise<T>;
}

export function createEmptyProfileAnamnesisDocument(): ProfileAnamnesisDocument {
  return {
    schemaVersion: PROFILE_ANAMNESIS_SCHEMA_VERSION,
    profiles: [],
    profileVersions: [],
    selections: [],
    sessions: [],
    questions: [],
    turns: [],
    evidence: [],
    hypotheses: [],
    gaps: [],
    contradictions: [],
    drafts: [],
    identityVersions: [],
  };
}

export class InMemoryProfileAnamnesisDocumentStore implements ProfileAnamnesisDocumentStore {
  private document = createEmptyProfileAnamnesisDocument();

  async initialize(): Promise<void> {}

  async read(): Promise<ProfileAnamnesisDocument> {
    return cloneJson(this.document);
  }

  async transaction<T>(mutate: (document: ProfileAnamnesisDocument) => T | Promise<T>): Promise<T> {
    const working = cloneJson(this.document);
    const result = await mutate(working);
    this.document = working;
    return cloneJson(result);
  }
}

export class DocumentProfileAnamnesisRepository implements ProfileAnamnesisRepository {
  constructor(private readonly store: ProfileAnamnesisDocumentStore) {}

  async initialize(): Promise<void> {
    await this.store.initialize();
  }

  async createProfile(input: CreateProfileInput): Promise<ProfileRecord> {
    validateScope(input.scope);
    assertIdentifier(input.profileId, 'profileId');
    assertIdentifier(input.profileVersionId, 'profileVersionId');
    const name = input.name.trim();
    if (name.length < 2 || name.length > 120) {
      throw new GraphKernelError('INVALID_PROFILE_NAME', 'Profile name must contain 2 to 120 characters');
    }
    return this.store.transaction((document) => {
      if (document.profiles.some((profile) => profile.id === input.profileId)) {
        throw new GraphKernelError('PROFILE_ALREADY_EXISTS', `Profile ${input.profileId} already exists`);
      }
      const profile: ProfileRecord = {
        id: input.profileId,
        tenantId: input.scope.tenantId,
        ownerUserId: input.scope.userId,
        name,
        status: 'anamnesis_required',
        currentProfileVersionId: input.profileVersionId,
        createdAt: input.now,
        updatedAt: input.now,
      };
      const version: ProfileVersionRecord = {
        id: input.profileVersionId,
        tenantId: profile.tenantId,
        profileId: profile.id,
        ownerUserId: profile.ownerUserId,
        version: 1,
        name: profile.name,
        status: profile.status,
        reason: 'created',
        createdAt: input.now,
      };
      document.profiles.push(profile);
      document.profileVersions.push(version);
      return profile;
    });
  }

  async listProfiles(scope: ActorScope): Promise<ProfileRecord[]> {
    validateScope(scope);
    return (await this.store.read()).profiles
      .filter((profile) => profile.tenantId === scope.tenantId && profile.ownerUserId === scope.userId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
      .map((profile) => cloneJson(profile));
  }

  async getProfile(scope: ProfileScope): Promise<ProfileRecord | undefined> {
    validateProfileScope(scope);
    const profile = (await this.store.read()).profiles.find((candidate) => candidate.id === scope.profileId);
    if (!profile) return undefined;
    assertProfileAccess(scope, profile);
    return cloneJson(profile);
  }

  async listProfileVersions(scope: ProfileScope): Promise<ProfileVersionRecord[]> {
    await this.requireProfile(scope);
    return (await this.store.read()).profileVersions
      .filter((version) => version.tenantId === scope.tenantId && version.profileId === scope.profileId)
      .sort((left, right) => left.version - right.version)
      .map((version) => cloneJson(version));
  }

  async selectProfile(scope: ProfileScope, selectedAt: string): Promise<ProfileSelectionRecord> {
    const profile = await this.requireProfile(scope);
    assertOwner(scope, profile);
    return this.store.transaction((document) => {
      const record: ProfileSelectionRecord = {
        tenantId: scope.tenantId,
        userId: scope.userId,
        profileId: scope.profileId,
        selectedAt,
      };
      const index = document.selections.findIndex((selection) => (
        selection.tenantId === scope.tenantId && selection.userId === scope.userId
      ));
      if (index >= 0) document.selections[index] = record;
      else document.selections.push(record);
      return record;
    });
  }

  async getSelection(scope: ActorScope): Promise<ProfileSelectionRecord | undefined> {
    validateScope(scope);
    const record = (await this.store.read()).selections.find((selection) => (
      selection.tenantId === scope.tenantId && selection.userId === scope.userId
    ));
    return record ? cloneJson(record) : undefined;
  }

  async transitionProfile(input: {
    scope: ProfileScope;
    expected: ProfileLifecycleStatus[];
    status: Exclude<ProfileLifecycleStatus, 'eligible'>;
    profileVersionId: string;
    graphRunId?: string;
    now: string;
  }): Promise<ProfileRecord> {
    const profile = await this.requireProfile(input.scope);
    assertOwner(input.scope, profile);
    assertIdentifier(input.profileVersionId, 'profileVersionId');
    return this.store.transaction((document) => {
      const mutable = requireProfileFromDocument(document, input.scope.profileId);
      if (!input.expected.includes(mutable.status)) {
        throw new GraphKernelError(
          'INVALID_PROFILE_STATUS_TRANSITION',
          `Cannot transition profile from ${mutable.status} to ${input.status}`,
        );
      }
      if (mutable.activeIdentityVersionId && input.status !== 'archived') {
        throw new GraphKernelError(
          'APPROVED_PROFILE_STATUS_PROTECTED',
          'A profile with an active approved identity remains eligible during identity revision',
        );
      }
      mutable.status = input.status;
      mutable.updatedAt = input.now;
      const version = nextProfileVersion(document, mutable, input.profileVersionId, 'lifecycle_transition', input.now);
      if (input.graphRunId) version.graphRunId = input.graphRunId;
      mutable.currentProfileVersionId = version.id;
      document.profileVersions.push(version);
      return mutable;
    });
  }

  async createSession(input: CreateSessionInput): Promise<InterviewSessionRecord> {
    const profile = await this.requireProfile(input.scope);
    assertOwner(input.scope, profile);
    assertIdentifier(input.sessionId, 'sessionId');
    assertIdentifier(input.graphRunId, 'graphRunId');
    if (!Number.isInteger(input.maxTurns) || input.maxTurns < 1 || input.maxTurns > 50) {
      throw new GraphKernelError('INVALID_MAX_TURNS', 'maxTurns must be between 1 and 50');
    }
    return this.store.transaction((document) => {
      const duplicate = document.sessions.find((session) => session.graphRunId === input.graphRunId);
      if (duplicate) return cloneJson(duplicate);
      const active = document.sessions.find((session) => (
        session.tenantId === input.scope.tenantId &&
        session.profileId === input.scope.profileId &&
        isActiveSessionStatus(session.status)
      ));
      if (active) {
        throw new GraphKernelError('ACTIVE_SESSION_ALREADY_EXISTS', `Session ${active.id} is already active`);
      }
      const session: InterviewSessionRecord = {
        id: input.sessionId,
        tenantId: input.scope.tenantId,
        userId: input.scope.userId,
        profileId: input.scope.profileId,
        graphRunId: input.graphRunId,
        graphId: PROFILE_ANAMNESIS_GRAPH_ID,
        graphVersion: PROFILE_ANAMNESIS_GRAPH_VERSION,
        status: 'active',
        locale: input.locale,
        turnCount: 0,
        maxTurns: input.maxTurns,
        startedAt: input.now,
        updatedAt: input.now,
      };
      document.sessions.push(session);
      return session;
    });
  }

  async getSession(scope: ProfileScope, sessionId: string): Promise<InterviewSessionRecord | undefined> {
    await this.requireProfile(scope);
    const session = (await this.store.read()).sessions.find((candidate) => candidate.id === sessionId);
    if (!session) return undefined;
    assertRecordScope(scope, session, 'SESSION_SCOPE_MISMATCH');
    return cloneJson(session);
  }

  async getSessionByRun(scope: ProfileScope, graphRunId: string): Promise<InterviewSessionRecord | undefined> {
    await this.requireProfile(scope);
    const session = (await this.store.read()).sessions.find((candidate) => candidate.graphRunId === graphRunId);
    if (!session) return undefined;
    assertRecordScope(scope, session, 'SESSION_SCOPE_MISMATCH');
    return cloneJson(session);
  }

  async findActiveSession(scope: ProfileScope): Promise<InterviewSessionRecord | undefined> {
    await this.requireProfile(scope);
    const session = (await this.store.read()).sessions.find((candidate) => (
      candidate.tenantId === scope.tenantId &&
      candidate.profileId === scope.profileId &&
      isActiveSessionStatus(candidate.status)
    ));
    return session ? cloneJson(session) : undefined;
  }

  async updateSession(input: {
    scope: ProfileScope;
    sessionId: string;
    status?: InterviewSessionStatus;
    pendingQuestionId?: string | null;
    currentDraftId?: string;
    pendingReviewTaskId?: string | null;
    now: string;
  }): Promise<InterviewSessionRecord> {
    await this.requireProfile(input.scope);
    return this.store.transaction((document) => {
      const session = requireSession(document, input.sessionId);
      assertRecordScope(input.scope, session, 'SESSION_SCOPE_MISMATCH');
      if (input.status) {
        assertSessionTransition(session.status, input.status);
        session.status = input.status;
        if (['completed', 'rejected', 'cancelled', 'failed'].includes(input.status)) session.completedAt = input.now;
      }
      if (input.pendingQuestionId !== undefined) {
        if (input.pendingQuestionId === null) delete session.pendingQuestionId;
        else session.pendingQuestionId = input.pendingQuestionId;
      }
      if (input.currentDraftId !== undefined) session.currentDraftId = input.currentDraftId;
      if (input.pendingReviewTaskId !== undefined) {
        if (input.pendingReviewTaskId === null) delete session.pendingReviewTaskId;
        else session.pendingReviewTaskId = input.pendingReviewTaskId;
      }
      session.updatedAt = input.now;
      return session;
    });
  }

  async saveQuestion(scope: ProfileScope, question: AdaptiveQuestionRecord): Promise<AdaptiveQuestionRecord> {
    const session = await this.requireSession(scope, question.sessionId);
    assertRecordScope(scope, question, 'QUESTION_SCOPE_MISMATCH');
    if (question.graphRunId !== session.graphRunId) {
      throw new GraphKernelError('QUESTION_RUN_MISMATCH', 'Question belongs to another graph run');
    }
    return this.store.transaction((document) => {
      const existing = document.questions.find((candidate) => candidate.id === question.id);
      if (existing) return existing;
      const expectedOrdinal = document.questions.filter((candidate) => candidate.sessionId === session.id).length + 1;
      if (question.ordinal !== expectedOrdinal) {
        throw new GraphKernelError('QUESTION_ORDER_INVALID', `Expected question ordinal ${expectedOrdinal}`);
      }
      document.questions.push(cloneJson(question));
      const mutableSession = requireSession(document, session.id);
      mutableSession.pendingQuestionId = question.id;
      mutableSession.updatedAt = question.createdAt;
      return question;
    });
  }

  async getQuestion(
    scope: ProfileScope,
    sessionId: string,
    questionId: string,
  ): Promise<AdaptiveQuestionRecord | undefined> {
    await this.requireSession(scope, sessionId);
    const question = (await this.store.read()).questions.find((candidate) => candidate.id === questionId);
    if (!question) return undefined;
    assertRecordScope(scope, question, 'QUESTION_SCOPE_MISMATCH');
    if (question.sessionId !== sessionId) throw new GraphKernelError('QUESTION_SESSION_MISMATCH', 'Question belongs to another session');
    return cloneJson(question);
  }

  async getPendingQuestion(scope: ProfileScope, sessionId: string): Promise<AdaptiveQuestionRecord | undefined> {
    const session = await this.requireSession(scope, sessionId);
    if (!session.pendingQuestionId) return undefined;
    return this.getQuestion(scope, sessionId, session.pendingQuestionId);
  }

  async listQuestions(scope: ProfileScope, sessionId: string): Promise<AdaptiveQuestionRecord[]> {
    await this.requireSession(scope, sessionId);
    return (await this.store.read()).questions
      .filter((question) => question.sessionId === sessionId)
      .sort((left, right) => left.ordinal - right.ordinal)
      .map((question) => cloneJson(question));
  }

  async appendTurn(scope: ProfileScope, turn: InterviewTurnRecord): Promise<InterviewTurnRecord> {
    const session = await this.requireSession(scope, turn.sessionId);
    assertRecordScope(scope, turn, 'TURN_SCOPE_MISMATCH');
    if (turn.userId !== session.userId || turn.graphRunId !== session.graphRunId) {
      throw new GraphKernelError('TURN_SESSION_MISMATCH', 'Turn user or graph run does not match the session');
    }
    const question = await this.getQuestion(scope, session.id, turn.questionId);
    if (!question) throw new GraphKernelError('QUESTION_NOT_FOUND', `Question ${turn.questionId} was not found`);
    return this.store.transaction((document) => {
      const duplicate = document.turns.find((candidate) => (
        candidate.tenantId === scope.tenantId && candidate.clientAnswerId === turn.clientAnswerId
      ));
      if (duplicate) {
        if (
          duplicate.sessionId === turn.sessionId &&
          duplicate.questionId === turn.questionId &&
          duplicate.answerHash === turn.answerHash
        ) return duplicate;
        throw new GraphKernelError('IDEMPOTENCY_PAYLOAD_CONFLICT', `Conflicting answer for ${turn.clientAnswerId}`);
      }
      const mutableSession = requireSession(document, session.id);
      if (mutableSession.pendingQuestionId !== question.id) {
        throw new GraphKernelError('ANSWER_QUESTION_MISMATCH', 'Answer does not match the pending question');
      }
      const expectedOrdinal = document.turns.filter((candidate) => candidate.sessionId === session.id).length + 1;
      if (turn.ordinal !== expectedOrdinal) {
        throw new GraphKernelError('TURN_ORDER_INVALID', `Expected turn ordinal ${expectedOrdinal}`);
      }
      document.turns.push(cloneJson(turn));
      mutableSession.turnCount = expectedOrdinal;
      delete mutableSession.pendingQuestionId;
      mutableSession.updatedAt = turn.createdAt;
      return turn;
    });
  }

  async listTurns(scope: ProfileScope, sessionId: string): Promise<InterviewTurnRecord[]> {
    await this.requireSession(scope, sessionId);
    return (await this.store.read()).turns
      .filter((turn) => turn.sessionId === sessionId)
      .sort((left, right) => left.ordinal - right.ordinal)
      .map((turn) => cloneJson(turn));
  }

  async replaceEvidence(scope: ProfileScope, sessionId: string, evidence: EvidenceRecord[]): Promise<EvidenceRecord[]> {
    const session = await this.requireSession(scope, sessionId);
    const turns = await this.listTurns(scope, sessionId);
    const turnIds = new Set(turns.map((turn) => turn.id));
    for (const record of evidence) {
      assertRecordScope(scope, record, 'EVIDENCE_SCOPE_MISMATCH');
      if (record.sessionId !== sessionId || record.graphRunId !== session.graphRunId || !turnIds.has(record.interviewTurnId)) {
        throw new GraphKernelError('CROSS_SESSION_EVIDENCE', `Evidence ${record.id} is not linked to this session`);
      }
    }
    return this.replaceSessionCollection('evidence', sessionId, evidence);
  }

  async listEvidence(scope: ProfileScope, sessionId: string): Promise<EvidenceRecord[]> {
    await this.requireSession(scope, sessionId);
    return (await this.store.read()).evidence
      .filter((record) => record.sessionId === sessionId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
      .map((record) => cloneJson(record));
  }

  async replaceHypotheses(
    scope: ProfileScope,
    sessionId: string,
    hypotheses: HypothesisRecord[],
  ): Promise<HypothesisRecord[]> {
    const session = await this.requireSession(scope, sessionId);
    const evidenceIds = new Set((await this.listEvidence(scope, sessionId)).map((record) => record.id));
    for (const hypothesis of hypotheses) {
      assertRecordScope(scope, hypothesis, 'HYPOTHESIS_SCOPE_MISMATCH');
      assertConfidence(hypothesis.confidence, `hypothesis ${hypothesis.id}`);
      if (hypothesis.sessionId !== sessionId || hypothesis.graphRunId !== session.graphRunId) {
        throw new GraphKernelError('HYPOTHESIS_SESSION_MISMATCH', 'Hypothesis belongs to another session');
      }
      const links = [...hypothesis.supportingEvidenceIds, ...hypothesis.contradictingEvidenceIds];
      if (links.some((id) => !evidenceIds.has(id))) {
        throw new GraphKernelError('INVALID_EVIDENCE_REFERENCE', `Hypothesis ${hypothesis.id} references unknown evidence`);
      }
    }
    return this.replaceSessionCollection('hypotheses', sessionId, hypotheses);
  }

  async listHypotheses(scope: ProfileScope, sessionId: string): Promise<HypothesisRecord[]> {
    await this.requireSession(scope, sessionId);
    return (await this.store.read()).hypotheses
      .filter((record) => record.sessionId === sessionId)
      .sort((left, right) => left.dimension.localeCompare(right.dimension) || left.id.localeCompare(right.id))
      .map((record) => cloneJson(record));
  }

  async replaceGaps(scope: ProfileScope, sessionId: string, gaps: GapRecord[]): Promise<GapRecord[]> {
    await this.requireSession(scope, sessionId);
    for (const gap of gaps) {
      assertRecordScope(scope, gap, 'GAP_SCOPE_MISMATCH');
      if (gap.sessionId !== sessionId) throw new GraphKernelError('GAP_SESSION_MISMATCH', 'Gap belongs to another session');
    }
    return this.replaceSessionCollection('gaps', sessionId, gaps);
  }

  async listGaps(scope: ProfileScope, sessionId: string): Promise<GapRecord[]> {
    await this.requireSession(scope, sessionId);
    return (await this.store.read()).gaps
      .filter((record) => record.sessionId === sessionId)
      .sort((left, right) => left.dimension.localeCompare(right.dimension))
      .map((record) => cloneJson(record));
  }

  async replaceContradictions(
    scope: ProfileScope,
    sessionId: string,
    contradictions: ContradictionRecord[],
  ): Promise<ContradictionRecord[]> {
    await this.requireSession(scope, sessionId);
    const evidenceIds = new Set((await this.listEvidence(scope, sessionId)).map((record) => record.id));
    for (const contradiction of contradictions) {
      assertRecordScope(scope, contradiction, 'CONTRADICTION_SCOPE_MISMATCH');
      if (contradiction.sessionId !== sessionId) {
        throw new GraphKernelError('CONTRADICTION_SESSION_MISMATCH', 'Contradiction belongs to another session');
      }
      if (contradiction.evidenceIds.some((id) => !evidenceIds.has(id))) {
        throw new GraphKernelError('INVALID_EVIDENCE_REFERENCE', 'Contradiction references unknown evidence');
      }
    }
    return this.replaceSessionCollection('contradictions', sessionId, contradictions);
  }

  async listContradictions(scope: ProfileScope, sessionId: string): Promise<ContradictionRecord[]> {
    await this.requireSession(scope, sessionId);
    return (await this.store.read()).contradictions
      .filter((record) => record.sessionId === sessionId)
      .sort((left, right) => left.dimension.localeCompare(right.dimension) || left.id.localeCompare(right.id))
      .map((record) => cloneJson(record));
  }

  async createDraft(scope: ProfileScope, draft: IdentityDraftRecord): Promise<IdentityDraftRecord> {
    const session = await this.requireSession(scope, draft.sessionId);
    assertRecordScope(scope, draft, 'DRAFT_SCOPE_MISMATCH');
    if (draft.graphRunId !== session.graphRunId || draft.graphVersion !== session.graphVersion) {
      throw new GraphKernelError('DRAFT_RUN_MISMATCH', 'Draft graph provenance does not match the session');
    }
    const evidenceIds = new Set((await this.listEvidence(scope, session.id)).map((record) => record.id));
    assertIdentityPackage(draft.identity, evidenceIds);
    return this.store.transaction((document) => {
      const existing = document.drafts.find((candidate) => candidate.id === draft.id);
      if (existing) return existing;
      const previous = document.drafts
        .filter((candidate) => candidate.sessionId === session.id)
        .sort((left, right) => right.revision - left.revision)[0];
      const expectedRevision = (previous?.revision ?? 0) + 1;
      if (draft.revision !== expectedRevision) {
        throw new GraphKernelError('DRAFT_REVISION_INVALID', `Expected draft revision ${expectedRevision}`);
      }
      if ((previous?.id ?? undefined) !== draft.parentDraftId) {
        throw new GraphKernelError('DRAFT_LINEAGE_INVALID', 'Draft parent does not match the prior revision');
      }
      document.drafts.push(cloneJson(draft));
      const mutableSession = requireSession(document, session.id);
      mutableSession.currentDraftId = draft.id;
      mutableSession.status = 'draft_ready';
      mutableSession.updatedAt = draft.createdAt;
      return draft;
    });
  }

  async getDraft(scope: ProfileScope, draftId: string): Promise<IdentityDraftRecord | undefined> {
    await this.requireProfile(scope);
    const draft = (await this.store.read()).drafts.find((candidate) => candidate.id === draftId);
    if (!draft) return undefined;
    assertRecordScope(scope, draft, 'DRAFT_SCOPE_MISMATCH');
    return cloneJson(draft);
  }

  async getLatestDraft(scope: ProfileScope, sessionId: string): Promise<IdentityDraftRecord | undefined> {
    await this.requireSession(scope, sessionId);
    const draft = (await this.store.read()).drafts
      .filter((candidate) => candidate.sessionId === sessionId)
      .sort((left, right) => right.revision - left.revision)[0];
    return draft ? cloneJson(draft) : undefined;
  }

  async listDrafts(scope: ProfileScope, sessionId: string): Promise<IdentityDraftRecord[]> {
    await this.requireSession(scope, sessionId);
    return (await this.store.read()).drafts
      .filter((candidate) => candidate.sessionId === sessionId)
      .sort((left, right) => left.revision - right.revision)
      .map((candidate) => cloneJson(candidate));
  }

  async updateDraftReview(input: {
    scope: ProfileScope;
    draftId: string;
    status: IdentityDraftStatus;
    reviewTaskId?: string;
    now: string;
  }): Promise<IdentityDraftRecord> {
    const draft = await this.getDraft(input.scope, input.draftId);
    if (!draft) throw new GraphKernelError('IDENTITY_DRAFT_NOT_FOUND', `Draft ${input.draftId} was not found`);
    return this.store.transaction((document) => {
      const mutable = requireDraft(document, input.draftId);
      assertDraftStatusTransition(mutable.status, input.status);
      mutable.status = input.status;
      if (input.reviewTaskId) mutable.reviewTaskId = input.reviewTaskId;
      if (input.status === 'submitted') mutable.submittedAt = input.now;
      const session = requireSession(document, mutable.sessionId);
      if (input.status === 'submitted') session.status = 'awaiting_identity_review';
      if (input.status === 'revision_requested') session.status = 'revision_requested';
      if (input.status === 'rejected') session.status = 'rejected';
      session.pendingReviewTaskId = input.reviewTaskId;
      session.updatedAt = input.now;
      return mutable;
    });
  }

  async activateIdentityVersion(input: ActivateIdentityInput): Promise<IdentityVersionRecord> {
    const profile = await this.requireProfile(input.scope);
    const session = await this.requireSession(input.scope, input.sessionId);
    const draft = await this.getDraft(input.scope, input.draftId);
    if (!draft) throw new GraphKernelError('IDENTITY_DRAFT_NOT_FOUND', `Draft ${input.draftId} was not found`);
    if (session.graphRunId !== input.graphRunId || draft.graphRunId !== input.graphRunId) {
      throw new GraphKernelError('IDENTITY_PROVENANCE_MISMATCH', 'Identity graph/session provenance is inconsistent');
    }
    if (!input.approval.reviewTaskId || !input.approval.reviewerId || !input.approval.reviewerRole) {
      throw new GraphKernelError('APPROVAL_PROVENANCE_REQUIRED', 'Approval provenance is incomplete');
    }
    const evidenceIds = new Set((await this.listEvidence(input.scope, session.id)).map((record) => record.id));
    assertIdentityPackage(input.identity, evidenceIds);
    const identityHash = stableIdentityHash(input.identity);
    return this.store.transaction((document) => {
      const duplicate = document.identityVersions.find((version) => (
        version.tenantId === input.scope.tenantId &&
        version.profileId === input.scope.profileId &&
        version.approval.reviewTaskId === input.approval.reviewTaskId
      ));
      if (duplicate) {
        if (duplicate.identityHash !== identityHash || duplicate.sourceGraphRunId !== input.graphRunId) {
          throw new GraphKernelError('IDEMPOTENCY_PAYLOAD_CONFLICT', 'Approval already produced a different identity');
        }
        return duplicate;
      }
      const mutableProfile = requireProfileFromDocument(document, profile.id);
      const currentActive = document.identityVersions.find((version) => (
        version.profileId === profile.id && version.tenantId === profile.tenantId && version.lifecycle === 'active'
      ));
      if (currentActive) {
        currentActive.lifecycle = 'superseded';
        currentActive.supersededAt = input.now;
      }
      const version: IdentityVersionRecord = {
        id: input.identityVersionId,
        tenantId: profile.tenantId,
        profileId: profile.id,
        version: document.identityVersions.filter((candidate) => candidate.profileId === profile.id).length + 1,
        lifecycle: 'active',
        sourceDraftId: draft.id,
        sourceSessionId: session.id,
        sourceGraphRunId: input.graphRunId,
        sourceGraphVersion: PROFILE_ANAMNESIS_GRAPH_VERSION,
        supersedesIdentityVersionId: currentActive?.id,
        identity: cloneJson(input.identity),
        approval: cloneJson(input.approval),
        identityHash,
        createdAt: input.now,
      };
      document.identityVersions.push(version);
      mutableProfile.activeIdentityVersionId = version.id;
      mutableProfile.status = 'eligible';
      mutableProfile.updatedAt = input.now;
      const profileVersion = nextProfileVersion(
        document,
        mutableProfile,
        input.profileVersionId,
        'identity_activated',
        input.now,
      );
      profileVersion.identityVersionId = version.id;
      profileVersion.graphRunId = input.graphRunId;
      document.profileVersions.push(profileVersion);
      mutableProfile.currentProfileVersionId = profileVersion.id;
      const mutableSession = requireSession(document, session.id);
      mutableSession.status = 'completed';
      mutableSession.completedAt = input.now;
      mutableSession.updatedAt = input.now;
      delete mutableSession.pendingReviewTaskId;
      const mutableDraft = requireDraft(document, draft.id);
      mutableDraft.status = 'approved';
      return version;
    });
  }

  async getActiveIdentity(scope: ProfileScope): Promise<IdentityVersionRecord | undefined> {
    const profile = await this.requireProfile(scope);
    if (!profile.activeIdentityVersionId) return undefined;
    const version = (await this.store.read()).identityVersions.find((candidate) => (
      candidate.id === profile.activeIdentityVersionId && candidate.lifecycle === 'active'
    ));
    return version ? cloneJson(version) : undefined;
  }

  async listIdentityVersions(scope: ProfileScope): Promise<IdentityVersionRecord[]> {
    await this.requireProfile(scope);
    return (await this.store.read()).identityVersions
      .filter((version) => version.tenantId === scope.tenantId && version.profileId === scope.profileId)
      .sort((left, right) => left.version - right.version)
      .map((version) => cloneJson(version));
  }

  private async requireProfile(scope: ProfileScope): Promise<ProfileRecord> {
    const profile = await this.getProfile(scope);
    if (!profile) throw new GraphKernelError('PROFILE_NOT_FOUND', `Profile ${scope.profileId} was not found`);
    return profile;
  }

  private async requireSession(scope: ProfileScope, sessionId: string): Promise<InterviewSessionRecord> {
    const session = await this.getSession(scope, sessionId);
    if (!session) throw new GraphKernelError('INTERVIEW_SESSION_NOT_FOUND', `Session ${sessionId} was not found`);
    return session;
  }

  private async replaceSessionCollection<K extends 'evidence' | 'hypotheses' | 'gaps' | 'contradictions'>(
    key: K,
    sessionId: string,
    records: ProfileAnamnesisDocument[K],
  ): Promise<ProfileAnamnesisDocument[K]> {
    return this.store.transaction((document) => {
      const retained = document[key].filter((record) => record.sessionId !== sessionId);
      document[key] = [...retained, ...cloneJson(records)] as ProfileAnamnesisDocument[K];
      return records;
    });
  }
}

function validateScope(scope: ActorScope): void {
  assertIdentifier(scope.tenantId, 'tenantId');
  assertIdentifier(scope.userId, 'userId');
  if (!Array.isArray(scope.roles)) throw new GraphKernelError('INVALID_ACTOR_SCOPE', 'roles must be an array');
}

function validateProfileScope(scope: ProfileScope): void {
  validateScope(scope);
  assertIdentifier(scope.profileId, 'profileId');
}

function assertProfileAccess(scope: ProfileScope, profile: ProfileRecord): void {
  if (profile.tenantId !== scope.tenantId) {
    throw new GraphKernelError('TENANT_SCOPE_VIOLATION', 'Profile belongs to another tenant');
  }
  if (profile.ownerUserId !== scope.userId && !scope.roles.includes('identity_reviewer')) {
    throw new GraphKernelError('USER_SCOPE_VIOLATION', 'Profile belongs to another user');
  }
}

function assertOwner(scope: ProfileScope, profile: ProfileRecord): void {
  if (profile.ownerUserId !== scope.userId) {
    throw new GraphKernelError('PROFILE_OWNER_REQUIRED', 'Only the profile owner may perform this command');
  }
}

function assertRecordScope(
  scope: ProfileScope,
  record: { tenantId: string; profileId: string },
  code: string,
): void {
  if (record.tenantId !== scope.tenantId || record.profileId !== scope.profileId) {
    throw new GraphKernelError(code, 'Record belongs to another tenant or profile');
  }
}

function requireProfileFromDocument(document: ProfileAnamnesisDocument, profileId: string): ProfileRecord {
  const profile = document.profiles.find((candidate) => candidate.id === profileId);
  if (!profile) throw new GraphKernelError('PROFILE_NOT_FOUND', `Profile ${profileId} was not found`);
  return profile;
}

function requireSession(document: ProfileAnamnesisDocument, sessionId: string): InterviewSessionRecord {
  const session = document.sessions.find((candidate) => candidate.id === sessionId);
  if (!session) throw new GraphKernelError('INTERVIEW_SESSION_NOT_FOUND', `Session ${sessionId} was not found`);
  return session;
}

function requireDraft(document: ProfileAnamnesisDocument, draftId: string): IdentityDraftRecord {
  const draft = document.drafts.find((candidate) => candidate.id === draftId);
  if (!draft) throw new GraphKernelError('IDENTITY_DRAFT_NOT_FOUND', `Draft ${draftId} was not found`);
  return draft;
}

function nextProfileVersion(
  document: ProfileAnamnesisDocument,
  profile: ProfileRecord,
  id: string,
  reason: ProfileVersionRecord['reason'],
  now: string,
): ProfileVersionRecord {
  if (document.profileVersions.some((version) => version.id === id)) {
    throw new GraphKernelError('PROFILE_VERSION_ALREADY_EXISTS', `Profile version ${id} already exists`);
  }
  return {
    id,
    tenantId: profile.tenantId,
    profileId: profile.id,
    ownerUserId: profile.ownerUserId,
    version: document.profileVersions.filter((version) => version.profileId === profile.id).length + 1,
    name: profile.name,
    status: profile.status,
    reason,
    createdAt: now,
  };
}

function isActiveSessionStatus(status: InterviewSessionStatus): boolean {
  return ['active', 'draft_ready', 'awaiting_identity_review', 'revision_requested'].includes(status);
}

function assertSessionTransition(from: InterviewSessionStatus, to: InterviewSessionStatus): void {
  if (from === to) return;
  const allowed: Record<InterviewSessionStatus, InterviewSessionStatus[]> = {
    active: ['draft_ready', 'cancelled', 'failed'],
    draft_ready: ['awaiting_identity_review', 'cancelled', 'failed'],
    awaiting_identity_review: ['revision_requested', 'completed', 'rejected', 'cancelled', 'failed'],
    revision_requested: ['draft_ready', 'awaiting_identity_review', 'cancelled', 'failed'],
    completed: [],
    rejected: [],
    cancelled: [],
    failed: [],
  };
  if (!allowed[from].includes(to)) {
    throw new GraphKernelError('INVALID_SESSION_STATUS_TRANSITION', `Cannot transition session from ${from} to ${to}`);
  }
}

function assertDraftStatusTransition(from: IdentityDraftStatus, to: IdentityDraftStatus): void {
  if (from === to) return;
  const allowed: Record<IdentityDraftStatus, IdentityDraftStatus[]> = {
    draft: ['submitted'],
    submitted: ['revision_requested', 'approved', 'rejected'],
    revision_requested: ['rejected'],
    approved: [],
    rejected: [],
  };
  if (!allowed[from].includes(to)) {
    throw new GraphKernelError('INVALID_DRAFT_STATUS_TRANSITION', `Cannot transition draft from ${from} to ${to}`);
  }
}

