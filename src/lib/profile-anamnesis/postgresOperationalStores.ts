import crypto from 'crypto';
import {
  GraphKernelError,
  InMemoryCheckpointStore,
  InMemoryEventStore,
  cloneJson,
  isJsonObject,
  type CheckpointStore,
  type EventStore,
  type ExecutionEvent,
  type GraphCheckpoint,
  type GraphDefinition,
  type GraphRunSnapshot,
  type JsonObject,
} from '../graph-kernel';
import { numberCostToMicros } from '../graph-kernel/persistence/decimal';
import type { PostgresTransaction, PostgresTransactionProvider } from './postgresDocumentStore';
import type { ProfileAnamnesisOperationalTelemetry } from './operationalTelemetry';
import { StructuredProfileAnamnesisTelemetry } from './operationalTelemetry';

interface GraphRunRow {
  tenant_id: string;
  profile_id: string;
  graph_id: string;
  graph_version: string;
  revision: number;
}

interface EventRow {
  event_id: string;
  graph_run_id: string;
  graph_id: string;
  graph_version: string;
  correlation_id: string;
  causation_id: string | null;
  event_type: ExecutionEvent['type'];
  sequence: number;
  occurred_at: Date | string;
  node_id: string | null;
  node_run_id: string | null;
  attempt: number | null;
  payload_json: JsonObject | string;
}

interface CheckpointRow {
  checkpoint_json: GraphCheckpoint | string;
}

export class PostgresBufferedEventStore implements EventStore {
  private readonly delegate = new InMemoryEventStore();

  append(event: ExecutionEvent): void { this.delegate.append(event); }
  list(graphRunId: string): ExecutionEvent[] { return this.delegate.list(graphRunId); }
  lastSequence(graphRunId: string): number { return this.delegate.lastSequence(graphRunId); }
  clear(): void { throw new Error('PostgreSQL event storage cannot be cleared'); }

  hydrate(events: ExecutionEvent[]): void {
    for (const event of events) this.delegate.append(event);
  }
}

export class PostgresBufferedCheckpointStore implements CheckpointStore {
  private readonly delegate = new InMemoryCheckpointStore();

  save(checkpoint: GraphCheckpoint): void { this.delegate.save(checkpoint); }
  latest(graphRunId: string): GraphCheckpoint | undefined { return this.delegate.latest(graphRunId); }
  list(graphRunId: string): GraphCheckpoint[] { return this.delegate.list(graphRunId); }
  clear(): void { throw new Error('PostgreSQL checkpoint storage cannot be cleared'); }

  hydrate(checkpoints: GraphCheckpoint[]): void {
    for (const checkpoint of checkpoints) this.delegate.save(checkpoint);
  }
}

export interface OperationalRunCommit {
  tenantId: string;
  profileId: string;
  definition: GraphDefinition;
  snapshot: GraphRunSnapshot;
}

export interface ProfileAnamnesisOperationalPersistence {
  readonly events: EventStore;
  readonly checkpoints: CheckpointStore;
  hydrateRun(tenantId: string, profileId: string, graphRunId: string): Promise<void>;
  commitRun(input: OperationalRunCommit): Promise<void>;
}

export class PostgresProfileAnamnesisOperationalPersistence
implements ProfileAnamnesisOperationalPersistence {
  readonly events = new PostgresBufferedEventStore();
  readonly checkpoints = new PostgresBufferedCheckpointStore();
  private readonly hydratedRunIds = new Set<string>();
  private readonly revisions = new Map<string, number>();

  constructor(
    private readonly database: PostgresTransactionProvider,
    private readonly telemetry: ProfileAnamnesisOperationalTelemetry = new StructuredProfileAnamnesisTelemetry(),
  ) {}

  async hydrateRun(tenantId: string, profileId: string, graphRunId: string): Promise<void> {
    if (this.hydratedRunIds.has(graphRunId)) return;
    const started = Date.now();
    try {
      const runResult = await this.database.query<GraphRunRow>(
        `SELECT tenant_id, profile_id, graph_id, graph_version, revision
         FROM graph_runs WHERE graph_run_id = $1`,
        [graphRunId],
      );
      const run = runResult.rows[0];
      if (!run) {
        this.hydratedRunIds.add(graphRunId);
        this.telemetry.databaseOperation({ operation: 'hydrate_run', outcome: 'ok', durationMs: Date.now() - started, tenantId, graphRunId, count: 0 });
        return;
      }
      assertRunScope(run, tenantId, profileId);
      const [events, checkpoints] = await Promise.all([
        this.database.query<EventRow>(
          `SELECT event_id, graph_run_id, graph_id, graph_version, correlation_id,
                  causation_id, event_type, sequence, occurred_at, node_id,
                  node_run_id, attempt, payload_json
           FROM execution_events
           WHERE graph_run_id = $1 AND tenant_id = $2
           ORDER BY sequence`,
          [graphRunId, tenantId],
        ),
        this.database.query<CheckpointRow>(
          `SELECT checkpoint_json FROM checkpoints
           WHERE graph_run_id = $1 AND tenant_id = $2
           ORDER BY event_sequence`,
          [graphRunId, tenantId],
        ),
      ]);
      this.events.hydrate(events.rows.map(eventFromRow));
      this.checkpoints.hydrate(checkpoints.rows.map((row) => checkpointFromJson(row.checkpoint_json)));
      this.revisions.set(graphRunId, Number(run.revision));
      this.hydratedRunIds.add(graphRunId);
      this.telemetry.databaseOperation({ operation: 'hydrate_run', outcome: 'ok', durationMs: Date.now() - started, tenantId, graphRunId, count: events.rowCount });
    } catch (error) {
      this.telemetry.databaseOperation({ operation: 'hydrate_run', outcome: 'error', durationMs: Date.now() - started, tenantId, graphRunId, errorCode: errorCode(error) });
      throw error;
    }
  }

  async commitRun(input: OperationalRunCommit): Promise<void> {
    const started = Date.now();
    const graphRunId = input.snapshot.graphRunId;
    try {
      const nextRevision = await this.database.transaction(async (transaction) => {
        await registerDefinition(transaction, input.tenantId, input.definition);
        const currentRevision = await lockOrCreateRun(transaction, input, this.revisions.get(graphRunId));
        const events = this.events.list(graphRunId);
        const checkpoints = this.checkpoints.list(graphRunId);
        await persistEvents(transaction, input, events);
        await persistCheckpoints(transaction, input, checkpoints);
        await updateRun(transaction, input, currentRevision);
        return currentRevision + 1;
      });
      this.revisions.set(graphRunId, nextRevision);
      this.hydratedRunIds.add(graphRunId);
      this.telemetry.databaseOperation({ operation: 'commit_run', outcome: 'ok', durationMs: Date.now() - started, tenantId: input.tenantId, graphRunId, count: input.snapshot.events.length });
    } catch (error) {
      this.telemetry.databaseOperation({ operation: 'commit_run', outcome: 'error', durationMs: Date.now() - started, tenantId: input.tenantId, graphRunId, errorCode: errorCode(error) });
      throw error;
    }
  }
}

async function registerDefinition(
  transaction: PostgresTransaction,
  tenantId: string,
  definition: GraphDefinition,
): Promise<void> {
  const definitionHash = hashJson(definition);
  await transaction.query(
    `INSERT INTO graph_definitions (
       tenant_id, graph_id, graph_version, definition_json, definition_hash, created_at
     ) VALUES ($1, $2, $3, $4::jsonb, $5, now())
     ON CONFLICT (tenant_id, graph_id, graph_version) DO NOTHING`,
    [tenantId, definition.id, definition.version, JSON.stringify(definition), definitionHash],
  );
  const stored = await transaction.query<{ definition_hash: string }>(
    `SELECT definition_hash FROM graph_definitions
     WHERE tenant_id = $1 AND graph_id = $2 AND graph_version = $3`,
    [tenantId, definition.id, definition.version],
  );
  if (stored.rows[0]?.definition_hash !== definitionHash) {
    throw new GraphKernelError('GRAPH_DEFINITION_IMMUTABLE', `Graph definition ${definition.id}@${definition.version} is immutable`);
  }
}

async function lockOrCreateRun(
  transaction: PostgresTransaction,
  input: OperationalRunCommit,
  expectedRevision: number | undefined,
): Promise<number> {
  const runId = input.snapshot.graphRunId;
  const locked = await transaction.query<GraphRunRow>(
    `SELECT tenant_id, profile_id, graph_id, graph_version, revision
     FROM graph_runs WHERE graph_run_id = $1 FOR UPDATE`,
    [runId],
  );
  const run = locked.rows[0];
  if (run) {
    assertRunScope(run, input.tenantId, input.profileId);
    if (run.graph_id !== input.definition.id || run.graph_version !== input.definition.version) {
      throw new GraphKernelError('GRAPH_RUN_DEFINITION_MISMATCH', 'Graph run definition changed');
    }
    if (expectedRevision === undefined || Number(run.revision) !== expectedRevision) {
      throw new GraphKernelError('OPTIMISTIC_CONCURRENCY_FAILURE', `Graph run revision mismatch for ${runId}`, true);
    }
    return Number(run.revision);
  }
  if (expectedRevision !== undefined) {
    throw new GraphKernelError('OPTIMISTIC_CONCURRENCY_FAILURE', `Graph run ${runId} disappeared`, true);
  }
  const checkpoint = input.snapshot.events.length > 0 ? input.snapshot : undefined;
  await transaction.query(
    `INSERT INTO graph_runs (
       graph_run_id, tenant_id, profile_id, graph_id, graph_version, status,
       revision, state_revision, current_state_json, correlation_id, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, 'created', 0, $6, $7::jsonb, $1, now(), now())`,
    [
      runId,
      input.tenantId,
      input.profileId,
      input.definition.id,
      input.definition.version,
      checkpoint?.state.revision ?? 0,
      checkpoint ? JSON.stringify(checkpoint.state) : null,
    ],
  );
  return 0;
}

async function persistEvents(
  transaction: PostgresTransaction,
  input: OperationalRunCommit,
  events: ExecutionEvent[],
): Promise<void> {
  const existing = await transaction.query<{ event_id: string; sequence: number }>(
    'SELECT event_id, sequence FROM execution_events WHERE graph_run_id = $1 ORDER BY sequence',
    [input.snapshot.graphRunId],
  );
  for (const row of existing.rows) {
    if (events[row.sequence - 1]?.id !== row.event_id) {
      throw new GraphKernelError('OPTIMISTIC_CONCURRENCY_FAILURE', 'Stored graph event history diverged', true);
    }
  }
  const newEvents = events.slice(existing.rowCount);
  for (const event of newEvents) {
    await transaction.query(
      `INSERT INTO execution_events (
         event_id, graph_run_id, tenant_id, profile_id, graph_id, graph_version,
         node_id, node_run_id, event_type, sequence, correlation_id, causation_id,
         occurred_at, payload_json, attempt
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::timestamptz,$14::jsonb,$15)`,
      [
        event.id, event.graphRunId, input.tenantId, input.profileId, event.graphId,
        event.graphVersion, event.nodeId ?? null, event.nodeRunId ?? null, event.type,
        event.sequence, event.correlationId, event.causationId ?? null, event.occurredAt,
        JSON.stringify(event.payload), event.attempt ?? null,
      ],
    );
    await projectNodeRun(transaction, input, event);
    await projectReview(transaction, input, event);
    await projectIdempotency(transaction, input, event);
    await projectCall(transaction, input, event);
  }
}

async function persistCheckpoints(
  transaction: PostgresTransaction,
  input: OperationalRunCommit,
  checkpoints: GraphCheckpoint[],
): Promise<void> {
  const existing = await transaction.query<{ checkpoint_id: string }>(
    'SELECT checkpoint_id FROM checkpoints WHERE graph_run_id = $1',
    [input.snapshot.graphRunId],
  );
  const existingIds = new Set(existing.rows.map((row) => row.checkpoint_id));
  let previousBudget = await storedBudget(transaction, input.snapshot.graphRunId);
  for (const checkpoint of checkpoints) {
    if (existingIds.has(checkpoint.id)) continue;
    await transaction.query(
      `INSERT INTO checkpoints (
         checkpoint_id, graph_run_id, tenant_id, profile_id, graph_id, graph_version,
         event_sequence, state_revision, checkpoint_json, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::timestamptz)`,
      [
        checkpoint.id, checkpoint.graphRunId, input.tenantId, input.profileId,
        checkpoint.graphId, input.definition.version, checkpoint.sequence,
        checkpoint.state.revision, JSON.stringify(checkpoint), checkpoint.createdAt,
      ],
    );
    const tokenDelta = checkpoint.budget.tokens - previousBudget.tokens;
    const costDelta = checkpoint.budget.cost - previousBudget.cost;
    await transaction.query(
      `INSERT INTO usage_records (
         graph_run_id, tenant_id, profile_id, graph_id, graph_version, node_run_id,
         tokens, cost_micros, currency, reason, created_at, source_checkpoint_id
       ) VALUES ($1,$2,$3,$4,$5,NULL,$6,$7::numeric,$8,'node_completed',$9::timestamptz,$10)`,
      [
        checkpoint.graphRunId, input.tenantId, input.profileId, checkpoint.graphId,
        input.definition.version, tokenDelta, numberCostToMicros(costDelta),
        checkpoint.budget.currency ?? 'USD', checkpoint.createdAt, checkpoint.id,
      ],
    );
    previousBudget = { tokens: checkpoint.budget.tokens, cost: checkpoint.budget.cost };
  }
}

async function storedBudget(
  transaction: PostgresTransaction,
  graphRunId: string,
): Promise<{ tokens: number; cost: number }> {
  const row = (await transaction.query<{ checkpoint_json: GraphCheckpoint | string }>(
    `SELECT checkpoint_json FROM checkpoints
     WHERE graph_run_id = $1 ORDER BY event_sequence DESC LIMIT 1`,
    [graphRunId],
  )).rows[0];
  if (!row) return { tokens: 0, cost: 0 };
  const checkpoint = checkpointFromJson(row.checkpoint_json);
  return { tokens: checkpoint.budget.tokens, cost: checkpoint.budget.cost };
}

async function updateRun(
  transaction: PostgresTransaction,
  input: OperationalRunCommit,
  expectedRevision: number,
): Promise<void> {
  const updated = await transaction.query(
    `UPDATE graph_runs
     SET status = $2, revision = revision + 1, state_revision = $3,
         current_state_json = $4::jsonb, updated_at = now(),
         terminal_at = CASE WHEN $2 IN ('cancelled','completed','failed') THEN now() ELSE NULL END
     WHERE graph_run_id = $1 AND tenant_id = $5 AND revision = $6`,
    [
      input.snapshot.graphRunId, input.snapshot.status, input.snapshot.state.revision,
      JSON.stringify(input.snapshot.state), input.tenantId, expectedRevision,
    ],
  );
  if (updated.rowCount !== 1) {
    throw new GraphKernelError('OPTIMISTIC_CONCURRENCY_FAILURE', 'Graph run changed during commit', true);
  }
}

async function projectNodeRun(
  transaction: PostgresTransaction,
  input: OperationalRunCommit,
  event: ExecutionEvent,
): Promise<void> {
  if (!event.nodeRunId || !event.nodeId || !['node_scheduled', 'node_started', 'node_completed', 'node_failed'].includes(event.type)) return;
  const status = event.type === 'node_scheduled' ? 'scheduled'
    : event.type === 'node_started' ? 'running'
      : event.type === 'node_completed' ? 'completed' : 'failed';
  const failureCode = event.type === 'node_failed' && typeof event.payload.code === 'string' ? event.payload.code : null;
  const failureMessage = event.type === 'node_failed' && typeof event.payload.message === 'string' ? event.payload.message : null;
  await transaction.query(
    `INSERT INTO node_runs (
       node_run_id, graph_run_id, tenant_id, graph_id, graph_version, node_id,
       attempt, status, retry_count, correlation_id, causation_id, created_at,
       updated_at, started_at, completed_at, failed_at, failure_code, failure_message
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz,$12::timestamptz,
       CASE WHEN $8='running' THEN $12::timestamptz ELSE NULL END,
       CASE WHEN $8='completed' THEN $12::timestamptz ELSE NULL END,
       CASE WHEN $8='failed' THEN $12::timestamptz ELSE NULL END,$13,$14)
     ON CONFLICT (node_run_id) DO UPDATE SET
       status=EXCLUDED.status, updated_at=EXCLUDED.updated_at,
       started_at=COALESCE(node_runs.started_at, EXCLUDED.started_at),
       completed_at=COALESCE(node_runs.completed_at, EXCLUDED.completed_at),
       failed_at=COALESCE(node_runs.failed_at, EXCLUDED.failed_at),
       failure_code=COALESCE(EXCLUDED.failure_code, node_runs.failure_code),
       failure_message=COALESCE(EXCLUDED.failure_message, node_runs.failure_message)`,
    [
      event.nodeRunId, event.graphRunId, input.tenantId, event.graphId, event.graphVersion,
      event.nodeId, event.attempt ?? 1, status, Math.max(0, (event.attempt ?? 1) - 1),
      event.correlationId, event.causationId ?? null, event.occurredAt, failureCode, failureMessage,
    ],
  );
}

async function projectReview(
  transaction: PostgresTransaction,
  input: OperationalRunCommit,
  event: ExecutionEvent,
): Promise<void> {
  if (event.type !== 'review_task_created' && event.type !== 'review_task_resolved') return;
  const task = jsonObject(event.payload.task, 'review task');
  const id = stringValue(task.id, 'review task id');
  const status = stringValue(task.status, 'review task status');
  if (event.type === 'review_task_created') {
    await transaction.query(
      `INSERT INTO review_tasks (
         review_task_id, graph_run_id, tenant_id, profile_id, graph_id, graph_version,
         node_id, gate_id, status, required_role, payload_json, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::timestamptz)
       ON CONFLICT (review_task_id) DO NOTHING`,
      [
        id, event.graphRunId, input.tenantId, input.profileId, event.graphId,
        event.graphVersion, stringValue(task.nodeId, 'review node id'),
        stringValue(task.gateId, 'review gate id'), status,
        typeof task.requiredRole === 'string' ? task.requiredRole : null,
        JSON.stringify(task.payload ?? {}), stringValue(task.createdAt, 'review createdAt'),
      ],
    );
    return;
  }
  const decision = jsonObject(event.payload.decision, 'review decision');
  const updated = await transaction.query(
    `UPDATE review_tasks SET status=$2, resolved_at=$3::timestamptz,
       resolved_by=$4, resolved_role=$5
     WHERE review_task_id=$1 AND graph_run_id=$6
       AND status IN ('pending','revision_requested')`,
    [
      id, status, stringValue(task.resolvedAt, 'review resolvedAt'),
      stringValue(decision.reviewerId, 'reviewer id'),
      typeof decision.reviewerRole === 'string' ? decision.reviewerRole : null,
      event.graphRunId,
    ],
  );
  if (updated.rowCount !== 1) {
    throw new GraphKernelError('REVIEW_ALREADY_RESOLVED', `Review task ${id} is already resolved`);
  }
}

async function projectIdempotency(
  transaction: PostgresTransaction,
  input: OperationalRunCommit,
  event: ExecutionEvent,
): Promise<void> {
  if (event.type !== 'side_effect_recorded') return;
  const key = stringValue(event.payload.key, 'side effect key');
  const payloadHash = hashJson(event.payload);
  const persisted = await transaction.query(
    `INSERT INTO idempotency_records (
       tenant_id, idempotency_key, graph_run_id, payload_hash, status,
       side_effect_key, created_at, completed_at
     ) VALUES ($1,$2,$3,$4,'completed',$2,$5::timestamptz,$5::timestamptz)
     ON CONFLICT (tenant_id, idempotency_key) DO UPDATE SET
       status = idempotency_records.status
     WHERE idempotency_records.payload_hash = EXCLUDED.payload_hash
       AND idempotency_records.side_effect_key = EXCLUDED.side_effect_key`,
    [input.tenantId, key, event.graphRunId, payloadHash, event.occurredAt],
  );
  if (persisted.rowCount !== 1) {
    throw new GraphKernelError('IDEMPOTENCY_PAYLOAD_CONFLICT', `Conflicting persistent side effect ${key}`);
  }
}

async function projectCall(
  transaction: PostgresTransaction,
  input: OperationalRunCommit,
  event: ExecutionEvent,
): Promise<void> {
  if (event.type !== 'model_call_completed' && event.type !== 'tool_call_completed') return;
  const callId = stringValue(event.payload.callId, 'call id');
  const tokenUsage = typeof event.payload.tokenUsage === 'number' ? event.payload.tokenUsage : 0;
  const cost = typeof event.payload.cost === 'number' ? event.payload.cost : 0;
  await transaction.query(
    `INSERT INTO call_records (
       call_id, graph_run_id, tenant_id, profile_id, graph_id, graph_version,
       node_run_id, kind, provider, token_usage, cost_micros, currency,
       correlation_id, causation_id, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::numeric,$12,$13,$14,$15::timestamptz)
     ON CONFLICT (graph_run_id, call_id) DO NOTHING`,
    [
      callId, event.graphRunId, input.tenantId, input.profileId, event.graphId,
      event.graphVersion, event.nodeRunId ?? null,
      event.type === 'model_call_completed' ? 'model' : 'tool',
      typeof event.payload.provider === 'string' ? event.payload.provider : 'unknown',
      tokenUsage, numberCostToMicros(cost),
      typeof event.payload.currency === 'string' ? event.payload.currency : 'USD',
      event.correlationId, event.causationId ?? null, event.occurredAt,
    ],
  );
}

function assertRunScope(run: GraphRunRow, tenantId: string, profileId: string): void {
  if (run.tenant_id !== tenantId || run.profile_id !== profileId) {
    throw new GraphKernelError('TENANT_SCOPE_VIOLATION', 'Graph run belongs to another tenant or profile');
  }
}

function eventFromRow(row: EventRow): ExecutionEvent {
  return {
    id: row.event_id,
    graphRunId: row.graph_run_id,
    graphId: row.graph_id,
    graphVersion: row.graph_version,
    correlationId: row.correlation_id,
    ...(row.causation_id ? { causationId: row.causation_id } : {}),
    type: row.event_type,
    sequence: Number(row.sequence),
    occurredAt: timestamp(row.occurred_at),
    ...(row.node_id ? { nodeId: row.node_id } : {}),
    ...(row.node_run_id ? { nodeRunId: row.node_run_id } : {}),
    ...(row.attempt !== null ? { attempt: Number(row.attempt) } : {}),
    payload: jsonObjectFromDatabase(row.payload_json, 'event payload'),
  };
}

function checkpointFromJson(value: GraphCheckpoint | string): GraphCheckpoint {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!isJsonObject(parsed)) throw new GraphKernelError('CORRUPTED_CHECKPOINT', 'Checkpoint JSON is invalid');
  return cloneJson(parsed) as unknown as GraphCheckpoint;
}

function jsonObjectFromDatabase(value: JsonObject | string, label: string): JsonObject {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  return jsonObject(parsed, label);
}

function jsonObject(value: unknown, label: string): JsonObject {
  if (!isJsonObject(value)) throw new GraphKernelError('PROFILE_PERSISTENCE_CORRUPTED', `${label} is invalid`);
  return value;
}

function stringValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value) throw new GraphKernelError('PROFILE_PERSISTENCE_CORRUPTED', `${label} is invalid`);
  return value;
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function hashJson(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function errorCode(error: unknown): string {
  return error instanceof GraphKernelError ? error.code : 'UNEXPECTED_DATABASE_ERROR';
}
