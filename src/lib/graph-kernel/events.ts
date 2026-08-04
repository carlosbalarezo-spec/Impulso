import type { ExecutionEvent, ExecutionEventType, JsonObject } from './types';
import { GraphKernelError } from './types';
import { cloneJson, isJsonObject, isJsonValue } from './validation';

const EVENT_TYPES = new Set<ExecutionEventType>([
  'budget_exceeded',
  'budget_warning',
  'checkpoint_created',
  'checkpoint_restored',
  'graph_run_cancelled',
  'graph_run_completed',
  'graph_run_created',
  'graph_run_failed',
  'graph_run_resumed',
  'graph_run_started',
  'graph_run_suspended',
  'model_call_completed',
  'node_completed',
  'node_failed',
  'node_retry_scheduled',
  'node_scheduled',
  'node_started',
  'policy_decision',
  'review_task_created',
  'review_task_resolved',
  'side_effect_recorded',
  'state_patch_applied',
  'tool_call_completed',
  'trace_recorded',
]);

export interface EventDraft {
  graphRunId: string;
  graphId: string;
  graphVersion?: string;
  type: ExecutionEventType;
  sequence: number;
  occurredAt: string;
  id?: string;
  correlationId?: string;
  causationId?: string;
  nodeId?: string;
  nodeRunId?: string;
  attempt?: number;
  payload?: JsonObject;
}

export function createExecutionEvent(draft: EventDraft): ExecutionEvent {
  const payload = draft.payload ? cloneJson(draft.payload) : {};
  const event: ExecutionEvent = {
    id: draft.id ?? `${draft.graphRunId}:${String(draft.sequence).padStart(6, '0')}:${draft.type}`,
    graphRunId: draft.graphRunId,
    graphId: draft.graphId,
    graphVersion: draft.graphVersion ?? 'unknown',
    correlationId: draft.correlationId ?? draft.graphRunId,
    type: draft.type,
    sequence: draft.sequence,
    occurredAt: draft.occurredAt,
    payload,
  };

  if (draft.nodeId !== undefined) event.nodeId = draft.nodeId;
  if (draft.nodeRunId !== undefined) event.nodeRunId = draft.nodeRunId;
  if (draft.causationId !== undefined) event.causationId = draft.causationId;
  if (draft.attempt !== undefined) event.attempt = draft.attempt;
  validateExecutionEvent(event);
  return event;
}

export function validateExecutionEvent(event: ExecutionEvent): void {
  if (!event.id.trim()) throw new GraphKernelError('INVALID_EVENT', 'Event ID is required');
  if (!event.graphRunId.trim()) throw new GraphKernelError('INVALID_EVENT', 'Graph run ID is required');
  if (!event.graphId.trim()) throw new GraphKernelError('INVALID_EVENT', 'Graph ID is required');
  if (!event.graphVersion.trim()) throw new GraphKernelError('INVALID_EVENT', 'Graph version is required');
  if (!event.correlationId.trim()) throw new GraphKernelError('INVALID_EVENT', 'Event correlation ID is required');
  if (!EVENT_TYPES.has(event.type)) throw new GraphKernelError('INVALID_EVENT', `Unsupported event type: ${event.type}`);
  if (!Number.isInteger(event.sequence) || event.sequence < 1) {
    throw new GraphKernelError('INVALID_EVENT', 'Event sequence must be a positive integer');
  }
  if (!event.occurredAt.trim()) throw new GraphKernelError('INVALID_EVENT', 'Event timestamp is required');
  if (!isJsonObject(event.payload) || !isJsonValue(event.payload)) {
    throw new GraphKernelError('INVALID_EVENT', 'Event payload must be a JSON object');
  }
}

export function payloadOf(entries: Record<string, unknown>): JsonObject {
  const payload: JsonObject = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value === undefined) continue;
    if (!isJsonValue(value)) {
      throw new GraphKernelError('NON_JSON_PAYLOAD', `Payload field ${key} must be JSON serializable`);
    }
    payload[key] = cloneJson(value);
  }
  return payload;
}
