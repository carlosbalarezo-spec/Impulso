-- P3-AI-002A route-level request-shape pricing evidence.
-- Stores allowlisted endpoint metadata interpretations only; never credentials, headers, prompts, or outputs.

CREATE TABLE model_route_metadata_observations (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  provider_id text NOT NULL,
  model_id text NOT NULL,
  request_shape_id text NOT NULL,
  observed_at timestamptz NOT NULL,
  source text NOT NULL,
  observation_json jsonb NOT NULL CHECK (jsonb_typeof(observation_json) = 'object'),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id, provider_id, model_id, request_shape_id, observed_at)
);

CREATE INDEX model_route_metadata_observations_latest_idx
  ON model_route_metadata_observations (
    tenant_id, user_id, provider_id, model_id, request_shape_id, observed_at DESC
  );

COMMENT ON TABLE model_route_metadata_observations IS
  'Scoped, allowlisted route pricing/capability/privacy evidence; excludes credentials, headers, prompts, and model output.';

COMMENT ON COLUMN model_route_metadata_observations.observation_json IS
  'Sanitized endpoint metadata interpretation used by RESOLVE -> VALIDATE -> PIN; not inference data.';
