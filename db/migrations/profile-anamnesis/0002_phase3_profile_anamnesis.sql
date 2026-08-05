-- Phase 3 Profile Anamnesis domain persistence.
-- Production target: PostgreSQL. The row is a tenant-bound aggregate whose
-- internal records preserve tenant_id/profile_id/session/run/review provenance.
-- Mutations use SELECT ... FOR UPDATE plus a revision compare-and-swap.

CREATE TABLE profile_anamnesis_documents (
  tenant_id text PRIMARY KEY,
  schema_version integer NOT NULL,
  revision bigint NOT NULL DEFAULT 0,
  document_json jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CONSTRAINT profile_anamnesis_schema_version_positive CHECK (schema_version > 0),
  CONSTRAINT profile_anamnesis_revision_nonnegative CHECK (revision >= 0),
  CONSTRAINT profile_anamnesis_document_object CHECK (jsonb_typeof(document_json) = 'object')
);

CREATE INDEX profile_anamnesis_documents_updated_at_idx
  ON profile_anamnesis_documents (updated_at);

COMMENT ON TABLE profile_anamnesis_documents IS
  'Tenant-scoped Profile Anamnesis aggregate. Retention/deletion operates per tenant/profile through the domain repository.';
