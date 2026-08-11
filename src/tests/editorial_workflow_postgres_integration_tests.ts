import assert from 'assert/strict';
import crypto from 'crypto';
import { Pool } from 'pg';
import {
  createEditorialServerRuntime,
  type IdentityEligibilityPort,
} from '../lib/editorial-workflow';
import {
  NodePostgresProvider,
  ProfileAnamnesisPostgresMigrator,
  type ActorScope,
  type ProfileAnamnesisConfiguration,
} from '../lib/profile-anamnesis';

const baseDatabaseUrl = process.env.PROFILE_ANAMNESIS_TEST_DATABASE_URL;
if (!baseDatabaseUrl) throw new Error('PROFILE_ANAMNESIS_TEST_DATABASE_URL is required; this lane never substitutes mocks');

const schemaName = `p4_${crypto.randomUUID().replaceAll('-', '')}`;
const schemaDatabaseUrl = scopedDatabaseUrl(baseDatabaseUrl, schemaName);
const admin = new Pool({ connectionString: baseDatabaseUrl, max: 2 });

const OWNER: ActorScope = { tenantId: 'tenant-p4-postgres', userId: 'owner-p4-postgres', roles: ['profile_owner'] };
const REVIEWER: ActorScope = { tenantId: OWNER.tenantId, userId: 'reviewer-p4-postgres', roles: ['identity_reviewer', 'editorial_reviewer', 'script_reviewer'] };
const identity: IdentityEligibilityPort = { requireEligible: async (_actor, profileId) => ({ id: `identity-${profileId}`, version: 1 }) };
const configuration: ProfileAnamnesisConfiguration = {
  mode: 'test', persistence: 'postgres', databaseUrl: schemaDatabaseUrl,
  databasePoolMax: 4, databaseStatementTimeoutMs: 5_000, migrationMode: 'apply',
  developmentDemoActor: false, alphaLocalDemo: false, deterministicModelDemo: true,
  liveProviderValidation: false,
};
const passed: string[] = [];

async function main() {
  await admin.query(`CREATE SCHEMA ${schemaName}`);
  try {
    const databaseA = provider();
    const migrator = new ProfileAnamnesisPostgresMigrator(databaseA);
    const state = await migrator.migrate();
    assert.equal(state.applied.length, 12);
    pass('clean schema applies migrations 0001-0012');

    const runtimeA = await createEditorialServerRuntime({ actor: OWNER, configuration, database: databaseA, identityEligibility: identity });
    let workspace = await runtimeA.application.startRun(OWNER, startCommand());
    const runId = workspace.runs[0].id;
    const corroborationTask = workspace.pendingReviews.find((task) => task.gateId === 'corroboration_gate');
    assert(corroborationTask);
    assert(workspace.sources.every((sourceRecord) => sourceRecord.verificationStatus === 'manual_unverified'));
    assert(workspace.sources.every((sourceRecord) => sourceRecord.mock === false));
    assert.equal(workspace.evidence.length, 2);
    assert.equal(workspace.policyDecisions.length, 1);
    pass('real-source candidate persists as unverified and suspends on a durable corroboration ReviewTask');
    workspace = await runtimeA.application.resolveCorroboration(REVIEWER, {
      commandId: 'postgres-corroboration-001', profileId: workspace.profileId,
      graphRunId: runId, reviewTaskId: corroborationTask.id, action: 'edit_and_approve',
      verifiedSourceIds: workspace.sources.map((sourceRecord) => sourceRecord.id),
      notes: 'BBC Sport y The Guardian Sport contrastadas por revisión humana.',
    });
    const editorialTask = workspace.pendingReviews.find((task) => task.gateId === 'editorial_approval_gate');
    assert(editorialTask);
    assert.equal(workspace.sources.length, 2);
    assert.equal(workspace.claims[0].status, 'corroborated');
    pass('PostgreSQL runtime A persists sources, claims, candidate, note, graph events and editorial ReviewTask');
    await runtimeA.close();
    await databaseA.close();

    const databaseB = provider();
    const runtimeB = await createEditorialServerRuntime({ actor: REVIEWER, configuration, database: databaseB, identityEligibility: identity });
    workspace = await runtimeB.application.retrieveWorkspace(REVIEWER, 'profile-p4-postgres');
    assert.equal(workspace.runs[0].id, runId);
    assert.equal(workspace.sources[0].mock, false);
    assert.equal(workspace.evidence.length, 2);
    assert.equal(workspace.policyDecisions.length, 1);
    const restoredEditorialTask = workspace.pendingReviews.find((task) => task.gateId === 'editorial_approval_gate');
    assert.equal(restoredEditorialTask?.id, editorialTask.id);
    pass('runtime B reconstructs the exact run and pending editorial ReviewTask');

    workspace = await runtimeB.application.resolveEditorialReview(REVIEWER, {
      commandId: 'postgres-editorial-approve-001', profileId: workspace.profileId,
      graphRunId: runId, reviewTaskId: restoredEditorialTask!.id, action: 'approve',
    });
    const scriptTask = workspace.pendingReviews.find((task) => task.gateId === 'script_approval_gate');
    assert(scriptTask);
    assert.equal(workspace.scriptDrafts.length, 1);
    pass('editorial approval resumes the restored graph and persists a script ReviewTask');
    await runtimeB.close();
    await databaseB.close();

    const databaseC = provider();
    const runtimeC = await createEditorialServerRuntime({ actor: REVIEWER, configuration, database: databaseC, identityEligibility: identity });
    workspace = await runtimeC.application.resolveScriptReview(REVIEWER, {
      commandId: 'postgres-script-approve-001', profileId: workspace.profileId,
      graphRunId: runId, reviewTaskId: scriptTask.id, action: 'approve',
    });
    assert.equal(workspace.runs[0].status, 'completed');
    assert.equal(workspace.scriptVersions.length, 1);
    assert.equal(workspace.scriptVersions[0].immutableHash.length, 64);
    pass('runtime C approves and persists exactly one immutable ScriptVersion');

    const counts = await databaseC.query<{ documents: string; runs: string; reviews: string }>(
      `SELECT
         (SELECT count(*)::text FROM editorial_documents) AS documents,
         (SELECT count(*)::text FROM graph_runs WHERE graph_id='editorial_vertical_slice') AS runs,
         (SELECT count(*)::text FROM review_tasks WHERE graph_run_id=$1) AS reviews`,
      [runId],
    );
    assert.deepEqual(counts.rows[0], { documents: '1', runs: '1', reviews: '3' });
    pass('normalized graph and ReviewTask rows coexist with one tenant aggregate');
    await runtimeC.close();
    await databaseC.close();

    const server = await admin.query<{ server_version: string }>('SHOW server_version');
    console.log(`PostgreSQL execution: server ${server.rows[0]?.server_version}; isolated schema ${schemaName}`);
    for (const name of passed) console.log(`[PASS] ${name}`);
    console.log(`Phase 4 real PostgreSQL integration tests: ${passed.length} passed, 0 failed.`);
  } finally {
    await admin.query(`DROP SCHEMA ${schemaName} CASCADE`);
    await admin.end();
  }
}

function provider() { return new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 3 })); }

function startCommand() {
  return {
    commandId: 'postgres-editorial-start-001', profileId: 'profile-p4-postgres',
    sources: [
      source(
        "Hamilton's first Ferrari win a statement to himself and rest of F1",
        'BBC Sport',
        'https://www.bbc.com/sport/formula1/articles/c621q2l6lz5o?at_medium=RSS&at_campaign=rss',
        '2026-06-14T19:29:34.000Z',
        'BBC Sport informó que la victoria de Lewis Hamilton en Barcelona fue su primera con Ferrari y la describió como una reivindicación después de una etapa de dudas.',
      ),
      source(
        '‘You always have it’: Hamilton breaks F1 Ferrari drought but admits he doubted himself',
        'The Guardian Sport',
        'https://www.theguardian.com/sport/2026/jun/14/you-always-have-it-hamilton-breaks-f1-ferrari-drought-but-admits-he-doubted-himself',
        '2026-06-14T20:21:51.000Z',
        'The Guardian informó que Hamilton terminó su sequía de victorias con Ferrari en España y reconoció que había dudado de su capacidad de volver a ganar.',
      ),
    ],
    claims: [{ text: 'Lewis Hamilton logró su primera victoria con Ferrari en Fórmula 1 en Barcelona y reconoció que había dudado de su capacidad de volver a ganar.', evidenceIndexes: [0, 1] }],
    note: {
      headline: 'Lo que una victoria no borra: rendimiento, duda y evidencia',
      summary: 'Dos coberturas independientes describen la victoria de Hamilton con Ferrari y las dudas que él mismo expresó.',
      whyItMatters: 'Permite hablar de confianza y rendimiento sin convertir una declaración personal en un diagnóstico psicológico.',
      angle: 'Separar el dato deportivo, la declaración del piloto y la interpretación editorial.',
      stance: 'La recuperación competitiva no prueba por sí sola una transformación psicológica completa.',
      counterArgument: 'Una victoria sí puede funcionar como evidencia conductual de adaptación bajo presión, aunque no explique todo el proceso.',
      safetyNotes: ['No diagnosticar a Hamilton ni atribuir causas clínicas a sus declaraciones.'],
    },
  };
}

function source(title: string, sourceName: string, sourceUrl: string, publishedAt: string, evidenceText: string) {
  return { title, sourceName, sourceUrl, publishedAt, verificationStatus: 'manual_unverified', evidenceKind: 'paraphrase', evidenceText, mock: false };
}

function scopedDatabaseUrl(value: string, schema: string): string {
  const url = new URL(value); url.searchParams.set('options', `-c search_path=${schema}`); return url.toString();
}
function pass(name: string) { passed.push(name); }
void main();
