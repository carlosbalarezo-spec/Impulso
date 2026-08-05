-- P3-OG-001 operational constraints and query indexes.

ALTER TABLE usage_records
  ADD COLUMN source_checkpoint_id text;

ALTER TABLE execution_events
  ADD COLUMN attempt integer;

CREATE UNIQUE INDEX usage_records_checkpoint_idx
  ON usage_records (graph_run_id, source_checkpoint_id)
  WHERE source_checkpoint_id IS NOT NULL;

CREATE INDEX execution_events_tenant_run_sequence_idx
  ON execution_events (tenant_id, graph_run_id, sequence);

CREATE INDEX checkpoints_tenant_run_sequence_idx
  ON checkpoints (tenant_id, graph_run_id, event_sequence DESC);

CREATE INDEX review_tasks_tenant_status_created_idx
  ON review_tasks (tenant_id, status, created_at);

CREATE INDEX idempotency_records_run_idx
  ON idempotency_records (tenant_id, graph_run_id);

CREATE INDEX graph_runs_tenant_profile_updated_idx
  ON graph_runs (tenant_id, profile_id, updated_at DESC);
