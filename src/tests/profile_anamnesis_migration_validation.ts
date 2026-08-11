import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { profileAnamnesisMigrationChecksum } from '../lib/profile-anamnesis/postgresMigrations';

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
const modelGatewayMigrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0004_p3_ai_001_model_gateway.sql',
);
const liveValidationMigrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0005_p3_ai_002_live_validation.sql',
);
const providerDiagnosticsMigrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0006_p3_ai_002_provider_diagnostics.sql',
);
const zeroCostPolicyMigrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0007_p3_ai_002a_zero_cost_policy.sql',
);
const dynamicCatalogMigrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0008_p3_ai_002a_dynamic_model_catalog.sql',
);
const requestShapeRoutesMigrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0009_p3_ai_002a_request_shape_routes.sql',
);
const editorialMigrationPath = path.join(
  process.cwd(),
  'db',
  'migrations',
  'profile-anamnesis',
  '0010_phase4_editorial_vertical_slice.sql',
);
const sql = fs.readFileSync(migrationPath, 'utf8');
const adapter = fs.readFileSync(adapterPath, 'utf8');
const operationalSql = fs.readFileSync(operationalMigrationPath, 'utf8');
const migrationRunner = fs.readFileSync(migrationRunnerPath, 'utf8');
const operationalStore = fs.readFileSync(operationalStorePath, 'utf8');
const runtime = fs.readFileSync(runtimePath, 'utf8');
const modelGatewaySql = fs.readFileSync(modelGatewayMigrationPath, 'utf8');
const liveValidationSql = fs.readFileSync(liveValidationMigrationPath, 'utf8');
const providerDiagnosticsSql = fs.readFileSync(providerDiagnosticsMigrationPath, 'utf8');
const zeroCostPolicySql = fs.readFileSync(zeroCostPolicyMigrationPath, 'utf8');
const dynamicCatalogSql = fs.readFileSync(dynamicCatalogMigrationPath, 'utf8');
const requestShapeRoutesSql = fs.readFileSync(requestShapeRoutesMigrationPath, 'utf8');
const editorialSql = fs.readFileSync(editorialMigrationPath, 'utf8');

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
assert.equal(
  profileAnamnesisMigrationChecksum('SELECT 1;\r\nSELECT 2;\r\n'),
  profileAnamnesisMigrationChecksum('SELECT 1;\nSELECT 2;\n'),
);
assert.notEqual(
  profileAnamnesisMigrationChecksum('SELECT 1;\n'),
  profileAnamnesisMigrationChecksum('SELECT 2;\n'),
);
assert.match(operationalStore, /OPTIMISTIC_CONCURRENCY_FAILURE/);
assert.match(operationalStore, /review_tasks/);
assert.match(operationalStore, /idempotency_records/);
assert.match(operationalStore, /usage_records/);
assert.doesNotMatch(runtime, /LocalJsonDatabase|TestFileProfileAnamnesisDocumentStore/);

assert.match(modelGatewaySql, /CREATE TABLE model_credentials \(/);
assert.match(modelGatewaySql, /storage_mode text NOT NULL CHECK \(storage_mode IN \('session', 'encrypted'\)\)/);
assert.match(modelGatewaySql, /CREATE TABLE model_configurations \(/);
assert.match(modelGatewaySql, /per_run_spending_limit_micros numeric\(20,0\)/);
assert.match(modelGatewaySql, /pricing_json jsonb NOT NULL/);
assert.match(modelGatewaySql, /CREATE TABLE model_run_usage \(/);
assert.match(modelGatewaySql, /CREATE TABLE model_node_usage \(/);
assert.match(modelGatewaySql, /PRIMARY KEY \(tenant_id, user_id, credential_id\)/);
assert.match(modelGatewaySql, /FOREIGN KEY \(tenant_id, user_id, credential_id\)/);

assert.match(liveValidationSql, /ADD COLUMN unknown_pricing_acknowledged_at timestamptz/);
assert.match(liveValidationSql, /ADD COLUMN last_successful_live_smoke_at timestamptz/);
assert.match(liveValidationSql, /CREATE TABLE model_execution_audits \(/);
assert.match(liveValidationSql, /runtime_instance_id text NOT NULL/);
assert.match(liveValidationSql, /context_selection_json jsonb NOT NULL/);
assert.match(liveValidationSql, /cached_input_tokens integer/);
assert.match(liveValidationSql, /reasoning_tokens integer/);
assert.match(liveValidationSql, /estimated_cost_micros numeric\(20,0\)/);
assert.match(liveValidationSql, /provider_latency_ms integer NOT NULL/);
assert.doesNotMatch(liveValidationSql, /prompt_json|output_json|credential_id|secret|ciphertext/);
assert.match(providerDiagnosticsSql, /structured_output_failure_classes_json/);
assert.match(providerDiagnosticsSql, /finish_reason text/);
assert.match(providerDiagnosticsSql, /response_character_length integer/);
assert.match(providerDiagnosticsSql, /output_part_types_json jsonb/);
assert.doesNotMatch(providerDiagnosticsSql, /prompt_text|response_text|credential_id|api_key|authorization_header/i);
assert.match(zeroCostPolicySql, /paid_execution_approval_json jsonb/);
assert.match(zeroCostPolicySql, /upstream_provider text/);
assert.match(zeroCostPolicySql, /routing_metadata_json jsonb/);
assert.doesNotMatch(zeroCostPolicySql, /prompt_text|response_text|credential_id|api_key|authorization_header/i);
assert.match(dynamicCatalogSql, /CREATE TABLE model_catalog_snapshots \(/);
assert.match(dynamicCatalogSql, /PRIMARY KEY \(tenant_id, user_id, provider_id\)/);
assert.match(dynamicCatalogSql, /expires_at timestamptz NOT NULL/);
assert.match(dynamicCatalogSql, /catalog_json jsonb NOT NULL/);
assert.doesNotMatch(dynamicCatalogSql, /prompt_text|response_text|credential_id|api_key|authorization_header/i);
assert.match(requestShapeRoutesSql, /CREATE TABLE model_route_metadata_observations [(]/);
assert.match(requestShapeRoutesSql, /request_shape_id text NOT NULL/);
assert.match(requestShapeRoutesSql, /observation_json jsonb NOT NULL/);
assert.match(requestShapeRoutesSql, /PRIMARY KEY \(tenant_id, user_id, provider_id, model_id, request_shape_id, observed_at\)/);
assert.doesNotMatch(requestShapeRoutesSql, /prompt_text|response_text|credential_id|api_key|authorization_header/i);
assert.match(editorialSql, /CREATE TABLE editorial_documents \(/);
assert.match(editorialSql, /tenant_id text PRIMARY KEY/);
assert.match(editorialSql, /document_json jsonb NOT NULL/);
assert.match(editorialSql, /revision bigint NOT NULL DEFAULT 0/);
assert.match(migrationRunner, /0010_phase4_editorial_vertical_slice/);
assert.doesNotMatch(editorialSql, /credential|api_key|authorization_header|prompt_text|response_text/i);

console.log('[PASS] migration validation: Phase 3 aggregate, operational stores, BYOK persistence, and safe P3-AI-002 live audit persistence are explicit');
