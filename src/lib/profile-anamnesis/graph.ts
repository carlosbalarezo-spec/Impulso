import {
  CapabilityRegistry,
  compileGraph,
  type CompiledGraph,
  type GraphDefinition,
  type KernelValueSchema,
} from '../graph-kernel';
import {
  PROFILE_ANAMNESIS_GRAPH_ID,
  PROFILE_ANAMNESIS_GRAPH_VERSION,
} from './types';
import { ANAMNESIS_NODE_MODEL_POLICIES } from '../model-gateway/anamnesis';

const anySchema: KernelValueSchema = { kind: 'any' };
const stringSchema: KernelValueSchema = { kind: 'string' };
const numberSchema: KernelValueSchema = { kind: 'number' };
const booleanSchema: KernelValueSchema = { kind: 'boolean' };

export const profileAnamnesisInputSchema: KernelValueSchema = {
  kind: 'object',
  additionalProperties: false,
  required: ['tenantId', 'userId', 'profileId', 'sessionId', 'graphRunId', 'locale', 'maxTurns'],
  properties: {
    tenantId: stringSchema,
    userId: stringSchema,
    profileId: stringSchema,
    sessionId: stringSchema,
    graphRunId: stringSchema,
    locale: stringSchema,
    maxTurns: numberSchema,
  },
};

export const profileAnamnesisStateSchema: KernelValueSchema = {
  kind: 'object',
  additionalProperties: false,
  required: [
    'tenantId',
    'userId',
    'profileId',
    'sessionId',
    'graphRunId',
    'locale',
    'turnCount',
    'maxTurns',
    'phase',
    'pendingQuestionId',
    'lastTurnId',
    'currentDraftId',
    'pendingReviewTaskId',
    'needsClarification',
    'shouldSynthesize',
    'maximumTurnReached',
    'approvedIdentityVersionId',
    'evidenceCount',
    'hypothesisCount',
    'gapCount',
    'contradictionCount',
  ],
  properties: {
    tenantId: stringSchema,
    userId: stringSchema,
    profileId: stringSchema,
    sessionId: stringSchema,
    graphRunId: stringSchema,
    locale: stringSchema,
    turnCount: numberSchema,
    maxTurns: numberSchema,
    phase: stringSchema,
    pendingQuestionId: stringSchema,
    lastTurnId: stringSchema,
    currentDraftId: stringSchema,
    pendingReviewTaskId: stringSchema,
    needsClarification: booleanSchema,
    shouldSynthesize: booleanSchema,
    maximumTurnReached: booleanSchema,
    approvedIdentityVersionId: stringSchema,
    evidenceCount: numberSchema,
    hypothesisCount: numberSchema,
    gapCount: numberSchema,
    contradictionCount: numberSchema,
  },
};

export const PROFILE_ANAMNESIS_INITIAL_STATE_SUFFIX = {
  turnCount: 0,
  phase: 'initializing',
  pendingQuestionId: '',
  lastTurnId: '',
  currentDraftId: '',
  pendingReviewTaskId: '',
  needsClarification: false,
  shouldSynthesize: false,
  maximumTurnReached: false,
  approvedIdentityVersionId: '',
  evidenceCount: 0,
  hypothesisCount: 0,
  gapCount: 0,
  contradictionCount: 0,
} as const;

export function createProfileAnamnesisGraphDefinition(): GraphDefinition {
  return {
    id: PROFILE_ANAMNESIS_GRAPH_ID,
    version: PROFILE_ANAMNESIS_GRAPH_VERSION,
    purpose: 'Build an evidence-linked, reviewed, immutable identity version for one tenant-scoped profile.',
    inputSchema: profileAnamnesisInputSchema,
    stateSchema: profileAnamnesisStateSchema,
    outputSchema: anySchema,
    allowCycles: true,
    retryPolicy: {
      maxAttempts: 2,
      initialBackoffMs: 0,
      maxBackoffMs: 0,
      backoffMultiplier: 1,
    },
    timeoutPolicy: {
      timeoutMs: 5_000,
      onTimeout: 'retry',
    },
    budgetPolicy: {
      maxTokens: 10_000,
      maxCost: 100,
      currency: 'USD',
      warningRatio: 0.8,
      onExceeded: 'fail_graph',
    },
    nodes: [
      {
        id: 'initialize_session',
        kind: 'deterministic',
        purpose: 'Create the durable profile-scoped interview session.',
        inputSchema: profileAnamnesisInputSchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase'],
        retryPolicy: noRetry(),
        timeoutPolicy: fastTimeout(),
        failureBehavior: 'fail_graph',
      },
      {
        id: 'collect_context',
        kind: 'deterministic',
        purpose: 'Load explicit profile and session context without inventing identity facts.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase'],
        retryPolicy: noRetry(),
        timeoutPolicy: fastTimeout(),
        failureBehavior: 'fail_graph',
      },
      {
        id: 'generate_adaptive_question',
        kind: 'model',
        capabilityId: 'anamnesis_question_generator',
        purpose: 'Produce one adaptive question from persisted evidence and unresolved items.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase', '/pendingQuestionId'],
        repeatable: true,
        ...modelNodePolicies('generate_adaptive_question'),
        failureBehavior: 'suspend',
      },
      {
        id: 'interpret_answer',
        kind: 'model',
        capabilityId: 'anamnesis_answer_interpreter',
        purpose: 'Treat one user answer as untrusted data and extract schema-validated signals.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase', '/pendingQuestionId', '/lastTurnId', '/turnCount', '/evidenceCount'],
        repeatable: true,
        ...modelNodePolicies('interpret_answer'),
        failureBehavior: 'suspend',
      },
      {
        id: 'update_hypotheses',
        kind: 'model',
        capabilityId: 'anamnesis_hypothesis_updater',
        purpose: 'Update explicit model hypotheses and confidence from supplied evidence links.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase', '/hypothesisCount'],
        repeatable: true,
        ...modelNodePolicies('update_hypotheses'),
        failureBehavior: 'suspend',
      },
      {
        id: 'detect_gaps',
        kind: 'model',
        capabilityId: 'anamnesis_gap_detector',
        purpose: 'Detect unresolved identity dimensions without fabricating answers.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase', '/gapCount'],
        repeatable: true,
        ...modelNodePolicies('detect_gaps'),
        failureBehavior: 'suspend',
      },
      {
        id: 'detect_contradictions',
        kind: 'model',
        capabilityId: 'anamnesis_contradiction_detector',
        purpose: 'Detect contradictory interview evidence and choose a declared routing outcome.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: [
          '/phase',
          '/contradictionCount',
          '/needsClarification',
          '/shouldSynthesize',
          '/maximumTurnReached',
        ],
        repeatable: true,
        ...modelNodePolicies('detect_contradictions'),
        failureBehavior: 'suspend',
      },
      {
        id: 'request_clarification',
        kind: 'model',
        capabilityId: 'anamnesis_question_generator',
        purpose: 'Create one clarification question for a blocking gap or contradiction.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase', '/pendingQuestionId'],
        repeatable: true,
        ...modelNodePolicies('generate_adaptive_question'),
        failureBehavior: 'suspend',
      },
      {
        id: 'synthesize_identity',
        kind: 'model',
        capabilityId: 'anamnesis_identity_synthesizer',
        purpose: 'Create a structured draft whose fields are evidenced or explicitly unresolved.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase', '/currentDraftId'],
        ...modelNodePolicies('synthesize_identity'),
        failureBehavior: 'suspend',
      },
      {
        id: 'request_identity_review',
        kind: 'deterministic',
        purpose: 'Submit the current draft to the durable identity approval gate.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase'],
        repeatable: true,
        retryPolicy: noRetry(),
        failureBehavior: 'fail_graph',
      },
      {
        id: 'suspend',
        kind: 'human_review',
        purpose: 'Suspend durably for an interview answer, draft submission, or identity decision.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: [],
        reviewGateId: 'profile_anamnesis_suspend',
        reviewActions: ['approve', 'reject', 'request_revision', 'cancel'],
        allowedReviewRoles: ['profile_owner', 'identity_reviewer'],
        resumeOnActions: ['request_revision'],
        repeatable: true,
        retryPolicy: noRetry(),
        timeoutPolicy: { timeoutMs: 604_800_000, onTimeout: 'suspend' },
        failureBehavior: 'suspend',
      },
      {
        id: 'revise_identity',
        kind: 'model',
        capabilityId: 'anamnesis_identity_synthesizer',
        purpose: 'Create a new draft revision while preserving evidence and revision lineage.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase', '/currentDraftId'],
        repeatable: true,
        ...modelNodePolicies('revise_identity'),
        failureBehavior: 'suspend',
      },
      {
        id: 'approve_identity',
        kind: 'deterministic',
        purpose: 'Validate approval provenance and prepare an immutable identity package.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase'],
        retryPolicy: noRetry(),
        failureBehavior: 'fail_graph',
      },
      {
        id: 'persist_identity_version',
        kind: 'tool',
        capabilityId: 'profile_identity_writer',
        purpose: 'Persist and activate exactly one immutable approved identity version.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: ['/phase', '/approvedIdentityVersionId'],
        idempotencyKeyPath: '/idempotencyKey',
        failureBehavior: 'suspend',
      },
      {
        id: 'complete',
        kind: 'terminal',
        purpose: 'Complete only after immutable identity persistence succeeds.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: [],
        retryPolicy: noRetry(),
        timeoutPolicy: fastTimeout(),
        failureBehavior: 'fail_graph',
      },
    ],
    edges: [
      edge('initialize_to_context', 'initialize_session', 'collect_context'),
      edge('context_to_question', 'collect_context', 'generate_adaptive_question'),
      edge('question_to_suspend', 'generate_adaptive_question', 'suspend'),
      conditionalEdge('answer_to_interpretation', 'suspend', 'interpret_answer', '/payload/route', 'interpret_answer', 1),
      conditionalEdge(
        'draft_submission_to_review',
        'suspend',
        'request_identity_review',
        '/payload/route',
        'request_identity_review',
        2,
      ),
      conditionalEdge('revision_to_revise', 'suspend', 'revise_identity', '/payload/route', 'revise_identity', 3),
      conditionalEdge('approval_to_approve', 'suspend', 'approve_identity', '/payload/route', 'approve_identity', 4),
      edge('interpretation_to_hypotheses', 'interpret_answer', 'update_hypotheses'),
      edge('hypotheses_to_gaps', 'update_hypotheses', 'detect_gaps'),
      edge('gaps_to_contradictions', 'detect_gaps', 'detect_contradictions'),
      conditionalEdge(
        'contradictions_to_clarification',
        'detect_contradictions',
        'request_clarification',
        '/route',
        'clarify',
        1,
      ),
      conditionalEdge(
        'contradictions_to_next_question',
        'detect_contradictions',
        'generate_adaptive_question',
        '/route',
        'continue',
        2,
      ),
      conditionalEdge(
        'contradictions_to_synthesis',
        'detect_contradictions',
        'synthesize_identity',
        '/route',
        'synthesize',
        3,
      ),
      edge('clarification_to_suspend', 'request_clarification', 'suspend'),
      edge('synthesis_to_draft_submission', 'synthesize_identity', 'suspend'),
      edge('identity_review_to_suspend', 'request_identity_review', 'suspend'),
      edge('revision_to_review', 'revise_identity', 'request_identity_review'),
      edge('approval_to_persistence', 'approve_identity', 'persist_identity_version'),
      edge('persistence_to_complete', 'persist_identity_version', 'complete'),
    ],
    entryNodeId: 'initialize_session',
    terminalNodeIds: ['complete'],
  };
}

export function createProfileAnamnesisCapabilityRegistry(): CapabilityRegistry {
  const registry = new CapabilityRegistry();
  registry.register({
    id: 'anamnesis_question_generator',
    kind: 'model',
    purpose: 'Deterministic provider-neutral adaptive question generation.',
    allowedNodeKinds: ['model'],
    allowedTools: [],
  });
  registry.register({
    id: 'anamnesis_hypothesis_updater',
    kind: 'model',
    purpose: 'Provider-neutral structured hypothesis extraction and updating.',
    allowedNodeKinds: ['model'],
    allowedTools: [],
  });
  registry.register({
    id: 'anamnesis_answer_interpreter',
    kind: 'model',
    purpose: 'Deterministic structured interpretation of user answer data.',
    allowedNodeKinds: ['model'],
    allowedTools: [],
  });
  registry.register({
    id: 'anamnesis_gap_detector',
    kind: 'model',
    purpose: 'Deterministic evidence coverage analysis.',
    allowedNodeKinds: ['model'],
    allowedTools: [],
  });
  registry.register({
    id: 'anamnesis_contradiction_detector',
    kind: 'model',
    purpose: 'Deterministic contradictory evidence analysis.',
    allowedNodeKinds: ['model'],
    allowedTools: [],
  });
  registry.register({
    id: 'anamnesis_identity_synthesizer',
    kind: 'model',
    purpose: 'Deterministic evidence-linked identity synthesis and revision.',
    allowedNodeKinds: ['model'],
    allowedTools: [],
  });
  registry.register({
    id: 'profile_identity_writer',
    kind: 'tool',
    purpose: 'Idempotent tenant-scoped immutable identity persistence.',
    allowedNodeKinds: ['tool'],
    allowedTools: ['profile_identity_repository'],
    sideEffecting: true,
    requiresIdempotencyKey: true,
  });
  return registry;
}

export function compileProfileAnamnesisGraph(): CompiledGraph {
  return compileGraph(createProfileAnamnesisGraphDefinition(), createProfileAnamnesisCapabilityRegistry());
}

function noRetry() {
  return { maxAttempts: 0, initialBackoffMs: 0 };
}

function fastTimeout() {
  return { timeoutMs: 5_000, onTimeout: 'fail_graph' as const };
}

function modelNodePolicies(nodeId: keyof typeof ANAMNESIS_NODE_MODEL_POLICIES) {
  const policy = ANAMNESIS_NODE_MODEL_POLICIES[nodeId];
  return {
    retryPolicy: { maxAttempts: 1, initialBackoffMs: 250, maxBackoffMs: 250, backoffMultiplier: 1 },
    timeoutPolicy: { timeoutMs: policy.timeoutMs, onTimeout: 'retry' as const },
    budgetPolicy: {
      maxTokens: policy.maximumOutputTokens + 20_000,
      maxCost: Number(policy.maximumCostMicros) / 1_000_000,
      currency: 'USD',
      warningRatio: 0.8,
      onExceeded: 'suspend' as const,
    },
    modelPolicy: {
      minimumCapabilities: policy.minimumCapabilities,
      minimumReasoningLevel: policy.minimumReasoningLevel,
      maximumCostMicros: policy.maximumCostMicros.toString(),
      structuredOutputSchemaId: policy.schemaId,
      fallbackPolicy: policy.fallbackAllowed ? 'explicit_only' as const : 'disabled' as const,
    },
  };
}

function edge(id: string, from: string, to: string) {
  return { id, from, to };
}

function conditionalEdge(
  id: string,
  from: string,
  to: string,
  path: string,
  value: string,
  order: number,
) {
  return {
    id,
    from,
    to,
    order,
    condition: {
      source: 'output' as const,
      path,
      operator: 'equals' as const,
      value,
    },
  };
}
