import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';

const migrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0002_phase3_profile_anamnesis.sql',
);
const adapterPath = path.join(
  process.cwd(),
  'src',
  'lib',
  'profile-anamnesis',
  'postgresDocumentStore.ts',
);
const sql = fs.readFileSync(migrationPath, 'utf8');
const adapter = fs.readFileSync(adapterPath, 'utf8');

assert.match(sql, /CREATE TABLE profile_anamnesis_documents \(/);
assert.match(sql, /tenant_id text PRIMARY KEY/);
assert.match(sql, /revision bigint NOT NULL DEFAULT 0/);
assert.match(sql, /document_json jsonb NOT NULL/);
assert.match(sql, /CHECK \(jsonb_typeof\(document_json\) = 'object'\)/);

assert.match(adapter, /FOR UPDATE/);
assert.match(adapter, /WHERE tenant_id = \$1 AND revision = \$5/);
assert.match(adapter, /PROFILE_PERSISTENCE_CONCURRENCY_CONFLICT/);
assert.match(adapter, /assertTenantDocument\(working, this\.tenantId\)/);
assert.doesNotMatch(adapter, /\bfs\b|LocalJsonDatabase|TestFileProfileAnamnesisDocumentStore/);

console.log('[PASS] migration validation: Phase 3 PostgreSQL aggregate and adapter invariants are explicit');
