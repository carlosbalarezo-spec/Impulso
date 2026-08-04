-- Phase 2 Graph Kernel persistence foundation.
-- Production target: PostgreSQL. The Phase 2 deterministic test adapter uses
-- a local JSON database file, but this DDL documents the intended relational
-- model and constraints for the production persistence boundary.

CREATE TABLE graph_definitions (
  tenant_id text NOT NULL,
  graph_id text NOT NULL,
  graph_version text NOT NULL,
  definition_json jsonb NOT NULL,
  definition_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, graph_id, graph_version)
);

CREATE TABLE graph_runs (
  graph_run_id text PRIMARY KEY,
  tenant_id text NOT NULL,
  profile_id text NOT NULL,
  graph_id text NOT NULL,
  graph_version text NOT NULL,
  status text NOT NULL,
  revision integer NOT NULL,
  state_revision integer NOT NULL,
  current_state_json jsonb,
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  terminal_at timestamptz,
  FOREIGN KEY (tenant_id, graph_id, graph_version)
    REFERENCES graph_definitions (tenant_id, graph_id, graph_version)
);

CREATE TABLE execution_events (
  event_id text PRIMARY KEY,
  graph_run_id text NOT NULL REFERENCES graph_runs (graph_run_id),
  tenant_id text NOT NULL,
  profile_id text NOT NULL,
  graph_id text NOT NULL,
  graph_version text NOT NULL,
  node_id text,
  node_run_id text,
  event_type text NOT NULL,
  sequence integer NOT NULL,
  correlation_id text NOT NULL,
  causation_id text,
  occurred_at timestamptz NOT NULL,
  payload_json jsonb NOT NULL,
  UNIQUE (graph_run_id, sequence)
);

CREATE TABLE node_runs (
  node_run_id text PRIMARY KEY,
  graph_run_id text NOT NULL REFERENCES graph_runs (graph_run_id),
  tenant_id text NOT NULL,
  graph_id text NOT NULL,
  graph_version text NOT NULL,
  node_id text NOT NULL,
  attempt integer NOT NULL,
  status text NOT NULL,
  retry_count integer NOT NULL,
  correlation_id text NOT NULL,
  causation_id text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  started_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz,
  suspended_at timestamptz,
  failure_code text,
  failure_message text
);

CREATE TABLE checkpoints (
  checkpoint_id text PRIMARY KEY,
  graph_run_id text NOT NULL REFERENCES graph_runs (graph_run_id),
  tenant_id text NOT NULL,
  profile_id text NOT NULL,
  graph_id text NOT NULL,
  graph_version text NOT NULL,
  event_sequence integer NOT NULL,
  state_revision integer NOT NULL,
  checkpoint_json jsonb NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE review_tasks (
  review_task_id text PRIMARY KEY,
  graph_run_id text NOT NULL REFERENCES graph_runs (graph_run_id),
  tenant_id text NOT NULL,
  profile_id text NOT NULL,
  graph_id text NOT NULL,
  graph_version text NOT NULL,
  node_id text NOT NULL,
  gate_id text NOT NULL,
  status text NOT NULL,
  required_role text,
  payload_json jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  resolved_at timestamptz,
  resolved_by text,
  resolved_role text
);

CREATE TABLE idempotency_records (
  tenant_id text NOT NULL,
  idempotency_key text NOT NULL,
  graph_run_id text NOT NULL REFERENCES graph_runs (graph_run_id),
  payload_hash text NOT NULL,
  status text NOT NULL,
  side_effect_key text,
  created_at timestamptz NOT NULL,
  completed_at timestamptz,
  PRIMARY KEY (tenant_id, idempotency_key)
);

CREATE TABLE call_records (
  call_id text NOT NULL,
  graph_run_id text NOT NULL REFERENCES graph_runs (graph_run_id),
  tenant_id text NOT NULL,
  profile_id text NOT NULL,
  graph_id text NOT NULL,
  graph_version text NOT NULL,
  node_run_id text,
  kind text NOT NULL,
  provider text NOT NULL,
  token_usage integer NOT NULL,
  cost_micros numeric(30,0) NOT NULL,
  currency text NOT NULL,
  correlation_id text NOT NULL,
  causation_id text,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (graph_run_id, call_id)
);

CREATE TABLE usage_records (
  usage_id bigserial PRIMARY KEY,
  graph_run_id text NOT NULL REFERENCES graph_runs (graph_run_id),
  tenant_id text NOT NULL,
  profile_id text NOT NULL,
  graph_id text NOT NULL,
  graph_version text NOT NULL,
  node_run_id text,
  tokens integer NOT NULL,
  cost_micros numeric(30,0) NOT NULL,
  currency text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL
);
