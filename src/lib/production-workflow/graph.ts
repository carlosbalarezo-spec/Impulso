import { CapabilityRegistry, compileGraph, type GraphDefinition, type KernelValueSchema } from '../graph-kernel';
import { PRODUCTION_GRAPH_ID, PRODUCTION_GRAPH_VERSION } from './types';

const anySchema: KernelValueSchema = { kind: 'any' };
const stringSchema: KernelValueSchema = { kind: 'string' };

export const PRODUCTION_INITIAL_STATE_SUFFIX = {
  phase: 'initializing', packageId: '', mediaOutputId: '', qaReportId: '', approvedMediaVersionId: '',
} as const;

export function createProductionGraphDefinition(): GraphDefinition {
  return {
    id: PRODUCTION_GRAPH_ID,
    version: PRODUCTION_GRAPH_VERSION,
    purpose: 'Build, validate and human-approve a traceable production package from one immutable approved ScriptVersion.',
    inputSchema: { kind: 'object', additionalProperties: true, required: ['tenantId', 'userId', 'profileId', 'graphRunId', 'scriptVersionId', 'scriptImmutableHash'], properties: { tenantId: stringSchema, userId: stringSchema, profileId: stringSchema, graphRunId: stringSchema, scriptVersionId: stringSchema, scriptImmutableHash: stringSchema } },
    stateSchema: { kind: 'object', additionalProperties: false, required: ['tenantId', 'userId', 'profileId', 'graphRunId', 'scriptVersionId', 'scriptImmutableHash', 'phase', 'packageId', 'mediaOutputId', 'qaReportId', 'approvedMediaVersionId'], properties: { tenantId: stringSchema, userId: stringSchema, profileId: stringSchema, graphRunId: stringSchema, scriptVersionId: stringSchema, scriptImmutableHash: stringSchema, phase: stringSchema, packageId: stringSchema, mediaOutputId: stringSchema, qaReportId: stringSchema, approvedMediaVersionId: stringSchema } },
    outputSchema: anySchema,
    allowCycles: true,
    retryPolicy: { maxAttempts: 0, initialBackoffMs: 0 },
    timeoutPolicy: { timeoutMs: 5_000, onTimeout: 'fail_graph' },
    budgetPolicy: { maxTokens: 0, maxCost: 0, currency: 'USD', warningRatio: 0.8, onExceeded: 'fail_graph' },
    nodes: [
      toolNode('build_production_package', 'production_package_writer', ['/phase', '/packageId']),
      reviewNode('production_plan_review', 'production_plan_approval_gate', ['approve', 'reject', 'cancel'], ['approve'], 'production_reviewer'),
      reviewNode('media_submission_review', 'media_validation_gate', ['edit_and_approve', 'reject', 'cancel'], ['edit_and_approve'], 'production_operator'),
      deterministicNode('validate_media', ['/phase', '/mediaOutputId', '/qaReportId']),
      reviewNode('final_media_review', 'final_media_approval_gate', ['approve', 'reject', 'cancel'], ['approve'], 'production_reviewer'),
      toolNode('persist_approved_media_version', 'approved_media_writer', ['/phase', '/approvedMediaVersionId']),
      { id: 'complete', kind: 'terminal', purpose: 'Complete only after immutable approved media persistence.', inputSchema: anySchema, outputSchema: anySchema, allowedStateMutations: [], retryPolicy: { maxAttempts: 0, initialBackoffMs: 0 }, timeoutPolicy: { timeoutMs: 5_000, onTimeout: 'fail_graph' }, failureBehavior: 'fail_graph' },
    ],
    edges: [
      edge('package_to_plan_review', 'build_production_package', 'production_plan_review'),
      conditional('plan_to_media', 'production_plan_review', 'media_submission_review', '/payload/route', 'await_media'),
      conditional('media_to_validation', 'media_submission_review', 'validate_media', '/payload/route', 'validate_media'),
      conditional('qa_pass_to_final', 'validate_media', 'final_media_review', '/route', 'final_review', 1),
      conditional('qa_fail_to_media', 'validate_media', 'media_submission_review', '/route', 'resubmit_media', 2),
      conditional('final_to_persist', 'final_media_review', 'persist_approved_media_version', '/payload/route', 'persist_approved_media'),
      edge('persist_to_complete', 'persist_approved_media_version', 'complete'),
    ],
    entryNodeId: 'build_production_package', terminalNodeIds: ['complete'],
  };
}

export function compileProductionGraph() { return compileGraph(createProductionGraphDefinition(), createProductionCapabilityRegistry()); }

function createProductionCapabilityRegistry(): CapabilityRegistry {
  const registry = new CapabilityRegistry();
  registry.register({ id: 'production_package_writer', kind: 'tool', purpose: 'Persist a script-bound production package.', allowedNodeKinds: ['tool'], allowedTools: ['production_repository'], sideEffecting: true, requiresIdempotencyKey: true });
  registry.register({ id: 'approved_media_writer', kind: 'tool', purpose: 'Persist a checksum-bound approved media version.', allowedNodeKinds: ['tool'], allowedTools: ['production_repository'], sideEffecting: true, requiresIdempotencyKey: true });
  return registry;
}

function toolNode(id: string, capabilityId: string, mutations: string[]) { return { id, kind: 'tool' as const, capabilityId, purpose: id.replaceAll('_', ' '), inputSchema: anySchema, outputSchema: anySchema, allowedStateMutations: mutations, idempotencyKeyPath: '/idempotencyKey', retryPolicy: { maxAttempts: 0, initialBackoffMs: 0 }, timeoutPolicy: { timeoutMs: 5_000, onTimeout: 'fail_graph' as const }, failureBehavior: 'fail_graph' as const }; }
function deterministicNode(id: string, mutations: string[]) { return { id, kind: 'deterministic' as const, purpose: id.replaceAll('_', ' '), inputSchema: anySchema, outputSchema: anySchema, allowedStateMutations: mutations, repeatable: true, retryPolicy: { maxAttempts: 0, initialBackoffMs: 0 }, timeoutPolicy: { timeoutMs: 5_000, onTimeout: 'fail_graph' as const }, failureBehavior: 'fail_graph' as const }; }
function reviewNode(id: string, reviewGateId: string, reviewActions: Array<'approve' | 'reject' | 'cancel' | 'edit_and_approve'>, resumeOnActions: Array<'approve' | 'edit_and_approve'>, requiredReviewRole: string) { return { id, kind: 'human_review' as const, purpose: id.replaceAll('_', ' '), inputSchema: anySchema, outputSchema: anySchema, allowedStateMutations: [], reviewGateId, reviewActions, requiredReviewRole, allowedReviewRoles: [requiredReviewRole], resumeOnActions, repeatable: true, retryPolicy: { maxAttempts: 0, initialBackoffMs: 0 }, timeoutPolicy: { timeoutMs: 604_800_000, onTimeout: 'suspend' as const }, failureBehavior: 'suspend' as const }; }
function edge(id: string, from: string, to: string) { return { id, from, to }; }
function conditional(id: string, from: string, to: string, path: string, value: string, order?: number) { return { id, from, to, order, condition: { source: 'output' as const, path, operator: 'equals' as const, value } }; }
