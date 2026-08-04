import type {
  ExecutionEvent,
  GraphCheckpoint,
  GraphDefinition,
  GraphRunStatus,
  GraphState,
  JsonObject,
  JsonValue,
  ReviewTask,
} from '../types';

export const PHASE2_SCHEMA_VERSION = 1;

export type PersistentNodeRunStatus =
  | 'cancelled'
  | 'completed'
  | 'failed'
  | 'running'
  | 'scheduled'
  | 'suspended';

export interface PersistenceConfig {
  filePath: string;
  now?: () => string;
}

export interface PageRequest {
  limit: number;
  cursor?: string;
}

export interface Page<T> {
  items: T[];
  nextCursor?: string;
}

export interface MigrationRecord {
  id: string;
  version: number;
  checksum: string;
  appliedAt: string;
}

export interface SchemaInfo {
  schemaVersion: number;
  migrations: MigrationRecord[];
}

export interface PersistentGraphDefinitionRecord {
  tenantId: string;
  graphId: string;
  graphVersion: string;
  definition: GraphDefinition;
  definitionHash: string;
  createdAt: string;
}

export interface PersistentGraphRunRecord {
  tenantId: string;
  profileId: string;
  graphRunId: string;
  graphId: string;
  graphVersion: string;
  status: GraphRunStatus;
  revision: number;
  stateRevision: number;
  currentState?: GraphState;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
  terminalAt?: string;
}

export interface PersistentNodeRunRecord {
  tenantId: string;
  graphRunId: string;
  graphId: string;
  graphVersion: string;
  nodeRunId: string;
  nodeId: string;
  attempt: number;
  status: PersistentNodeRunStatus;
  correlationId: string;
  causationId?: string;
  startedAt?: string;
  completedAt?: string;
  failedAt?: string;
  suspendedAt?: string;
  failureCode?: string;
  failureMessage?: string;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersistentEventRecord extends ExecutionEvent {
  tenantId: string;
  profileId: string;
  graphVersion: string;
  nodeRunId?: string;
}

export interface PersistentCheckpointRecord extends GraphCheckpoint {
  tenantId: string;
  profileId: string;
  graphVersion: string;
}

export interface PersistentReviewTaskRecord extends ReviewTask {
  tenantId: string;
  profileId: string;
  graphId: string;
  graphVersion: string;
  correlationId: string;
  causationId?: string;
  resolvedBy?: string;
  resolvedRole?: string;
}

export type IdempotencyRecordStatus = 'acquired' | 'completed';

export interface PersistentIdempotencyRecord {
  tenantId: string;
  key: string;
  graphRunId: string;
  payloadHash: string;
  status: IdempotencyRecordStatus;
  sideEffectKey?: string;
  createdAt: string;
  completedAt?: string;
}

export interface PersistentCallRecord {
  tenantId: string;
  profileId: string;
  graphRunId: string;
  graphId: string;
  graphVersion: string;
  nodeRunId?: string;
  callId: string;
  kind: 'model' | 'tool';
  provider: string;
  tokenUsage: number;
  costMicros: string;
  currency: string;
  correlationId: string;
  causationId?: string;
  createdAt: string;
}

export interface PersistentUsageRecord {
  tenantId: string;
  profileId: string;
  graphRunId: string;
  graphId: string;
  graphVersion: string;
  nodeRunId?: string;
  tokens: number;
  costMicros: string;
  currency: string;
  reason: 'budget_exceeded' | 'budget_warning' | 'node_completed' | 'manual_adjustment';
  createdAt: string;
}

export interface StructuredLogRecord {
  level: 'debug' | 'error' | 'info' | 'warn';
  message: string;
  graphRunId?: string;
  graphId?: string;
  graphVersion?: string;
  nodeRunId?: string;
  correlationId?: string;
  causationId?: string;
  eventSequence?: number;
  timestamp: string;
  attributes: JsonObject;
}

export interface TraceSpanRecord {
  spanId: string;
  traceId: string;
  parentSpanId?: string;
  name: string;
  startedAt: string;
  endedAt?: string;
  status: 'error' | 'ok' | 'unset';
  attributes: JsonObject;
}

export interface PersistentDatabaseDocument {
  schemaVersion: number;
  migrations: MigrationRecord[];
  graphDefinitions: PersistentGraphDefinitionRecord[];
  graphRuns: PersistentGraphRunRecord[];
  nodeRuns: PersistentNodeRunRecord[];
  events: PersistentEventRecord[];
  checkpoints: PersistentCheckpointRecord[];
  reviewTasks: PersistentReviewTaskRecord[];
  idempotencyRecords: PersistentIdempotencyRecord[];
  modelCalls: PersistentCallRecord[];
  toolCalls: PersistentCallRecord[];
  usageRecords: PersistentUsageRecord[];
  logs: StructuredLogRecord[];
  spans: TraceSpanRecord[];
  archivedRunIds: string[];
}

export interface CreateGraphRunInput {
  tenantId: string;
  profileId: string;
  graphRunId: string;
  graphId: string;
  graphVersion: string;
  initialState?: GraphState;
  correlationId?: string;
  createdAt?: string;
}

export interface IdempotencyAcquireResult {
  acquired: boolean;
  record: PersistentIdempotencyRecord;
}

export interface UsageSummary {
  graphRunId: string;
  tokens: number;
  costMicros: string;
  currency: string;
}

export interface GraphRunQuery {
  status?: GraphRunStatus;
  graphId?: string;
  graphVersion?: string;
  tenantId?: string;
}

export interface OperationalTimelineItem {
  sequence: number;
  type: string;
  nodeId?: string;
  nodeRunId?: string;
  correlationId: string;
  causationId?: string;
  occurredAt: string;
  payload: JsonValue;
}
