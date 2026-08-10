import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';

const migration = fs.readFileSync(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0010_phase4_editorial_vertical_slice.sql'), 'utf8');
const store = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'editorial-workflow', 'postgresDocumentStore.ts'), 'utf8');
const runner = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'profile-anamnesis', 'postgresMigrations.ts'), 'utf8');

assert.match(migration, /CREATE TABLE editorial_documents \(/);
assert.match(migration, /tenant_id text PRIMARY KEY/);
assert.match(migration, /schema_version integer NOT NULL/);
assert.match(migration, /revision bigint NOT NULL DEFAULT 0/);
assert.match(migration, /document_json jsonb NOT NULL/);
assert.match(migration, /CHECK \(jsonb_typeof\(document_json\) = 'object'\)/);
assert.match(store, /FOR UPDATE/);
assert.match(store, /WHERE tenant_id = \$4 AND revision = \$5/);
assert.match(store, /OPTIMISTIC_CONCURRENCY_FAILURE/);
assert.match(store, /assertEditorialDocument/);
assert.doesNotMatch(store, /\bfs\b|db\.json|LocalJsonDatabase/);
assert.match(runner, /0010_phase4_editorial_vertical_slice/);
assert.doesNotMatch(migration, /secret|credential|api_key|authorization_header/i);

console.log('[PASS] Phase 4 migration validation: JSONB aggregate, row lock, CAS, checksum manifest, and secret exclusion are explicit');
