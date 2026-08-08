-- P3-AI-001 tenant/user-scoped BYOK configuration, encrypted credential, and exact budget state.

CREATE TABLE model_credentials (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  credential_id text NOT NULL,
  provider_id text NOT NULL,
  storage_mode text NOT NULL CHECK (storage_mode IN ('session', 'encrypted')),
  masked_key_suffix text NOT NULL,
  ciphertext text,
  encryption_metadata jsonb,
  verification_status text NOT NULL CHECK (verification_status IN ('untested', 'verified', 'failed', 'deleted')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  PRIMARY KEY (tenant_id, user_id, credential_id),
  CHECK (
    (verification_status = 'deleted' AND ciphertext IS NULL AND encryption_metadata IS NULL)
    OR
    (storage_mode = 'session' AND ciphertext IS NULL AND encryption_metadata IS NULL)
    OR
    (storage_mode = 'encrypted' AND ciphertext IS NOT NULL AND jsonb_typeof(encryption_metadata) = 'object')
  )
);

CREATE INDEX model_credentials_scope_provider_idx
  ON model_credentials (tenant_id, user_id, provider_id, updated_at DESC);

CREATE TABLE model_configurations (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  provider_id text NOT NULL,
  credential_id text NOT NULL,
  endpoint text,
  model_id text NOT NULL,
  reasoning_level text NOT NULL CHECK (reasoning_level IN ('economy', 'balanced', 'deep', 'maximum')),
  per_run_spending_limit_micros numeric(20,0) NOT NULL CHECK (per_run_spending_limit_micros >= 0),
  warning_threshold_bps integer NOT NULL CHECK (warning_threshold_bps BETWEEN 0 AND 10000),
  pricing_json jsonb NOT NULL CHECK (jsonb_typeof(pricing_json) = 'object'),
  enabled boolean NOT NULL,
  fallback_json jsonb NOT NULL,
  latest_probe_json jsonb,
  last_successful_test_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id, credential_id)
    REFERENCES model_credentials (tenant_id, user_id, credential_id)
);

CREATE TABLE model_run_usage (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  graph_run_id text NOT NULL,
  spent_micros numeric(20,0) NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id, graph_run_id)
);

CREATE TABLE model_node_usage (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  graph_run_id text NOT NULL,
  node_id text NOT NULL,
  spent_micros numeric(20,0) NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id, graph_run_id, node_id),
  FOREIGN KEY (tenant_id, user_id, graph_run_id)
    REFERENCES model_run_usage (tenant_id, user_id, graph_run_id)
    ON DELETE CASCADE
);
