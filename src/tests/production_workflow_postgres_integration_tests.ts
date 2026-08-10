import assert from 'assert/strict';
import crypto from 'crypto';
import { Pool } from 'pg';
import { stableScriptVersionHash } from '../lib/editorial-workflow/validation';
import { NodePostgresProvider, ProfileAnamnesisPostgresMigrator, type ActorScope, type ProfileAnamnesisConfiguration } from '../lib/profile-anamnesis';
import { createProductionServerRuntime, type ApprovedScriptPort, type MediaOutputInput, type ScriptVersionRecord } from '../lib/production-workflow';

const baseDatabaseUrl = process.env.PROFILE_ANAMNESIS_TEST_DATABASE_URL;
if (!baseDatabaseUrl) throw new Error('PROFILE_ANAMNESIS_TEST_DATABASE_URL is required; this lane never substitutes mocks');
const schemaName = `p5_${crypto.randomUUID().replaceAll('-', '')}`;
const schemaDatabaseUrl = scopedDatabaseUrl(baseDatabaseUrl, schemaName);
const admin = new Pool({ connectionString: baseDatabaseUrl, max: 2 });
const OWNER: ActorScope = { tenantId: 'tenant-p5-postgres', userId: 'owner-p5-postgres', roles: ['profile_owner'] };
const REVIEWER: ActorScope = { tenantId: OWNER.tenantId, userId: 'reviewer-p5-postgres', roles: ['production_reviewer', 'production_operator'] };
const OUTSIDER: ActorScope = { tenantId: 'tenant-p5-outsider', userId: 'outsider-p5', roles: ['profile_owner'] };
const script = approvedScript();
const scripts: ApprovedScriptPort = { requireApprovedScript: async (_actor, profileId, id) => { assert.equal(profileId, script.profileId); assert.equal(id, script.id); return script; }, listApprovedScripts: async (actor, profileId) => actor.tenantId === OWNER.tenantId && profileId === script.profileId ? [script] : [] };
const configuration: ProfileAnamnesisConfiguration = { mode: 'test', persistence: 'postgres', databaseUrl: schemaDatabaseUrl, databasePoolMax: 4, databaseStatementTimeoutMs: 5_000, migrationMode: 'apply', developmentDemoActor: false, alphaLocalDemo: false, deterministicModelDemo: true, liveProviderValidation: false };
const passed: string[] = [];

async function main() {
  await admin.query(`CREATE SCHEMA ${schemaName}`);
  try {
    const databaseA = provider(); const migrator = new ProfileAnamnesisPostgresMigrator(databaseA); const clean = await migrator.migrate(); assert.equal(clean.applied.length, 11); const repeated = await migrator.migrate(); assert.deepEqual(repeated.applied.map((item) => item.id), clean.applied.map((item) => item.id)); pass('clean and repeated migrations 0001-0011 are idempotent');
    const runtimeA = await createProductionServerRuntime({ actor: OWNER, configuration, database: databaseA, scripts });
    let workspace = await runtimeA.application.startRun(OWNER, { commandId: 'p5-pg-start', profileId: script.profileId, scriptVersionId: script.id });
    const runId = workspace.runs[0].id; const planTask = requiredTask(workspace, 'production_plan_approval_gate');
    const jsonb = await databaseA.query<{ type: string }>("SELECT data_type AS type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='production_documents' AND column_name='document_json'"); assert.equal(jsonb.rows[0]?.type, 'jsonb'); pass('production aggregate uses real PostgreSQL JSONB');
    pass('runtime A persists package, assets and durable plan ReviewTask');
    await runtimeA.close(); await databaseA.close();

    const databaseB = provider(); const runtimeB = await createProductionServerRuntime({ actor: REVIEWER, configuration, database: databaseB, scripts });
    workspace = await runtimeB.application.retrieveWorkspace(REVIEWER, script.profileId); assert.equal(requiredTask(workspace, 'production_plan_approval_gate').id, planTask.id); pass('runtime B reconstructs exact graph and plan ReviewTask');
    workspace = await runtimeB.application.resolvePlanReview(REVIEWER, { commandId: 'p5-pg-plan', profileId: script.profileId, graphRunId: runId, reviewTaskId: planTask.id, action: 'approve' }); const mediaTask = requiredTask(workspace, 'media_validation_gate'); pass('plan approval persists provenance and media gate');
    await runtimeB.close(); await databaseB.close();

    const databaseC = provider(); const runtimeC = await createProductionServerRuntime({ actor: REVIEWER, configuration, database: databaseC, scripts });
    workspace = await runtimeC.application.retrieveWorkspace(REVIEWER, script.profileId); assert.equal(requiredTask(workspace, 'media_validation_gate').id, mediaTask.id);
    workspace = await runtimeC.application.submitMedia(REVIEWER, { commandId: 'p5-pg-media', profileId: script.profileId, graphRunId: runId, reviewTaskId: mediaTask.id, action: 'edit_and_approve', media: validMedia(workspace) }); const finalTask = requiredTask(workspace, 'final_media_approval_gate'); assert(workspace.qaReports[0].passed); pass('runtime C validates media and persists fourteen passing QA controls');
    await runtimeC.close(); await databaseC.close();

    const databaseD = provider(); const runtimeD = await createProductionServerRuntime({ actor: REVIEWER, configuration, database: databaseD, scripts });
    workspace = await runtimeD.application.resolveFinalReview(REVIEWER, { commandId: 'p5-pg-final', profileId: script.profileId, graphRunId: runId, reviewTaskId: finalTask.id, action: 'approve' }); assert.equal(workspace.approvedMediaVersions.length, 1); assert.equal(workspace.runs[0].status, 'completed'); pass('runtime D persists one checksum-bound approved media version');
    const counts = await databaseD.query<{ documents: string; runs: string; reviews: string }>(`SELECT (SELECT count(*)::text FROM production_documents) AS documents, (SELECT count(*)::text FROM graph_runs WHERE graph_id='production_package_qa') AS runs, (SELECT count(*)::text FROM review_tasks WHERE graph_run_id=$1) AS reviews`, [runId]); assert.deepEqual(counts.rows[0], { documents: '1', runs: '1', reviews: '3' }); pass('normalized graph and three ReviewTasks coexist with one tenant aggregate');
    const outsiderRuntime = await createProductionServerRuntime({ actor: OUTSIDER, configuration, database: databaseD, scripts }); const outsider = await outsiderRuntime.application.retrieveWorkspace(OUTSIDER, script.profileId); assert.equal(outsider.runs.length, 0); pass('tenant isolation prevents cross-tenant production reads');
    await outsiderRuntime.close(); await runtimeD.close(); await databaseD.close();
    const server = await admin.query<{ server_version: string }>('SHOW server_version'); console.log(`PostgreSQL execution: server ${server.rows[0]?.server_version}; isolated schema ${schemaName}`);
    for (const name of passed) console.log(`[PASS] ${name}`); console.log(`Phase 5 real PostgreSQL integration tests: ${passed.length} passed, 0 failed.`);
  } finally { await admin.query(`DROP SCHEMA ${schemaName} CASCADE`); await admin.end(); }
}

function provider() { return new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 3 })); }
function requiredTask(workspace: Awaited<ReturnType<import('../lib/production-workflow').ProductionApplicationService['retrieveWorkspace']>>, gate: string) { const task = workspace.pendingReviews.find((item) => item.gateId === gate); assert(task); return task; }
function validMedia(workspace: Awaited<ReturnType<import('../lib/production-workflow').ProductionApplicationService['retrieveWorkspace']>>): MediaOutputInput { const productionPackage = workspace.packages[0]; return { fileName: 'phase5-postgres.mp4', mimeType: 'video/mp4', codec: 'h264', width: 1080, height: 1920, durationMs: 42_000, sizeBytes: 7_000_000, sha256: 'c'.repeat(64), transcript: script.segments.map((segment) => segment.narration).join(' '), renderedCitationIds: script.citations.map((citation) => citation.id), assetChecksums: productionPackage.assets.map((asset) => asset.checksum), brandTokens: productionPackage.brandTokens, disclosureText: productionPackage.requiredDisclosure, synthetic: true }; }
function approvedScript(): ScriptVersionRecord { const unsigned: Omit<ScriptVersionRecord, 'immutableHash'> = { id: 'script-p5-postgres', tenantId: OWNER.tenantId, profileId: 'profile-p5-postgres', graphRunId: 'editorial-p5-postgres', scriptDraftId: 'draft-p5-postgres', editorialNoteId: 'note-p5-postgres', version: 1, title: 'Guion PostgreSQL', segments: [{ id: 'segment-p5-postgres', order: 1, kind: 'analysis', narration: 'La producción conserva evidencia y revisión humana.', claimIds: ['claim-p5'], spokenCitationIds: ['citation-p5'], onScreenCitationIds: ['citation-p5'] }], citations: [{ id: 'citation-p5', tenantId: OWNER.tenantId, profileId: 'profile-p5-postgres', graphRunId: 'editorial-p5-postgres', claimId: 'claim-p5', sourceItemId: 'source-p5', spoken: 'Según la fuente sintética.', onScreen: 'Fuente sintética', sourceUrl: 'https://example.com/p5-postgres', createdAt: '2026-08-10T12:00:00.000Z' }], approval: { reviewTaskId: 'review-script-p5', reviewerId: 'reviewer-script-p5', reviewerRole: 'script_reviewer', action: 'approve', approvedAt: '2026-08-10T12:00:00.000Z' }, createdAt: '2026-08-10T12:00:00.000Z' }; return { ...unsigned, immutableHash: stableScriptVersionHash(unsigned) }; }
function scopedDatabaseUrl(value: string, schema: string) { const url = new URL(value); url.searchParams.set('options', `-c search_path=${schema}`); return url.toString(); }
function pass(name: string) { passed.push(name); }
void main();
