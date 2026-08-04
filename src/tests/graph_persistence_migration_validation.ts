import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { PHASE2_LOCAL_MIGRATIONS } from '../lib/graph-kernel/persistence';

const migrationPath = path.join(process.cwd(), 'db', 'migrations', 'graph-kernel', '0001_phase2_persistence.sql');
const sql = fs.readFileSync(migrationPath, 'utf-8');

const requiredTables = [
  'graph_definitions',
  'graph_runs',
  'execution_events',
  'node_runs',
  'checkpoints',
  'review_tasks',
  'idempotency_records',
  'call_records',
  'usage_records',
];

for (const table of requiredTables) {
  assert.match(sql, new RegExp(`CREATE TABLE ${table} \\(`), `Missing table ${table}`);
}

assert.match(sql, /PRIMARY KEY \(tenant_id, graph_id, graph_version\)/, 'Graph definition version identity must be immutable');
assert.match(sql, /UNIQUE \(graph_run_id, sequence\)/, 'Events must be unique per graph run sequence');
assert.match(sql, /PRIMARY KEY \(tenant_id, idempotency_key\)/, 'Idempotency must be tenant scoped');
assert.match(sql, /cost_micros numeric\(30,0\) NOT NULL/, 'Financial cost must use integer micros');
assert.equal(PHASE2_LOCAL_MIGRATIONS[0].version, 1);
assert.equal(PHASE2_LOCAL_MIGRATIONS[0].id, '0001_phase2_graph_kernel_persistence');

console.log('[PASS] migration validation: Phase 2 SQL migration contains required tables and invariants');
