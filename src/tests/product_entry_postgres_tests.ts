import assert from 'assert/strict';
import crypto from 'crypto';
import { Pool } from 'pg';
import { NodePostgresProvider, ProfileAnamnesisPostgresMigrator } from '../lib/profile-anamnesis';
import { LocalUatIdentityVerifier, ProductEntryApplicationService, ProductSessionService, readProductEntryConfiguration } from '../lib/product-entry';

const baseDatabaseUrl = process.env.PROFILE_ANAMNESIS_TEST_DATABASE_URL;
if (!baseDatabaseUrl) throw new Error('PROFILE_ANAMNESIS_TEST_DATABASE_URL is required');
const schemaName = `cx5_${crypto.randomUUID().replaceAll('-', '')}`;
const scopedUrl = scopedDatabaseUrl(baseDatabaseUrl, schemaName);
const admin = new Pool({ connectionString: baseDatabaseUrl, max: 2 });
const passed: string[] = [];

async function main() {
  assert.match(schemaName, /^cx5_[a-f0-9]{32}$/);
  await admin.query(`CREATE SCHEMA ${schemaName}`);
  try {
    const database = new NodePostgresProvider(new Pool({ connectionString: scopedUrl, max: 3 }));
    const migrator = new ProfileAnamnesisPostgresMigrator(database);
    const clean = await migrator.migrate(); assert.equal(clean.applied.length, 13); pass('clean schema applies migrations 0001-0013');
    const repeated = await migrator.migrate(); assert.deepEqual(repeated.expected, clean.expected); pass('repeated migration is idempotent');
    const tables = await database.query<{ count: string }>("SELECT count(*)::text AS count FROM information_schema.tables WHERE table_schema=current_schema() AND table_name IN ('impulso_users','impulso_external_identities','impulses','impulse_memberships','impulse_profiles','impulso_auth_sessions','impulse_file_manifests','legacy_profile_claims')"); assert.equal(tables.rows[0].count, '8'); pass('product catalog tables exist in real PostgreSQL');
    const configuration = readProductEntryConfiguration({ PROFILE_ANAMNESIS_MODE: 'development', PROFILE_ANAMNESIS_UAT_LOCAL_DEMO: 'true', IMPULSO_PRODUCT_ENTRY_GATE: 'true', IMPULSO_AUTH_LOCAL_UAT: 'true' });
    const verifier = new LocalUatIdentityVerifier(configuration); const identity = await verifier.verify();
    const sessions = new ProductSessionService(database, configuration); const created = await sessions.create(identity); assert.equal(created.session.user.id, 'user-uat-cali-20260810'); pass('local UAT identity maps to stable internal User');
    assert(await sessions.read(created.token)); pass('opaque session is readable before expiry');
    await assert.rejects(() => sessions.assertCsrf(created.token, 'wrong')); pass('invalid CSRF fails closed');
    const application = new ProductEntryApplicationService(database); const initial = await application.list(created.session.user.id); assert.equal(initial.length, 1); assert.equal(initial[0].id, 'impulse-uat-cali-20260810'); pass('membership enumerates only the synthetic UAT Impulse');
    const newId = await application.create(created.session.user, { name: 'Synthetic PG gate', description: 'isolated schema', filePolicy: 'HYBRID' }); const after = await application.list(created.session.user.id); assert(after.some((item) => item.id === newId && item.maturity === 'Nuevo')); pass('Impulse creation persists graph-derived empty maturity');
    await application.markDriveState(created.session.user.id, newId, 'CONECTADO'); const connected = await application.list(created.session.user.id); assert(connected.some((item) => item.id === newId && item.driveState === 'CONECTADO' && item.syncState === 'PENDIENTE')); pass('verified Drive connection state updates only through authorized catalog service');
    await database.query("INSERT INTO impulso_users (user_id, display_name, status, created_at, updated_at) VALUES ('outsider-cx5','Outsider','active',now(),now())"); assert.equal((await application.list('outsider-cx5')).length, 0); await assert.rejects(() => application.assertRole('outsider-cx5', newId, ['viewer'])); pass('negative isolation prevents enumeration and access');
    await sessions.revoke(created.token); assert.equal(await sessions.read(created.token), undefined); pass('logout/revocation invalidates session');
    const legacy = await database.query<{ ownership_status: string; memberships: string }>("SELECT i.ownership_status, count(m.user_id)::text AS memberships FROM impulses i LEFT JOIN impulse_memberships m ON m.impulse_id=i.impulse_id WHERE i.impulse_id='impulse-legacy-dato-contra-relato' GROUP BY i.ownership_status"); assert.equal(legacy.rowCount, 0); pass('clean schema manufactures no legacy data or ownership');
    const server = await database.query<{ server_version: string }>('SHOW server_version'); console.log(`PostgreSQL execution: server ${server.rows[0].server_version}; isolated schema ${schemaName}`);
    await database.close();
    for (const name of passed) console.log(`[PASS] ${name}`);
    console.log(`Product entry real PostgreSQL tests: ${passed.length} passed, 0 failed.`);
  } finally { await admin.query(`DROP SCHEMA ${schemaName} CASCADE`); await admin.end(); }
}
function pass(name: string) { passed.push(name); }
function scopedDatabaseUrl(value: string, schema: string) { const url = new URL(value); url.searchParams.set('options', `-c search_path=${schema}`); return url.toString(); }
void main();
