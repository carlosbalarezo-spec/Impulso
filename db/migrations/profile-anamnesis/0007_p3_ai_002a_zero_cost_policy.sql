-- P3-AI-002A explicit paid activation and safe OpenRouter provenance.
-- Pricing evidence remains in pricing_json; no credentials, prompts, or response text are stored.

ALTER TABLE model_configurations
  ADD COLUMN paid_execution_approval_json jsonb
    CHECK (paid_execution_approval_json IS NULL OR jsonb_typeof(paid_execution_approval_json) = 'object');

ALTER TABLE model_execution_audits
  ADD COLUMN upstream_provider text,
  ADD COLUMN routing_metadata_json jsonb
    CHECK (routing_metadata_json IS NULL OR jsonb_typeof(routing_metadata_json) = 'object');

COMMENT ON COLUMN model_configurations.paid_execution_approval_json IS
  'Explicit provider/model/reasoning/pricing/run-budget activation; invalidated by any fingerprint change.';

COMMENT ON COLUMN model_execution_audits.routing_metadata_json IS
  'Allowlisted OpenRouter route metadata only; excludes prompts, output text, headers, and credentials.';
