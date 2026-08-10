-- Phase 4 Editorial Vertical Slice.
-- Tenant-scoped aggregate storage complements the Graph Kernel's normalized
-- operational tables. Source, claim, evidence, citation, review and immutable
-- script-version provenance remain profile scoped inside the validated JSONB
-- document; mutations use row locking and revision compare-and-swap.

CREATE TABLE editorial_documents (
  tenant_id text PRIMARY KEY,
  schema_version integer NOT NULL,
  revision bigint NOT NULL DEFAULT 0,
  document_json jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CONSTRAINT editorial_schema_version_positive CHECK (schema_version > 0),
  CONSTRAINT editorial_revision_nonnegative CHECK (revision >= 0),
  CONSTRAINT editorial_document_object CHECK (jsonb_typeof(document_json) = 'object')
);

CREATE INDEX editorial_documents_updated_at_idx
  ON editorial_documents (updated_at DESC);

COMMENT ON TABLE editorial_documents IS
  'Tenant-scoped Phase 4 editorial aggregate; Graph Kernel events and ReviewTasks remain workflow authority.';
