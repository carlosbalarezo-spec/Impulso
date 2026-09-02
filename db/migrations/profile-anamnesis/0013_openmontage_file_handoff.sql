-- IMP-VID-0001: evolve the Phase 5 aggregate for a reversible OpenMontage
-- file handoff. Graph Kernel runs and ReviewTasks remain workflow authority.

WITH migrated AS (
  SELECT
    tenant_id,
    jsonb_set(
      jsonb_set(
        jsonb_set(document_json, '{schemaVersion}', '2'::jsonb, true),
        '{handoffs}',
        COALESCE(document_json->'handoffs', '[]'::jsonb),
        true
      ),
      '{runs}',
      COALESCE(
        (
          SELECT jsonb_agg(
            CASE WHEN run ? 'videoSpec' THEN run ELSE run || jsonb_build_object(
              'videoSpec', jsonb_build_object(
                'language', 'es-PE',
                'targetDurationSeconds', 60,
                'durationToleranceSeconds', 3,
                'width', 1080,
                'height', 1920,
                'aspectRatio', '9:16',
                'fps', 30,
                'platforms', jsonb_build_array('youtube_shorts', 'instagram_reels', 'tiktok')
              )
            ) END
            ORDER BY ordinal
          )
          FROM jsonb_array_elements(COALESCE(document_json->'runs', '[]'::jsonb)) WITH ORDINALITY AS entries(run, ordinal)
        ),
        '[]'::jsonb
      ),
      true
    ) AS next_document
  FROM production_documents
  WHERE schema_version = 1
)
UPDATE production_documents AS documents
SET schema_version = 2,
    document_json = migrated.next_document,
    revision = documents.revision + 1,
    updated_at = now()
FROM migrated
WHERE documents.tenant_id = migrated.tenant_id;

COMMENT ON TABLE production_documents IS
  'Tenant-scoped Phase 5 production aggregate with OpenMontage file-handoff evidence; Graph Kernel events and ReviewTasks remain workflow authority.';
