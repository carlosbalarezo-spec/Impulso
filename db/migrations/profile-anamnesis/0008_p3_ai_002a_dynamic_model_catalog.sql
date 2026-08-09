-- P3-AI-002A catalog-driven RESOLVE cache.
-- Stores normalized public model metadata only; never credentials, headers, prompts, or outputs.

CREATE TABLE model_catalog_snapshots (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  provider_id text NOT NULL,
  source text NOT NULL,
  fetched_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  http_status integer NOT NULL CHECK (http_status BETWEEN 100 AND 599),
  catalog_json jsonb NOT NULL CHECK (jsonb_typeof(catalog_json) = 'object'),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id, provider_id),
  CHECK (expires_at > fetched_at)
);

CREATE INDEX model_catalog_snapshots_expiry_idx
  ON model_catalog_snapshots (provider_id, expires_at);

COMMENT ON TABLE model_catalog_snapshots IS
  'Scoped normalized provider catalog cache for RESOLVE; route validation and pinning remain separate.';

COMMENT ON COLUMN model_catalog_snapshots.catalog_json IS
  'Allowlisted public catalog evidence only; excludes credentials, HTTP headers, prompts, and model output.';
