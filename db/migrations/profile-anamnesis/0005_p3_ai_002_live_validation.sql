-- P3-AI-002 safe live-provider execution evidence. No prompts, outputs, or credentials are stored here.

ALTER TABLE model_configurations
  ADD COLUMN unknown_pricing_acknowledged_at timestamptz,
  ADD COLUMN last_successful_live_smoke_at timestamptz,
  ADD COLUMN live_smoke_fingerprint text;

CREATE TABLE model_execution_audits (
  execution_id text PRIMARY KEY,
  runtime_instance_id text NOT NULL,
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  profile_id text NOT NULL,
  graph_run_id text NOT NULL,
  node_id text NOT NULL,
  provider_id text NOT NULL,
  model_id text NOT NULL,
  protocol text NOT NULL,
  capability text NOT NULL,
  requested_reasoning_level text NOT NULL CHECK (requested_reasoning_level IN ('economy','balanced','deep','maximum')),
  effective_reasoning_level text NOT NULL CHECK (effective_reasoning_level IN ('economy','balanced','deep','maximum')),
  reasoning_policy_json jsonb NOT NULL CHECK (jsonb_typeof(reasoning_policy_json) = 'object'),
  context_selection_json jsonb NOT NULL CHECK (jsonb_typeof(context_selection_json) = 'object'),
  status text NOT NULL CHECK (status IN ('succeeded','failed','budget_stopped')),
  error_class text,
  attempts integer NOT NULL CHECK (attempts >= 0),
  repair_attempts integer NOT NULL CHECK (repair_attempts >= 0),
  schema_failures integer NOT NULL CHECK (schema_failures >= 0),
  unsupported_assertion_rejections integer NOT NULL CHECK (unsupported_assertion_rejections >= 0),
  evidence_reference_validation_failures integer NOT NULL CHECK (evidence_reference_validation_failures >= 0),
  schema_valid_first_response boolean NOT NULL,
  output_schema_valid boolean NOT NULL,
  accounting_input_tokens integer NOT NULL CHECK (accounting_input_tokens >= 0),
  accounting_output_tokens integer NOT NULL CHECK (accounting_output_tokens >= 0),
  accounting_total_tokens integer NOT NULL CHECK (accounting_total_tokens >= 0),
  provider_input_tokens integer CHECK (provider_input_tokens >= 0),
  provider_output_tokens integer CHECK (provider_output_tokens >= 0),
  provider_total_tokens integer CHECK (provider_total_tokens >= 0),
  cached_input_tokens integer CHECK (cached_input_tokens >= 0),
  reasoning_tokens integer CHECK (reasoning_tokens >= 0),
  estimated_cost_micros numeric(20,0) CHECK (estimated_cost_micros >= 0),
  reported_cost_micros numeric(20,0) CHECK (reported_cost_micros >= 0),
  reconciled_cost_micros numeric(20,0) CHECK (reconciled_cost_micros >= 0),
  pricing_state text NOT NULL CHECK (pricing_state IN ('configured','unknown','stale')),
  pricing_source text,
  pricing_effective_at timestamptz,
  budget_warning boolean NOT NULL,
  request_started_at timestamptz NOT NULL,
  provider_completed_at timestamptz,
  validation_completed_at timestamptz,
  completed_at timestamptz NOT NULL,
  latency_ms integer NOT NULL CHECK (latency_ms >= 0),
  provider_latency_ms integer NOT NULL CHECK (provider_latency_ms >= 0),
  validation_latency_ms integer NOT NULL CHECK (validation_latency_ms >= 0),
  provider_request_id text,
  fallback_used boolean NOT NULL
);

CREATE INDEX model_execution_audits_run_idx
  ON model_execution_audits (tenant_id, user_id, graph_run_id, request_started_at, execution_id);

CREATE INDEX model_execution_audits_profile_idx
  ON model_execution_audits (tenant_id, user_id, profile_id, request_started_at DESC);

COMMENT ON TABLE model_execution_audits IS
  'Safe per-gateway-call live execution diagnostics; excludes prompts, model output, and credentials.';
