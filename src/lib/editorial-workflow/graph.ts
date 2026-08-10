import {
  CapabilityRegistry,
  compileGraph,
  type CompiledGraph,
  type GraphDefinition,
  type KernelValueSchema,
} from '../graph-kernel';
import { EDITORIAL_GRAPH_ID, EDITORIAL_GRAPH_VERSION } from './types';

const anySchema: KernelValueSchema = { kind: 'any' };
const stringSchema: KernelValueSchema = { kind: 'string' };

export const editorialInputSchema: KernelValueSchema = {
  kind: 'object',
  additionalProperties: true,
  required: ['tenantId', 'userId', 'profileId', 'graphRunId', 'identityVersionId', 'identityVersion'],
  properties: {
    tenantId: stringSchema,
    userId: stringSchema,
    profileId: stringSchema,
    graphRunId: stringSchema,
    identityVersionId: stringSchema,
    identityVersion: { kind: 'number' },
  },
};

export const editorialStateSchema: KernelValueSchema = {
  kind: 'object',
  additionalProperties: false,
  required: [
    'tenantId', 'userId', 'profileId', 'graphRunId', 'identityVersionId',
    'identityVersion', 'phase', 'sourceCount', 'candidateId', 'claimCount',
    'corroborationStatus', 'editorialNoteId', 'scriptDraftId', 'scriptVersionId',
  ],
  properties: {
    tenantId: stringSchema,
    userId: stringSchema,
    profileId: stringSchema,
    graphRunId: stringSchema,
    identityVersionId: stringSchema,
    identityVersion: { kind: 'number' },
    phase: stringSchema,
    sourceCount: { kind: 'number' },
    candidateId: stringSchema,
    claimCount: { kind: 'number' },
    corroborationStatus: stringSchema,
    editorialNoteId: stringSchema,
    scriptDraftId: stringSchema,
    scriptVersionId: stringSchema,
  },
};

export const EDITORIAL_INITIAL_STATE_SUFFIX = {
  phase: 'initializing',
  sourceCount: 0,
  candidateId: '',
  claimCount: 0,
  corroborationStatus: 'pending',
  editorialNoteId: '',
  scriptDraftId: '',
  scriptVersionId: '',
} as const;

export function createEditorialGraphDefinition(): GraphDefinition {
  return {
    id: EDITORIAL_GRAPH_ID,
    version: EDITORIAL_GRAPH_VERSION,
    purpose: 'Transform manually supplied source evidence into a corroborated, reviewed and immutable script version.',
    inputSchema: editorialInputSchema,
    stateSchema: editorialStateSchema,
    outputSchema: anySchema,
    allowCycles: true,
    retryPolicy: noRetry(),
    timeoutPolicy: fastTimeout(),
    budgetPolicy: {
      maxTokens: 5_000,
      maxCost: 0,
      currency: 'USD',
      warningRatio: 0.8,
      onExceeded: 'fail_graph',
    },
    nodes: [
      toolNode('import_source_item', 'editorial_source_writer', [
        '/phase', '/sourceCount', '/claimCount',
      ]),
      deterministicNode('evaluate_candidate', ['/phase', '/candidateId']),
      deterministicNode('assess_corroboration', ['/phase', '/corroborationStatus']),
      reviewNode(
        'corroboration_review',
        'corroboration_gate',
        ['edit_and_approve', 'reject', 'cancel'],
        ['edit_and_approve'],
        'editorial_reviewer',
      ),
      deterministicNode('apply_corroboration', ['/phase', '/sourceCount']),
      deterministicNode('build_editorial_note', ['/phase', '/editorialNoteId']),
      reviewNode(
        'editorial_review',
        'editorial_approval_gate',
        ['approve', 'reject', 'request_revision', 'cancel'],
        ['approve', 'request_revision'],
        'editorial_reviewer',
      ),
      deterministicNode('revise_editorial_note', ['/phase', '/editorialNoteId']),
      modelNode('draft_script', 'editorial_script_drafter', ['/phase', '/scriptDraftId']),
      reviewNode(
        'script_review',
        'script_approval_gate',
        ['approve', 'reject', 'request_revision', 'cancel'],
        ['approve', 'request_revision'],
        'script_reviewer',
      ),
      modelNode('revise_script', 'editorial_script_drafter', ['/phase', '/scriptDraftId']),
      toolNode('persist_script_version', 'editorial_script_writer', ['/phase', '/scriptVersionId']),
      {
        id: 'complete',
        kind: 'terminal',
        purpose: 'Complete only after immutable reviewed script persistence.',
        inputSchema: anySchema,
        outputSchema: anySchema,
        allowedStateMutations: [],
        retryPolicy: noRetry(),
        timeoutPolicy: fastTimeout(),
        failureBehavior: 'fail_graph',
      },
    ],
    edges: [
      edge('source_to_evaluation', 'import_source_item', 'evaluate_candidate'),
      edge('evaluation_to_corroboration', 'evaluate_candidate', 'assess_corroboration'),
      conditionalEdge('corroborated_to_note', 'assess_corroboration', 'build_editorial_note', '/route', 'build_note', 1),
      conditionalEdge('uncorroborated_to_review', 'assess_corroboration', 'corroboration_review', '/route', 'review_corroboration', 2),
      conditionalEdge('review_to_apply_corroboration', 'corroboration_review', 'apply_corroboration', '/payload/route', 'apply_corroboration', 1),
      edge('apply_to_reassess', 'apply_corroboration', 'assess_corroboration'),
      edge('note_to_editorial_review', 'build_editorial_note', 'editorial_review'),
      conditionalEdge('editorial_approved_to_script', 'editorial_review', 'draft_script', '/payload/route', 'draft_script', 1),
      conditionalEdge('editorial_revision_to_note', 'editorial_review', 'revise_editorial_note', '/payload/route', 'revise_editorial_note', 2),
      edge('revised_note_to_review', 'revise_editorial_note', 'editorial_review'),
      edge('script_to_review', 'draft_script', 'script_review'),
      conditionalEdge('script_approved_to_version', 'script_review', 'persist_script_version', '/payload/route', 'persist_script_version', 1),
      conditionalEdge('script_revision_to_draft', 'script_review', 'revise_script', '/payload/route', 'revise_script', 2),
      edge('revised_script_to_review', 'revise_script', 'script_review'),
      edge('version_to_complete', 'persist_script_version', 'complete'),
    ],
    entryNodeId: 'import_source_item',
    terminalNodeIds: ['complete'],
  };
}

export function createEditorialCapabilityRegistry(): CapabilityRegistry {
  const registry = new CapabilityRegistry();
  registry.register({
    id: 'editorial_source_writer',
    kind: 'tool',
    purpose: 'Persist tenant/profile-scoped manual source evidence idempotently.',
    allowedNodeKinds: ['tool'],
    allowedTools: ['editorial_repository'],
    sideEffecting: true,
    requiresIdempotencyKey: true,
  });
  registry.register({
    id: 'editorial_script_drafter',
    kind: 'model',
    purpose: 'Create deterministic evidence-linked script drafts without an external provider.',
    allowedNodeKinds: ['model'],
    allowedTools: [],
  });
  registry.register({
    id: 'editorial_script_writer',
    kind: 'tool',
    purpose: 'Persist an immutable approved ScriptVersion idempotently.',
    allowedNodeKinds: ['tool'],
    allowedTools: ['editorial_repository'],
    sideEffecting: true,
    requiresIdempotencyKey: true,
  });
  return registry;
}

export function compileEditorialGraph(): CompiledGraph {
  return compileGraph(createEditorialGraphDefinition(), createEditorialCapabilityRegistry());
}

function deterministicNode(id: string, allowedStateMutations: string[]) {
  return {
    id,
    kind: 'deterministic' as const,
    purpose: id.replaceAll('_', ' '),
    inputSchema: anySchema,
    outputSchema: anySchema,
    allowedStateMutations,
    repeatable: id.startsWith('assess_') || id.startsWith('apply_') || id.startsWith('revise_'),
    retryPolicy: noRetry(),
    timeoutPolicy: fastTimeout(),
    failureBehavior: 'fail_graph' as const,
  };
}

function modelNode(id: string, capabilityId: string, allowedStateMutations: string[]) {
  return {
    id,
    kind: 'model' as const,
    capabilityId,
    purpose: id.replaceAll('_', ' '),
    inputSchema: anySchema,
    outputSchema: anySchema,
    allowedStateMutations,
    repeatable: id.startsWith('revise_'),
    retryPolicy: noRetry(),
    timeoutPolicy: fastTimeout(),
    budgetPolicy: { maxTokens: 2_000, maxCost: 0, currency: 'USD', warningRatio: 0.8, onExceeded: 'fail_graph' as const },
    modelPolicy: {
      minimumCapabilities: ['structured_output'],
      minimumReasoningLevel: 'economy' as const,
      maximumCostMicros: '0',
      structuredOutputSchemaId: 'impulso.editorial.script.v1',
      fallbackPolicy: 'disabled' as const,
    },
    failureBehavior: 'fail_graph' as const,
  };
}

function toolNode(id: string, capabilityId: string, allowedStateMutations: string[]) {
  return {
    id,
    kind: 'tool' as const,
    capabilityId,
    purpose: id.replaceAll('_', ' '),
    inputSchema: anySchema,
    outputSchema: anySchema,
    allowedStateMutations,
    idempotencyKeyPath: '/idempotencyKey',
    retryPolicy: noRetry(),
    timeoutPolicy: fastTimeout(),
    failureBehavior: 'fail_graph' as const,
  };
}

function reviewNode(
  id: string,
  reviewGateId: string,
  reviewActions: Array<'approve' | 'reject' | 'request_revision' | 'cancel' | 'edit_and_approve'>,
  resumeOnActions: Array<'approve' | 'request_revision' | 'edit_and_approve'>,
  requiredReviewRole: string,
) {
  return {
    id,
    kind: 'human_review' as const,
    purpose: id.replaceAll('_', ' '),
    inputSchema: anySchema,
    outputSchema: anySchema,
    allowedStateMutations: [],
    reviewGateId,
    reviewActions,
    requiredReviewRole,
    allowedReviewRoles: [requiredReviewRole],
    resumeOnActions,
    repeatable: true,
    retryPolicy: noRetry(),
    timeoutPolicy: { timeoutMs: 604_800_000, onTimeout: 'suspend' as const },
    failureBehavior: 'suspend' as const,
  };
}

function noRetry() {
  return { maxAttempts: 0, initialBackoffMs: 0 };
}

function fastTimeout() {
  return { timeoutMs: 5_000, onTimeout: 'fail_graph' as const };
}

function edge(id: string, from: string, to: string) {
  return { id, from, to };
}

function conditionalEdge(id: string, from: string, to: string, path: string, value: string, order: number) {
  return {
    id,
    from,
    to,
    order,
    condition: { source: 'output' as const, path, operator: 'equals' as const, value },
  };
}
