import {
  GraphKernelError,
  NodeRegistry,
  isJsonObject,
  payloadOf,
  type JsonObject,
  type NodeExecutionContext,
  type NodeExecutionResult,
  type StatePatch,
} from '../graph-kernel';
import type { ProfileAnamnesisRepository } from './repository';
import {
  PROFILE_ANAMNESIS_GRAPH_VERSION,
  type ActorScope,
  type AdaptiveQuestionRecord,
  type AnamnesisCapabilitySet,
  type EvidenceRecord,
  type IdentityDraftRecord,
  type InterviewSessionRecord,
  type InterviewTurnRecord,
  type ProfileAnamnesisIdFactory,
  type ProfileScope,
} from './types';
import {
  assertIdentityPackage,
  hashSensitiveValue,
  parseInterviewEnvelope,
} from './validation';

export interface ProfileAnamnesisHandlerDependencies {
  repository: ProfileAnamnesisRepository;
  capabilities: AnamnesisCapabilitySet;
  ids: ProfileAnamnesisIdFactory;
  now: () => string;
}

export function createProfileAnamnesisNodeRegistry(
  dependencies: ProfileAnamnesisHandlerDependencies,
): NodeRegistry {
  const registry = new NodeRegistry();
  registry.registerNode('initialize_session', async (context) => initializeSession(context, dependencies));
  registry.registerNode('collect_context', async (context) => collectContext(context, dependencies));
  registry.registerNode('generate_adaptive_question', async (context) => generateQuestion(context, dependencies));
  registry.registerNode('interpret_answer', async (context) => interpretAnswer(context, dependencies));
  registry.registerNode('update_hypotheses', async (context) => updateHypotheses(context, dependencies));
  registry.registerNode('detect_gaps', async (context) => detectGaps(context, dependencies));
  registry.registerNode('detect_contradictions', async (context) => detectContradictions(context, dependencies));
  registry.registerNode('request_clarification', async (context) => requestClarification(context, dependencies));
  registry.registerNode('synthesize_identity', async (context) => synthesizeIdentity(context, dependencies));
  registry.registerNode('request_identity_review', async (context) => requestIdentityReview(context, dependencies));
  registry.registerNode('revise_identity', async (context) => reviseIdentity(context, dependencies));
  registry.registerNode('approve_identity', async (context) => approveIdentity(context, dependencies));
  registry.registerNode('persist_identity_version', async (context) => persistIdentityVersion(context, dependencies));
  return registry;
}

async function initializeSession(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const input = requireObject(context.input, 'initialize_session input');
  const scope = profileScopeFromInput(input);
  const session = await dependencies.repository.createSession({
    scope,
    sessionId: requireString(input, 'sessionId'),
    graphRunId: context.graphRunId,
    locale: requireString(input, 'locale'),
    maxTurns: requireInteger(input, 'maxTurns'),
    now: dependencies.now(),
  });
  const profile = await requireProfile(dependencies.repository, scope);
  if (profile.status === 'anamnesis_required') {
    await dependencies.repository.transitionProfile({
      scope,
      expected: ['anamnesis_required'],
      status: 'anamnesis_in_progress',
      profileVersionId: dependencies.ids.next('profile-version'),
      graphRunId: context.graphRunId,
      now: dependencies.now(),
    });
  }
  return {
    output: payloadOf({ sessionId: session.id, graphRunId: session.graphRunId }),
    patches: [replacePatch('/phase', 'collecting_context')],
    trace: { name: 'anamnesis.session_initialized', sessionId: session.id },
  };
}

async function collectContext(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = profileScopeFromState(context);
  const profile = await requireProfile(dependencies.repository, scope);
  const session = await requireSession(dependencies.repository, scope, stateString(context, 'sessionId'));
  return {
    output: payloadOf({ profileId: profile.id, profileName: profile.name, sessionId: session.id }),
    patches: [replacePatch('/phase', 'generating_question')],
  };
}

async function generateQuestion(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = profileScopeFromState(context);
  const data = await readInterviewData(dependencies.repository, scope, stateString(context, 'sessionId'));
  const question = await dependencies.capabilities.generateQuestion(data);
  await dependencies.repository.saveQuestion(scope, question);
  const usage = recordCapabilityCall(context, dependencies, `question-${question.id}`, question, {
    capability: 'anamnesis_question_generator', tokenUsage: 48,
  });
  return { ...questionSuspensionResult(question, 'awaiting_answer'), ...usage };
}

async function requestClarification(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = profileScopeFromState(context);
  const data = await readInterviewData(dependencies.repository, scope, stateString(context, 'sessionId'));
  const question = await dependencies.capabilities.generateQuestion(data);
  if (!question.isClarification) {
    throw new GraphKernelError('CLARIFICATION_TARGET_MISSING', 'No blocking clarification target is available');
  }
  await dependencies.repository.saveQuestion(scope, question);
  const usage = recordCapabilityCall(context, dependencies, `clarification-${question.id}`, question, {
    capability: 'anamnesis_question_generator', tokenUsage: 48,
  });
  return { ...questionSuspensionResult(question, 'awaiting_clarification'), ...usage };
}

async function interpretAnswer(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const decision = requireObject(context.input, 'interview review decision');
  const payload = requireObject(decision.payload, 'interview answer payload');
  const envelope = parseInterviewEnvelope({
    kind: 'text',
    text: payload.answer,
    clientAnswerId: payload.clientAnswerId,
    questionId: payload.questionId,
  });
  const scope = profileScopeFromState(context);
  const session = await requireSession(dependencies.repository, scope, stateString(context, 'sessionId'));
  if (requireString(payload, 'sessionId') !== session.id || requireString(payload, 'profileId') !== scope.profileId) {
    throw new GraphKernelError('ANSWER_SESSION_MISMATCH', 'Answer targets another session or profile');
  }
  const question = await dependencies.repository.getQuestion(scope, session.id, envelope.questionId);
  if (!question) throw new GraphKernelError('QUESTION_NOT_FOUND', `Question ${envelope.questionId} was not found`);
  const turn: InterviewTurnRecord = {
    id: requireString(payload, 'turnId'),
    clientAnswerId: envelope.clientAnswerId,
    tenantId: scope.tenantId,
    userId: scope.userId,
    profileId: scope.profileId,
    sessionId: session.id,
    graphRunId: session.graphRunId,
    questionId: question.id,
    ordinal: session.turnCount + 1,
    answer: envelope.text,
    answerHash: hashSensitiveValue(envelope.text),
    createdAt: dependencies.now(),
  };
  const persistedTurn = await dependencies.repository.appendTurn(scope, turn);
  const interpretation = await dependencies.capabilities.interpretAnswer({ session, question, turn: persistedTurn });
  const existingEvidence = await dependencies.repository.listEvidence(scope, session.id);
  const newEvidence: EvidenceRecord[] = interpretation.signals.map((signal) => ({
    id: `evidence-${hashSensitiveValue(`${persistedTurn.id}:${signal.dimension}`).slice(0, 24)}`,
    tenantId: scope.tenantId,
    profileId: scope.profileId,
    sessionId: session.id,
    graphRunId: session.graphRunId,
    interviewTurnId: persistedTurn.id,
    questionId: question.id,
    kind: 'user_statement',
    relationship: signal.relationship,
    dimensions: [signal.dimension],
    excerpt: signal.excerpt,
    createdByNodeId: 'interpret_answer',
    createdAt: dependencies.now(),
  }));
  const evidenceById = new Map([...existingEvidence, ...newEvidence].map((record) => [record.id, record]));
  const evidence = await dependencies.repository.replaceEvidence(scope, session.id, [...evidenceById.values()]);
  const usage = recordCapabilityCall(context, dependencies, `interpretation-${persistedTurn.id}`, interpretation, {
    capability: 'anamnesis_answer_interpreter', tokenUsage: interpretation.tokenUsage,
    injectionLikeContentDetected: interpretation.injectionLikeContentDetected,
  });
  return {
    output: payloadOf({
      sessionId: session.id,
      turnId: persistedTurn.id,
      evidenceIds: newEvidence.map((record) => record.id),
      injectionLikeContentDetected: interpretation.injectionLikeContentDetected,
    }),
    patches: [
      replacePatch('/phase', 'updating_hypotheses'),
      replacePatch('/pendingQuestionId', ''),
      replacePatch('/lastTurnId', persistedTurn.id),
      replacePatch('/turnCount', persistedTurn.ordinal),
      replacePatch('/evidenceCount', evidence.length),
    ],
    ...usage,
  };
}

async function updateHypotheses(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = profileScopeFromState(context);
  const session = await requireSession(dependencies.repository, scope, stateString(context, 'sessionId'));
  const previous = await dependencies.repository.listHypotheses(scope, session.id);
  const evidence = await dependencies.repository.listEvidence(scope, session.id);
  const hypotheses = await dependencies.capabilities.updateHypotheses({ session, previous, evidence });
  await dependencies.repository.replaceHypotheses(scope, session.id, hypotheses);
  const usage = recordCapabilityCall(context, dependencies, `hypotheses-${session.id}-${session.turnCount}`, hypotheses, {
    capability: 'anamnesis_hypothesis_updater', tokenUsage: 48, hypothesisCount: hypotheses.length,
  });
  return {
    output: payloadOf({ hypothesisCount: hypotheses.length }),
    patches: [
      replacePatch('/phase', 'detecting_gaps'),
      replacePatch('/hypothesisCount', hypotheses.length),
    ],
    ...usage,
  };
}

async function detectGaps(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = profileScopeFromState(context);
  const session = await requireSession(dependencies.repository, scope, stateString(context, 'sessionId'));
  const hypotheses = await dependencies.repository.listHypotheses(scope, session.id);
  const gaps = await dependencies.capabilities.detectGaps({ session, hypotheses });
  await dependencies.repository.replaceGaps(scope, session.id, gaps);
  const usage = recordCapabilityCall(context, dependencies, `gaps-${session.id}-${session.turnCount}`, gaps, {
    capability: 'anamnesis_gap_detector', tokenUsage: 32,
    gapCount: gaps.length,
  });
  return {
    output: payloadOf({ gapCount: gaps.length }),
    patches: [
      replacePatch('/phase', 'detecting_contradictions'),
      replacePatch('/gapCount', gaps.length),
    ],
    ...usage,
  };
}

async function detectContradictions(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = profileScopeFromState(context);
  const session = await requireSession(dependencies.repository, scope, stateString(context, 'sessionId'));
  const hypotheses = await dependencies.repository.listHypotheses(scope, session.id);
  const evidence = await dependencies.repository.listEvidence(scope, session.id);
  const gaps = await dependencies.repository.listGaps(scope, session.id);
  const contradictions = await dependencies.capabilities.detectContradictions({ session, hypotheses, evidence });
  await dependencies.repository.replaceContradictions(scope, session.id, contradictions);
  const blocking = [
    ...gaps.filter((gap) => gap.severity === 'blocking' && gap.clarificationStatus === 'unrequested'),
    ...contradictions.filter((item) => item.severity === 'blocking' && item.clarificationStatus === 'unrequested'),
  ];
  const requiredForSufficientEvidence = [
    'purpose',
    'underlyingImpulse',
    'audienceSegments',
    'audienceTransformation',
    'positioning',
    'mission',
  ];
  const sufficientEvidence = requiredForSufficientEvidence.every((dimension) => (
    hypotheses.some((hypothesis) => (
      hypothesis.dimension === dimension && hypothesis.confidence >= 0.55 && hypothesis.status !== 'contested'
    ))
  ));
  const maximumTurnReached = session.turnCount >= session.maxTurns;
  const route = maximumTurnReached || (sufficientEvidence && session.turnCount >= 3)
    ? 'synthesize'
    : blocking.length > 0
      ? 'clarify'
      : 'continue';
  const usage = recordCapabilityCall(context, dependencies, `contradictions-${session.id}-${session.turnCount}`, contradictions, {
    capability: 'anamnesis_contradiction_detector', tokenUsage: 32,
    contradictionCount: contradictions.length,
  });
  return {
    output: payloadOf({ route, sufficientEvidence, maximumTurnReached }),
    patches: [
      replacePatch('/phase', route === 'synthesize' ? 'synthesizing_identity' : route === 'clarify' ? 'clarifying' : 'interviewing'),
      replacePatch('/contradictionCount', contradictions.length),
      replacePatch('/needsClarification', route === 'clarify'),
      replacePatch('/shouldSynthesize', route === 'synthesize'),
      replacePatch('/maximumTurnReached', maximumTurnReached),
    ],
    ...usage,
  };
}

async function synthesizeIdentity(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = profileScopeFromState(context);
  const data = await readInterviewData(dependencies.repository, scope, stateString(context, 'sessionId'));
  const identity = await dependencies.capabilities.synthesizeIdentity(data);
  assertIdentityPackage(identity, new Set(data.evidence.map((record) => record.id)));
  const previousDraft = await dependencies.repository.getLatestDraft(scope, data.session.id);
  if (previousDraft) {
    throw new GraphKernelError('IDENTITY_DRAFT_ALREADY_EXISTS', 'Initial synthesis cannot overwrite an existing draft');
  }
  const draft: IdentityDraftRecord = {
    id: `draft-${hashSensitiveValue(`${data.session.id}:1`).slice(0, 24)}`,
    tenantId: scope.tenantId,
    ownerUserId: data.session.userId,
    profileId: scope.profileId,
    sessionId: data.session.id,
    graphRunId: data.session.graphRunId,
    graphVersion: PROFILE_ANAMNESIS_GRAPH_VERSION,
    revision: 1,
    status: 'draft',
    identity,
    createdAt: dependencies.now(),
  };
  await dependencies.repository.createDraft(scope, draft);
  const usage = recordCapabilityCall(context, dependencies, `synthesis-${draft.id}`, identity, {
    capability: 'anamnesis_identity_synthesizer', tokenUsage: 160,
    evidenceReferenceCount: identity.evidenceReferences.length,
    unresolvedCount: identity.unresolvedAssumptions.length,
  });
  return {
    output: payloadOf({
      reviewGateId: 'identity_draft_submission_gate',
      availableActions: ['approve', 'cancel'],
      requiredRole: 'profile_owner',
      reviewType: 'draft_submission',
      draftId: draft.id,
      sessionId: data.session.id,
      profileId: scope.profileId,
      summary: 'El borrador está listo. Envíalo explícitamente a revisión humana durable.',
    }),
    patches: [replacePatch('/phase', 'draft_ready'), replacePatch('/currentDraftId', draft.id)],
    ...usage,
  };
}

async function requestIdentityReview(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const decision = requireObject(context.input, 'draft submission decision');
  const payload = isJsonObject(decision.payload)
    ? decision.payload
    : decision;
  const scope = profileScopeFromState(context);
  const session = await requireSession(dependencies.repository, scope, stateString(context, 'sessionId'));
  const draftId = requireString(payload, 'draftId');
  const draft = await dependencies.repository.getDraft(scope, draftId);
  if (!draft || draft.sessionId !== session.id || draft.id !== session.currentDraftId) {
    throw new GraphKernelError('DRAFT_SESSION_MISMATCH', 'Submitted draft is not current for this session');
  }
  if (draft.status === 'draft') {
    await dependencies.repository.updateDraftReview({
      scope,
      draftId: draft.id,
      status: 'submitted',
      now: dependencies.now(),
    });
  }
  return {
    output: payloadOf({
      reviewGateId: 'identity_approval_gate',
      availableActions: ['approve', 'reject', 'request_revision', 'cancel'],
      requiredRole: 'identity_reviewer',
      reviewType: 'identity_review',
      draftId: draft.id,
      sessionId: session.id,
      profileId: scope.profileId,
      evidenceIds: draft.identity.evidenceReferences,
      unresolvedAssumptions: draft.identity.unresolvedAssumptions,
      summary: 'Revisa evidencia, inferencias y supuestos antes de aprobar la identidad.',
    }),
    patches: [replacePatch('/phase', 'awaiting_identity_review')],
  };
}

async function reviseIdentity(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const decision = requireObject(context.input, 'revision decision');
  const payload = requireObject(decision.payload, 'revision payload');
  const scope = profileScopeFromState(context);
  const session = await requireSession(dependencies.repository, scope, stateString(context, 'sessionId'));
  const currentDraft = await dependencies.repository.getLatestDraft(scope, session.id);
  if (!currentDraft || currentDraft.id !== requireString(payload, 'draftId')) {
    throw new GraphKernelError('DRAFT_SESSION_MISMATCH', 'Revision targets a non-current draft');
  }
  if (currentDraft.status === 'submitted') {
    await dependencies.repository.updateDraftReview({
      scope,
      draftId: currentDraft.id,
      status: 'revision_requested',
      reviewTaskId: requireString(payload, 'reviewTaskId'),
      now: dependencies.now(),
    });
  }
  const evidence = await dependencies.repository.listEvidence(scope, session.id);
  const reviewerNotes = requireString(decision, 'notes');
  const identity = await dependencies.capabilities.reviseIdentity({
    draft: { ...currentDraft, ownerUserId: session.userId },
    reviewerNotes,
    evidence,
  });
  assertIdentityPackage(identity, new Set(evidence.map((record) => record.id)));
  const revision = currentDraft.revision + 1;
  const revisedDraft: IdentityDraftRecord = {
    ...currentDraft,
    ownerUserId: session.userId,
    id: `draft-${hashSensitiveValue(`${session.id}:${revision}`).slice(0, 24)}`,
    revision,
    parentDraftId: currentDraft.id,
    status: 'draft',
    identity,
    createdAt: dependencies.now(),
    submittedAt: undefined,
    reviewTaskId: undefined,
  };
  await dependencies.repository.createDraft(scope, revisedDraft);
  const usage = recordCapabilityCall(context, dependencies, `revision-${revisedDraft.id}`, identity, {
    capability: 'anamnesis_identity_synthesizer', tokenUsage: 96,
    revision,
  });
  return {
    output: payloadOf({ draftId: revisedDraft.id, sessionId: session.id, revision }),
    patches: [replacePatch('/phase', 'draft_revised'), replacePatch('/currentDraftId', revisedDraft.id)],
    ...usage,
  };
}

async function approveIdentity(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const decision = requireObject(context.input, 'approval decision');
  const payload = requireObject(decision.payload, 'approval payload');
  const scope = profileScopeFromState(context);
  const session = await requireSession(dependencies.repository, scope, stateString(context, 'sessionId'));
  const draft = await dependencies.repository.getLatestDraft(scope, session.id);
  if (!draft || draft.id !== requireString(payload, 'draftId') || draft.status !== 'submitted') {
    throw new GraphKernelError('DRAFT_APPROVAL_MISMATCH', 'Approval targets a non-current or unsubmitted draft');
  }
  const reviewTaskId = requireString(payload, 'reviewTaskId');
  return {
    output: payloadOf({
      draftId: draft.id,
      sessionId: session.id,
      profileId: scope.profileId,
      graphRunId: session.graphRunId,
      identity: draft.identity,
      reviewTaskId,
      reviewerId: requireString(decision, 'reviewerId'),
      reviewerRole: requireString(decision, 'reviewerRole'),
      reviewerNotes: optionalString(decision, 'notes'),
      approvedAt: dependencies.now(),
      idempotencyKey: `identity-approval-${reviewTaskId}`,
    }),
    patches: [replacePatch('/phase', 'approved_pending_persistence')],
  };
}

async function persistIdentityVersion(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
): Promise<NodeExecutionResult> {
  const input = requireObject(context.input, 'approved identity input');
  const identity = requireObject(input.identity, 'approved identity package') as unknown as IdentityDraftRecord['identity'];
  const scope = profileScopeFromState(context);
  const sessionId = requireString(input, 'sessionId');
  const graphRunId = requireString(input, 'graphRunId');
  if (graphRunId !== context.graphRunId) {
    throw new GraphKernelError('IDENTITY_PROVENANCE_MISMATCH', 'Persistence input belongs to another graph run');
  }
  const identityVersionId = `identity-${hashSensitiveValue(requireString(input, 'reviewTaskId')).slice(0, 24)}`;
  const profileVersionId = `profile-version-${hashSensitiveValue(identityVersionId).slice(0, 24)}`;
  const version = await dependencies.repository.activateIdentityVersion({
    scope,
    identityVersionId,
    profileVersionId,
    draftId: requireString(input, 'draftId'),
    sessionId,
    graphRunId,
    identity,
    approval: {
      reviewTaskId: requireString(input, 'reviewTaskId'),
      reviewerId: requireString(input, 'reviewerId'),
      reviewerRole: requireString(input, 'reviewerRole'),
      approvedAt: requireString(input, 'approvedAt'),
      reviewerNotes: optionalString(input, 'reviewerNotes'),
    },
    now: dependencies.now(),
  });
  context.recordToolCall(`identity-write-${version.id}`, {
    provider: 'profile_identity_repository',
    tokenUsage: 0,
    cost: 0,
    idempotent: true,
    identityVersionId: version.id,
  });
  return {
    output: payloadOf({
      profileId: scope.profileId,
      identityVersionId: version.id,
      identityVersion: version.version,
      lifecycle: version.lifecycle,
    }),
    patches: [
      replacePatch('/phase', 'complete'),
      replacePatch('/approvedIdentityVersionId', version.id),
    ],
    sideEffects: [{
      key: requireString(input, 'idempotencyKey'),
      description: 'Persist and activate immutable approved identity version',
      payload: { identityVersionId: version.id, profileId: scope.profileId },
    }],
  };
}

function questionSuspensionResult(question: AdaptiveQuestionRecord, phase: string): NodeExecutionResult {
  return {
    output: payloadOf({
      reviewGateId: 'interview_answer_gate',
      availableActions: ['approve', 'cancel'],
      requiredRole: 'profile_owner',
      reviewType: 'interview_answer',
      questionId: question.id,
      sessionId: question.sessionId,
      profileId: question.profileId,
      question: question.text,
      rationale: question.rationale,
      isClarification: question.isClarification,
      targetDimensions: question.targetDimensions,
    }),
    patches: [replacePatch('/phase', phase), replacePatch('/pendingQuestionId', question.id)],
    tokenUsage: 48,
  };
}

function recordCapabilityCall(
  context: NodeExecutionContext,
  dependencies: ProfileAnamnesisHandlerDependencies,
  callId: string,
  value: object,
  fallback: JsonObject & { capability: string; tokenUsage: number },
): Pick<NodeExecutionResult, 'tokenUsage' | 'cost'> {
  const metadata = dependencies.capabilities.executionMetadata?.(value);
  if (!metadata) {
    context.recordModelCall(callId, {
      provider: 'deterministic',
      model: 'deterministic-profile-anamnesis-v1',
      protocol: 'deterministic',
      outputSchemaValid: true,
      cost: 0,
      currency: 'USD',
      ...fallback,
    });
    return { tokenUsage: fallback.tokenUsage, cost: 0 };
  }
  const cost = microsToDollars(metadata.reconciledCostMicros);
  context.recordModelCall(callId, {
    provider: metadata.provider,
    model: metadata.model,
    capability: metadata.capability,
    protocol: metadata.protocol,
    tokenUsage: metadata.tokenUsage,
    inputTokens: metadata.inputTokens,
    outputTokens: metadata.outputTokens,
    estimatedCostMicros: metadata.estimatedCostMicros ?? 'unknown',
    reportedCostMicros: metadata.reportedCostMicros ?? 'unknown',
    reconciledCostMicros: metadata.reconciledCostMicros ?? 'unknown',
    pricingState: metadata.pricingState,
    budgetWarning: metadata.budgetWarning,
    attempts: metadata.attempts,
    repairAttempts: metadata.repairAttempts,
    latencyMs: metadata.latencyMs,
    providerLatencyMs: metadata.providerLatencyMs,
    validationLatencyMs: metadata.validationLatencyMs,
    providerInputTokens: metadata.providerInputTokens ?? 'not_reported',
    providerOutputTokens: metadata.providerOutputTokens ?? 'not_reported',
    providerTotalTokens: metadata.providerTotalTokens ?? 'not_reported',
    cachedInputTokens: metadata.cachedInputTokens ?? 'not_reported',
    reasoningTokens: metadata.reasoningTokens ?? 'not_reported',
    schemaValidFirstResponse: metadata.schemaValidFirstResponse,
    schemaFailures: metadata.schemaFailures,
    unsupportedAssertionRejections: metadata.unsupportedAssertionRejections,
    evidenceReferenceValidationFailures: metadata.evidenceReferenceValidationFailures,
    requestedReasoningLevel: metadata.requestedReasoningLevel,
    effectiveReasoningLevel: metadata.effectiveReasoningLevel,
    reasoningPolicy: metadata.reasoningPolicy,
    contextSelection: metadata.contextSelection,
    outputSchemaValid: metadata.outputSchemaValid,
    fallbackUsed: metadata.fallbackUsed,
    cost,
    currency: 'USD',
  });
  return { tokenUsage: metadata.tokenUsage, cost };
}

function microsToDollars(value: string | undefined): number {
  if (value === undefined) return 0;
  const micros = BigInt(value);
  if (micros > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new GraphKernelError('MODEL_COST_OUT_OF_RANGE', 'Model call cost is outside the supported event range');
  }
  return Number(micros) / 1_000_000;
}

async function readInterviewData(
  repository: ProfileAnamnesisRepository,
  scope: ProfileScope,
  sessionId: string,
) {
  const profile = await requireProfile(repository, scope);
  const session = await requireSession(repository, scope, sessionId);
  const [hypotheses, gaps, contradictions, evidence] = await Promise.all([
    repository.listHypotheses(scope, session.id),
    repository.listGaps(scope, session.id),
    repository.listContradictions(scope, session.id),
    repository.listEvidence(scope, session.id),
  ]);
  return { profile, session, hypotheses, gaps, contradictions, evidence };
}

async function requireProfile(repository: ProfileAnamnesisRepository, scope: ProfileScope) {
  const profile = await repository.getProfile(scope);
  if (!profile) throw new GraphKernelError('PROFILE_NOT_FOUND', `Profile ${scope.profileId} was not found`);
  return profile;
}

async function requireSession(
  repository: ProfileAnamnesisRepository,
  scope: ProfileScope,
  sessionId: string,
): Promise<InterviewSessionRecord> {
  const session = await repository.getSession(scope, sessionId);
  if (!session) throw new GraphKernelError('INTERVIEW_SESSION_NOT_FOUND', `Session ${sessionId} was not found`);
  return session;
}

function profileScopeFromState(context: NodeExecutionContext): ProfileScope {
  return {
    tenantId: stateString(context, 'tenantId'),
    userId: stateString(context, 'userId'),
    profileId: stateString(context, 'profileId'),
    roles: ['profile_owner', 'identity_reviewer'],
  };
}

function profileScopeFromInput(input: JsonObject): ProfileScope {
  const actor: ActorScope = {
    tenantId: requireString(input, 'tenantId'),
    userId: requireString(input, 'userId'),
    roles: ['profile_owner'],
  };
  return { ...actor, profileId: requireString(input, 'profileId') };
}

function stateString(context: NodeExecutionContext, key: string): string {
  return requireString(context.state.data, key);
}

function replacePatch(path: string, value: StatePatch['value']): StatePatch {
  return { op: 'replace', path, value };
}

function requireObject(value: unknown, label: string): JsonObject {
  if (!isJsonObject(value)) throw new GraphKernelError('STRUCTURED_OUTPUT_INVALID', `${label} must be an object`);
  return value;
}

function requireString(value: JsonObject, key: string): string {
  const candidate = value[key];
  if (typeof candidate !== 'string' || !candidate.trim()) {
    throw new GraphKernelError('STRUCTURED_OUTPUT_INVALID', `${key} must be a non-empty string`);
  }
  return candidate;
}

function optionalString(value: JsonObject, key: string): string | undefined {
  const candidate = value[key];
  return typeof candidate === 'string' && candidate.trim() ? candidate : undefined;
}

function requireInteger(value: JsonObject, key: string): number {
  const candidate = value[key];
  if (typeof candidate !== 'number' || !Number.isInteger(candidate)) {
    throw new GraphKernelError('STRUCTURED_OUTPUT_INVALID', `${key} must be an integer`);
  }
  return candidate;
}
