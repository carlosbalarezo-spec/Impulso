import { GraphKernelError, type ExecutionEvent, type GraphCheckpoint, type JsonObject } from '../graph-kernel';
import type { PostgresTransactionProvider } from './postgresDocumentStore';

export interface PostgresGraphRunProjection {
  graphRunId: string;
  tenantId: string;
  profileId: string;
  graphId: string;
  graphVersion: string;
  status: string;
  revision: number;
  stateRevision: number;
  currentState?: JsonObject;
  updatedAt: string;
}

export interface PostgresReviewProjection {
  reviewTaskId: string;
  graphRunId: string;
  tenantId: string;
  profileId: string;
  gateId: string;
  status: string;
  requiredRole?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface PostgresUsageProjection {
  graphRunId: string;
  tokens: number;
  costMicros: string;
  currency: string;
}

export class PostgresGraphOperationalQueryService {
  constructor(private readonly database: PostgresTransactionProvider) {}

  async getGraphRun(tenantId: string, profileId: string, graphRunId: string): Promise<PostgresGraphRunProjection | undefined> {
    const row = (await this.database.query<{
      graph_run_id: string;
      tenant_id: string;
      profile_id: string;
      graph_id: string;
      graph_version: string;
      status: string;
      revision: number;
      state_revision: number;
      current_state_json: JsonObject | string | null;
      updated_at: Date | string;
    }>(
      `SELECT graph_run_id, tenant_id, profile_id, graph_id, graph_version,
              status, revision, state_revision, current_state_json, updated_at
       FROM graph_runs
       WHERE tenant_id=$1 AND profile_id=$2 AND graph_run_id=$3`,
      [tenantId, profileId, graphRunId],
    )).rows[0];
    if (!row) return undefined;
    const state = row.current_state_json === null ? undefined : parseJson(row.current_state_json);
    return {
      graphRunId: row.graph_run_id,
      tenantId: row.tenant_id,
      profileId: row.profile_id,
      graphId: row.graph_id,
      graphVersion: row.graph_version,
      status: row.status,
      revision: Number(row.revision),
      stateRevision: Number(row.state_revision),
      ...(state ? { currentState: state } : {}),
      updatedAt: timestamp(row.updated_at),
    };
  }

  async readTimeline(tenantId: string, profileId: string, graphRunId: string): Promise<ExecutionEvent[]> {
    const result = await this.database.query<{
      event_id: string;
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
    }>(
      `SELECT event_id, graph_id, graph_version, correlation_id, causation_id,
              event_type, sequence, occurred_at, node_id, node_run_id, payload_json, attempt
       FROM execution_events
       WHERE tenant_id=$1 AND profile_id=$2 AND graph_run_id=$3
       ORDER BY sequence`,
      [tenantId, profileId, graphRunId],
    );
    return result.rows.map((row) => ({
      id: row.event_id,
      graphRunId,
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
      payload: parseJson(row.payload_json),
    }));
  }

  async getLatestCheckpoint(tenantId: string, profileId: string, graphRunId: string): Promise<GraphCheckpoint | undefined> {
    const row = (await this.database.query<{ checkpoint_json: GraphCheckpoint | string }>(
      `SELECT checkpoint_json FROM checkpoints
       WHERE tenant_id=$1 AND profile_id=$2 AND graph_run_id=$3
       ORDER BY event_sequence DESC LIMIT 1`,
      [tenantId, profileId, graphRunId],
    )).rows[0];
    if (!row) return undefined;
    return parseJson(row.checkpoint_json) as unknown as GraphCheckpoint;
  }

  async listPendingReviews(tenantId: string, profileId?: string): Promise<PostgresReviewProjection[]> {
    const result = await this.database.query<{
      review_task_id: string;
      graph_run_id: string;
      tenant_id: string;
      profile_id: string;
      gate_id: string;
      status: string;
      required_role: string | null;
      created_at: Date | string;
      resolved_at: Date | string | null;
    }>(
      `SELECT review_task_id, graph_run_id, tenant_id, profile_id, gate_id,
              status, required_role, created_at, resolved_at
       FROM review_tasks
       WHERE tenant_id=$1 AND ($2::text IS NULL OR profile_id=$2)
         AND status IN ('pending','revision_requested')
       ORDER BY created_at, review_task_id`,
      [tenantId, profileId ?? null],
    );
    return result.rows.map((row) => ({
      reviewTaskId: row.review_task_id,
      graphRunId: row.graph_run_id,
      tenantId: row.tenant_id,
      profileId: row.profile_id,
      gateId: row.gate_id,
      status: row.status,
      ...(row.required_role ? { requiredRole: row.required_role } : {}),
      createdAt: timestamp(row.created_at),
      ...(row.resolved_at ? { resolvedAt: timestamp(row.resolved_at) } : {}),
    }));
  }

  async inspectUsage(tenantId: string, profileId: string, graphRunId: string): Promise<PostgresUsageProjection> {
    const row = (await this.database.query<{
      tokens: string | number;
      cost_micros: string;
      currency: string | null;
    }>(
      `SELECT COALESCE(SUM(tokens),0) AS tokens,
              COALESCE(SUM(cost_micros),0)::text AS cost_micros,
              MIN(currency) AS currency
       FROM usage_records
       WHERE tenant_id=$1 AND profile_id=$2 AND graph_run_id=$3`,
      [tenantId, profileId, graphRunId],
    )).rows[0];
    return {
      graphRunId,
      tokens: Number(row?.tokens ?? 0),
      costMicros: row?.cost_micros ?? '0',
      currency: row?.currency ?? 'USD',
    };
  }

  async countIdempotencyRecords(tenantId: string, graphRunId: string): Promise<number> {
    const row = (await this.database.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count FROM idempotency_records
       WHERE tenant_id=$1 AND graph_run_id=$2`,
      [tenantId, graphRunId],
    )).rows[0];
    return Number(row?.count ?? 0);
  }
}

function parseJson(value: JsonObject | GraphCheckpoint | string): JsonObject {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new GraphKernelError('PROFILE_PERSISTENCE_CORRUPTED', 'Operational JSON is invalid');
  }
  return parsed as JsonObject;
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
