import type {
  ExecutionEvent,
  GraphCheckpoint,
  JsonObject,
  JsonValue,
} from './types';
import { GraphKernelError } from './types';
import { cloneJson } from './validation';

export interface EventStore {
  append(event: ExecutionEvent): void;
  list(graphRunId: string): ExecutionEvent[];
  lastSequence(graphRunId: string): number;
  clear(): void;
}

export class InMemoryEventStore implements EventStore {
  private readonly eventsByRun = new Map<string, ExecutionEvent[]>();
  private readonly eventIds = new Set<string>();
  private readonly sideEffectKeysByRun = new Map<string, Set<string>>();
  private readonly completionKeysByRun = new Map<string, Set<string>>();

  append(event: ExecutionEvent): void {
    if (this.eventIds.has(event.id)) {
      throw new GraphKernelError('DUPLICATE_EVENT', `Duplicate event ID: ${event.id}`);
    }

    const events = this.eventsByRun.get(event.graphRunId) ?? [];
    const expectedSequence = events.length + 1;
    if (event.sequence !== expectedSequence) {
      throw new GraphKernelError(
        'EVENT_SEQUENCE_GAP',
        `Expected sequence ${expectedSequence} for ${event.graphRunId}, got ${event.sequence}`,
      );
    }

    if (event.type === 'side_effect_recorded') {
      const key = readString(event.payload, 'key');
      const keys = this.sideEffectKeysByRun.get(event.graphRunId) ?? new Set<string>();
      if (keys.has(key)) {
        throw new GraphKernelError('DUPLICATE_SIDE_EFFECT', `Duplicate side effect key: ${key}`);
      }
      keys.add(key);
      this.sideEffectKeysByRun.set(event.graphRunId, keys);
    }

    if (event.type === 'node_completed') {
      if (!event.nodeId) {
        throw new GraphKernelError('INVALID_EVENT_PAYLOAD', 'node_completed requires nodeId');
      }
      const completionKey = event.nodeRunId ?? event.nodeId;
      const keys = this.completionKeysByRun.get(event.graphRunId) ?? new Set<string>();
      if (keys.has(completionKey)) {
        throw new GraphKernelError('DUPLICATE_COMPLETION', `Duplicate completion for node run ${completionKey}`);
      }
      keys.add(completionKey);
      this.completionKeysByRun.set(event.graphRunId, keys);
    }

    this.eventIds.add(event.id);
    events.push(cloneJson(event));
    this.eventsByRun.set(event.graphRunId, events);
  }

  list(graphRunId: string): ExecutionEvent[] {
    return cloneJson(this.eventsByRun.get(graphRunId) ?? []);
  }

  lastSequence(graphRunId: string): number {
    return this.eventsByRun.get(graphRunId)?.length ?? 0;
  }

  clear(): void {
    this.eventsByRun.clear();
    this.eventIds.clear();
    this.sideEffectKeysByRun.clear();
    this.completionKeysByRun.clear();
  }
}

export interface CheckpointStore {
  save(checkpoint: GraphCheckpoint): void;
  latest(graphRunId: string): GraphCheckpoint | undefined;
  list(graphRunId: string): GraphCheckpoint[];
  clear(): void;
}

export class InMemoryCheckpointStore implements CheckpointStore {
  private readonly checkpointsByRun = new Map<string, GraphCheckpoint[]>();

  save(checkpoint: GraphCheckpoint): void {
    validateCheckpointShape(checkpoint);
    const checkpoints = this.checkpointsByRun.get(checkpoint.graphRunId) ?? [];
    checkpoints.push(cloneJson(checkpoint));
    this.checkpointsByRun.set(checkpoint.graphRunId, checkpoints);
  }

  latest(graphRunId: string): GraphCheckpoint | undefined {
    const checkpoints = this.checkpointsByRun.get(graphRunId) ?? [];
    const checkpoint = checkpoints[checkpoints.length - 1];
    return checkpoint ? cloneJson(checkpoint) : undefined;
  }

  list(graphRunId: string): GraphCheckpoint[] {
    return cloneJson(this.checkpointsByRun.get(graphRunId) ?? []);
  }

  clear(): void {
    this.checkpointsByRun.clear();
  }
}

export function checkpointToJson(checkpoint: GraphCheckpoint): JsonObject {
  return cloneJson(checkpoint) as unknown as JsonObject;
}

export function outputMapToRecord(map: ReadonlyMap<string, JsonValue>): Record<string, JsonValue> {
  const record: Record<string, JsonValue> = {};
  for (const [key, value] of map.entries()) record[key] = cloneJson(value);
  return record;
}

function readString(payload: JsonObject, key: string): string {
  const value = payload[key];
  if (typeof value !== 'string') {
    throw new GraphKernelError('INVALID_EVENT_PAYLOAD', `${key} must be a string`);
  }
  return value;
}

function validateCheckpointShape(checkpoint: GraphCheckpoint): void {
  if (!checkpoint.id?.trim() || !checkpoint.graphRunId?.trim() || !checkpoint.graphId?.trim()) {
    throw new GraphKernelError('CORRUPTED_CHECKPOINT', 'Checkpoint identity fields are required');
  }
  if (!Number.isInteger(checkpoint.sequence) || checkpoint.sequence < 0) {
    throw new GraphKernelError('CORRUPTED_CHECKPOINT', 'Checkpoint sequence is invalid');
  }
  if (
    !checkpoint.state ||
    typeof checkpoint.state.schemaVersion !== 'string' ||
    !Number.isInteger(checkpoint.state.revision) ||
    typeof checkpoint.state.data !== 'object' ||
    checkpoint.state.data === null ||
    Array.isArray(checkpoint.state.data)
  ) {
    throw new GraphKernelError('CORRUPTED_CHECKPOINT', 'Checkpoint state is invalid');
  }
  if (
    !Array.isArray(checkpoint.completedNodeIds) ||
    !Array.isArray(checkpoint.pendingReviews) ||
    !Array.isArray(checkpoint.reviewDecisions) ||
    !Array.isArray(checkpoint.sideEffectKeys) ||
    (checkpoint.consumedReviewTaskIds !== undefined && !Array.isArray(checkpoint.consumedReviewTaskIds))
  ) {
    throw new GraphKernelError('CORRUPTED_CHECKPOINT', 'Checkpoint arrays are invalid');
  }
}
