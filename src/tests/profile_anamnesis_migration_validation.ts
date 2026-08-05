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
const operationalMigrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0003_phase3_operationalization.sql',
);
const migrationRunnerPath = path.join(
  process.cwd(),
  'src',
  'lib',
  'profile-anamnesis',
  'postgresMigrations.ts',
);
const operationalStorePath = path.join(
  process.cwd(),
  'src',
  'lib',
  'profile-anamnesis',
  'postgresOperationalStores.ts',
);
const runtimePath = path.join(
  process.cwd(),
  'src',
  'lib',
  'profile-anamnesis',
  'serverRuntime.ts',
);
const sql = fs.readFileSync(migrationPath, 'utf8');
const adapter = fs.readFileSync(adapterPath, 'utf8');
const operationalSql = fs.readFileSync(operationalMigrationPath, 'utf8');
const migrationRunner = fs.readFileSync(migrationRunnerPath, 'utf8');
const operationalStore = fs.readFileSync(operationalStorePath, 'utf8');
const runtime = fs.readFileSync(runtimePath, 'utf8');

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

assert.match(operationalSql, /ADD COLUMN source_checkpoint_id text/);
assert.match(operationalSql, /ADD COLUMN attempt integer/);
assert.match(operationalSql, /CREATE UNIQUE INDEX usage_records_checkpoint_idx/);
assert.match(migrationRunner, /pg_advisory_xact_lock/);
assert.match(migrationRunner, /checksum changed/);
assert.match(operationalStore, /OPTIMISTIC_CONCURRENCY_FAILURE/);
assert.match(operationalStore, /review_tasks/);
assert.match(operationalStore, /idempotency_records/);
assert.match(operationalStore, /usage_records/);
assert.doesNotMatch(runtime, /LocalJsonDatabase|TestFileProfileAnamnesisDocumentStore/);

console.log('[PASS] migration validation: Phase 3 PostgreSQL aggregate, operational stores, and runner invariants are explicit');
