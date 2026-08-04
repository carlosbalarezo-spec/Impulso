import type { ExecutionEvent, GraphCheckpoint } from '../types';
import type { CheckpointStore, EventStore } from '../stores';
import { GraphPersistenceRepository } from './repository';

export class PersistentEventStore implements EventStore {
  constructor(private readonly repository: GraphPersistenceRepository) {}

  append(event: ExecutionEvent): void {
    this.repository.appendEvent(event);
  }

  list(graphRunId: string): ExecutionEvent[] {
    return this.repository.listEvents(graphRunId);
  }

  lastSequence(graphRunId: string): number {
    return this.repository.lastSequence(graphRunId);
  }

  clear(): void {
    throw new Error('PersistentEventStore does not support clear; use retention/archive policy instead');
  }
}

export class PersistentCheckpointStore implements CheckpointStore {
  constructor(private readonly repository: GraphPersistenceRepository) {}

  save(checkpoint: GraphCheckpoint): void {
    this.repository.saveCheckpoint(checkpoint);
  }

  latest(graphRunId: string): GraphCheckpoint | undefined {
    return this.repository.latestCheckpoint(graphRunId);
  }

  list(graphRunId: string): GraphCheckpoint[] {
    return this.repository.listCheckpoints(graphRunId);
  }

  clear(): void {
    throw new Error('PersistentCheckpointStore does not support clear; use retention/archive policy instead');
  }
}
