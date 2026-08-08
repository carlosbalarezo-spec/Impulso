-- P3-AI-002 structured-output taxonomy and safe provider metadata.
-- This migration stores no prompts, response text, credentials, or authorization headers.

ALTER TABLE model_execution_audits
  ADD COLUMN provider_calls integer NOT NULL DEFAULT 0 CHECK (provider_calls >= 0),
  ADD COLUMN maximum_output_tokens integer CHECK (maximum_output_tokens > 0),
  ADD COLUMN structured_output_failure_classes_json jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(structured_output_failure_classes_json) = 'array'),
  ADD COLUMN diagnostic_source text CHECK (diagnostic_source IN ('provider_response','historical_inference')),
  ADD COLUMN provider_http_status integer CHECK (provider_http_status BETWEEN 100 AND 599),
  ADD COLUMN provider_model text,
  ADD COLUMN candidate_count integer CHECK (candidate_count >= 0),
  ADD COLUMN output_part_types_json jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(output_part_types_json) = 'array'),
  ADD COLUMN provider_content_type text,
  ADD COLUMN output_mime_type text,
  ADD COLUMN finish_reason text,
  ADD COLUMN response_character_length integer CHECK (response_character_length >= 0),
  ADD COLUMN truncated boolean NOT NULL DEFAULT false;

UPDATE model_execution_audits
SET provider_calls = attempts;

COMMENT ON COLUMN model_execution_audits.structured_output_failure_classes_json IS
  'Bounded A-G-style structured-output failure taxonomy; preserves original classes across repair.';

COMMENT ON COLUMN model_execution_audits.output_part_types_json IS
  'Safe response-shape labels only; never contains provider response text.';

COMMENT ON COLUMN model_execution_audits.diagnostic_source IS
  'provider_response when captured directly, historical_inference only for explicitly documented backfills.';
