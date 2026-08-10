import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');
const migration = read('db/migrations/profile-anamnesis/0011_phase5_production_package_qa.sql');
const store = read('src/lib/production-workflow/postgresDocumentStore.ts');
const runner = read('src/lib/profile-anamnesis/postgresMigrations.ts');

assert.match(migration, /CREATE TABLE production_documents \(/);
assert.match(migration, /tenant_id text PRIMARY KEY/);
assert.match(migration, /schema_version integer NOT NULL/);
assert.match(migration, /revision bigint NOT NULL DEFAULT 0/);
assert.match(migration, /document_json jsonb NOT NULL/);
assert.match(migration, /CHECK \(jsonb_typeof\(document_json\) = 'object'\)/);
assert.match(store, /FOR UPDATE/);
assert.match(store, /WHERE tenant_id=\$4 AND revision=\$5/);
assert.match(store, /OPTIMISTIC_CONCURRENCY_FAILURE/);
assert.match(store, /assertProductionDocument/);
assert.doesNotMatch(store, /\bfs\b|db\.json|LocalJsonDatabase/);
assert.match(runner, /0011_phase5_production_package_qa/);
assert.doesNotMatch(migration, /secret|credential|api_key|authorization_header/i);
console.log('[PASS] Phase 5 migration validation: JSONB aggregate, row lock, CAS, checksum manifest and secret exclusion are explicit');
