-- Phase 5 Production Package and QA.
-- Tenant-scoped aggregate storage complements the Graph Kernel normalized
-- graph, event, checkpoint and ReviewTask authority. Script, asset, QA and
-- approved-media provenance remain profile scoped inside validated JSONB.

CREATE TABLE production_documents (
  tenant_id text PRIMARY KEY,
  schema_version integer NOT NULL,
  revision bigint NOT NULL DEFAULT 0,
  document_json jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CONSTRAINT production_schema_version_positive CHECK (schema_version > 0),
  CONSTRAINT production_revision_nonnegative CHECK (revision >= 0),
  CONSTRAINT production_document_object CHECK (jsonb_typeof(document_json) = 'object')
);

CREATE INDEX production_documents_updated_at_idx ON production_documents (updated_at DESC);

COMMENT ON TABLE production_documents IS
  'Tenant-scoped Phase 5 production aggregate; Graph Kernel events and ReviewTasks remain workflow authority.';
