import type {
  ExecutionEvent,
  GraphRunStatus,
  JsonObject,
  ReviewTask,
} from './types';
import { cloneJson, isJsonObject } from './validation';

export interface GraphRunProjection {
  graphRunId: string;
  graphId: string;
  status: GraphRunStatus;
  activeNodeIds: string[];
  completedNodeIds: string[];
  pendingNodeIds: string[];
  failedNodeIds: string[];
  retryCountByNodeId: Record<string, number>;
  pendingReviews: ReviewTask[];
  budget: {
    tokens: number;
    cost: number;
    warnings: string[];
    exceeded: boolean;
  };
  sideEffectKeys: string[];
  policyDecisions: JsonObject[];
  traces: JsonObject[];
  checkpointSequences: number[];
  timeline: Array<{
    sequence: number;
    type: string;
    nodeId?: string;
    occurredAt: string;
  }>;
}

export function projectGraphRun(events: ExecutionEvent[]): GraphRunProjection {
  const sorted = [...events].sort((left, right) => left.sequence - right.sequence);
  const first = sorted[0];
  const completedNodeIds = new Set<string>();
  const failedNodeIds = new Set<string>();
  const activeNodeIds = new Set<string>();
  const pendingNodeIds = new Set<string>();
  const retryCountByNodeId: Record<string, number> = {};
  const pendingReviews = new Map<string, ReviewTask>();
  const sideEffectKeys = new Set<string>();
  const policyDecisions: JsonObject[] = [];
  const traces: JsonObject[] = [];
  const checkpointSequences: number[] = [];
  let status: GraphRunStatus = 'created';
  let tokens = 0;
  let cost = 0;
  let exceeded = false;
  const warnings = new Set<string>();

  for (const event of sorted) {
    if (event.type === 'graph_run_started') status = 'running';
    if (event.type === 'graph_run_suspended') status = 'suspended';
    if (event.type === 'graph_run_resumed') status = 'running';
    if (event.type === 'graph_run_completed') status = 'completed';
    if (event.type === 'graph_run_failed') status = 'failed';
    if (event.type === 'graph_run_cancelled') status = 'cancelled';

    if (event.type === 'node_scheduled' && event.nodeId) pendingNodeIds.add(event.nodeId);
    if (event.type === 'node_started' && event.nodeId) {
      pendingNodeIds.delete(event.nodeId);
      activeNodeIds.add(event.nodeId);
    }
    if (event.type === 'node_completed' && event.nodeId) {
      activeNodeIds.delete(event.nodeId);
      pendingNodeIds.delete(event.nodeId);
      completedNodeIds.add(event.nodeId);
    }
    if (event.type === 'node_failed' && event.nodeId) {
      activeNodeIds.delete(event.nodeId);
      pendingNodeIds.delete(event.nodeId);
      failedNodeIds.add(event.nodeId);
    }
    if (event.type === 'node_retry_scheduled' && event.nodeId) {
      retryCountByNodeId[event.nodeId] = (retryCountByNodeId[event.nodeId] ?? 0) + 1;
    }
    if (event.type === 'review_task_created') {
      const task = taskFromPayload(event.payload.task);
      if (task) pendingReviews.set(task.id, task);
    }
    if (event.type === 'review_task_resolved') {
      const task = taskFromPayload(event.payload.task);
      if (task) pendingReviews.delete(task.id);
    }
    if (event.type === 'side_effect_recorded' && typeof event.payload.key === 'string') {
      sideEffectKeys.add(event.payload.key);
    }
    if (event.type === 'policy_decision') policyDecisions.push(cloneJson(event.payload));
    if (event.type === 'trace_recorded') traces.push(cloneJson(event.payload));
    if (event.type === 'checkpoint_created') checkpointSequences.push(event.sequence);
    if (event.type === 'budget_warning' && typeof event.payload.dimension === 'string') {
      warnings.add(event.payload.dimension);
    }
    if (event.type === 'budget_exceeded') exceeded = true;
    if (event.type === 'node_completed') {
      if (typeof event.payload.tokenUsage === 'number') tokens += event.payload.tokenUsage;
      if (typeof event.payload.cost === 'number') cost += event.payload.cost;
    }
  }

  return {
    graphRunId: first?.graphRunId ?? '',
    graphId: first?.graphId ?? '',
    status,
    activeNodeIds: [...activeNodeIds].sort(),
    completedNodeIds: [...completedNodeIds].sort(),
    pendingNodeIds: [...pendingNodeIds].sort(),
    failedNodeIds: [...failedNodeIds].sort(),
    retryCountByNodeId,
    pendingReviews: [...pendingReviews.values()].map((task) => cloneJson(task)),
    budget: {
      tokens,
      cost,
      warnings: [...warnings].sort(),
      exceeded,
    },
    sideEffectKeys: [...sideEffectKeys].sort(),
    policyDecisions,
    traces,
    checkpointSequences,
    timeline: sorted.map((event) => ({
      sequence: event.sequence,
      type: event.type,
      nodeId: event.nodeId,
      occurredAt: event.occurredAt,
    })),
  };
}

function taskFromPayload(value: unknown): ReviewTask | undefined {
  if (!isJsonObject(value)) return undefined;
  if (
    typeof value.id !== 'string' ||
    typeof value.graphRunId !== 'string' ||
    typeof value.nodeId !== 'string' ||
    typeof value.gateId !== 'string' ||
    typeof value.status !== 'string' ||
    !Array.isArray(value.availableActions) ||
    !isJsonObject(value.payload) ||
    typeof value.createdAt !== 'string'
  ) {
    return undefined;
  }

  return {
    id: value.id,
    graphRunId: value.graphRunId,
    nodeId: value.nodeId,
    nodeRunId: typeof value.nodeRunId === 'string' ? value.nodeRunId : undefined,
    executionOrdinal: typeof value.executionOrdinal === 'number' ? value.executionOrdinal : undefined,
    gateId: value.gateId,
    status: value.status as ReviewTask['status'],
    availableActions: value.availableActions as ReviewTask['availableActions'],
    requiredRole: typeof value.requiredRole === 'string' ? value.requiredRole : undefined,
    payload: value.payload,
    createdAt: value.createdAt,
    resolvedAt: typeof value.resolvedAt === 'string' ? value.resolvedAt : undefined,
  };
}
