import assert from 'assert/strict';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { Pool } from 'pg';
import {
  createProfileAnamnesisServerRuntime,
  NodePostgresProvider,
  ProfileAnamnesisPostgresMigrator,
  checkProfileAnamnesisPostgresHealth,
  type ActorScope,
  type CurrentInterviewProjection,
  type ProfileAnamnesisConfiguration,
} from '../lib/profile-anamnesis';

const baseDatabaseUrl = process.env.PROFILE_ANAMNESIS_DATABASE_URL;
const containerName = process.env.IMPULSO_ALPHA_POSTGRES_CONTAINER;
if (!baseDatabaseUrl || !containerName) {
  throw new Error('Run this smoke lane through npm.cmd run alpha:smoke so the isolated Alpha environment is configured.');
}

const schemaName = `alpha_smoke_${crypto.randomUUID().replaceAll('-', '')}`;
const schemaDatabaseUrl = scopedDatabaseUrl(baseDatabaseUrl, schemaName);
const OWNER: ActorScope = {
  tenantId: `tenant-alpha-smoke-${crypto.randomUUID()}`,
  userId: 'alpha-smoke-owner',
  roles: ['profile_owner'],
};
const REVIEWER: ActorScope = {
  tenantId: OWNER.tenantId,
  userId: 'alpha-smoke-reviewer',
  roles: ['identity_reviewer'],
};
const OTHER_TENANT: ActorScope = {
  tenantId: `tenant-alpha-other-${crypto.randomUUID()}`,
  userId: 'alpha-other-owner',
  roles: ['profile_owner'],
};
const configuration: ProfileAnamnesisConfiguration = {
  mode: 'development',
  persistence: 'postgres',
  databaseUrl: schemaDatabaseUrl,
  databasePoolMax: 4,
  databaseStatementTimeoutMs: 15_000,
  migrationMode: 'validate',
  developmentDemoActor: true,
  alphaLocalDemo: true,
  deterministicModelDemo: true,
  liveProviderValidation: false,
};

async function main(): Promise<void> {
  assertAlphaContainer();
  const unrelatedBefore = unrelatedContainerState();
  let schemaCreated = false;
  try {
    await createSchema();
    schemaCreated = true;
    await migrationAndHealthChecks();

    const runtimeA = await createProfileAnamnesisServerRuntime({ actor: OWNER, configuration });
    const profileA = await runtimeA.application.createProfile(OWNER, {
      commandId: 'alpha-smoke-create-profile-a',
      name: 'Alpha Smoke Profile A',
    });
    let projection = await runtimeA.application.startAnamnesis(OWNER, {
      commandId: 'alpha-smoke-start-profile-a',
      profileId: profileA.id,
      locale: 'es',
    });
    projection = await answer(runtimeA.application, projection, 'Mi propósito es convertir evidencia compleja en decisiones claras.', 'alpha-smoke-answer-1');
    projection = await answer(runtimeA.application, projection, 'Ayudo a equipos pequeños a pasar de la confusión a un criterio responsable.', 'alpha-smoke-answer-2');
    assert.equal(projection.turns.length, 2);
    assert(projection.session && projection.pendingQuestion);
    const persistedSessionId = projection.session.id;
    const persistedQuestionId = projection.pendingQuestion.id;
    await runtimeA.close();
    pass('Profile A and two interview answers were committed to real PostgreSQL');

    restartAlphaContainer();

    const runtimeB = await createProfileAnamnesisServerRuntime({ actor: OWNER, configuration });
    projection = await runtimeB.application.retrieveCurrentInterviewState(OWNER, profileA.id);
    assert.equal(projection.session?.id, persistedSessionId);
    assert.equal(projection.pendingQuestion?.id, persistedQuestionId);
    assert.equal(projection.turns.length, 2);
    pass('container stop/start restored the exact session and next question');

    const remainingAnswers = [
      'La voz debe ser clara, sobria y responsable con la seguridad.',
      'Los valores centrales son rigor, cuidado y honestidad.',
      'La identidad visual debe ser serena, accesible y sin artificios.',
      'Las fuentes deben ser verificables, trazables y transparentes.',
    ];
    for (let index = 0; index < remainingAnswers.length && !projection.draft; index += 1) {
      projection = await answer(
        runtimeB.application,
        projection,
        remainingAnswers[index] as string,
        `alpha-smoke-answer-${index + 3}`,
      );
    }
    assert(projection.session && projection.draft && projection.pendingReview);
    assert.equal(projection.pendingReview.gateId, 'identity_draft_submission_gate');
    projection = await runtimeB.application.submitIdentityForReview(OWNER, {
      commandId: 'alpha-smoke-submit-draft',
      profileId: profileA.id,
      sessionId: projection.session.id,
      graphRunId: projection.session.graphRunId,
      draftId: projection.draft.id,
      reviewTaskId: projection.pendingReview.id,
    });
    assert(projection.session && projection.draft && projection.pendingReview);
    const originalDraftId = projection.draft.id;
    projection = await runtimeB.application.resolveIdentityReview(REVIEWER, {
      commandId: 'alpha-smoke-request-revision',
      profileId: profileA.id,
      sessionId: projection.session.id,
      graphRunId: projection.session.graphRunId,
      reviewTaskId: projection.pendingReview.id,
      action: 'request_revision',
      notes: 'purpose: precisar el resultado prometido.',
    });
    assert(projection.session && projection.draft && projection.pendingReview);
    assert.notEqual(projection.draft.id, originalDraftId);
    assert.equal(projection.draft.parentDraftId, originalDraftId);
    projection = await runtimeB.application.resolveIdentityReview(REVIEWER, {
      commandId: 'alpha-smoke-approve-revision',
      profileId: profileA.id,
      sessionId: projection.session.id,
      graphRunId: projection.session.graphRunId,
      reviewTaskId: projection.pendingReview.id,
      action: 'approve',
      notes: 'Revisión Alpha determinista completada.',
    });
    assert(projection.approvedIdentity);
    const approvedIdentityId = projection.approvedIdentity.id;
    pass('draft revision and durable approval completed deterministically');

    const profileB = await runtimeB.application.createProfile(OWNER, {
      commandId: 'alpha-smoke-create-profile-b',
      name: 'Alpha Smoke Profile B',
    });
    const profileBState = await runtimeB.application.retrieveCurrentInterviewState(OWNER, profileB.id);
    assert.equal(profileBState.session, undefined);
    assert.equal(profileBState.turns.length, 0);
    assert.equal(profileBState.draft, undefined);
    const otherTenantRuntime = await createProfileAnamnesisServerRuntime({ actor: OTHER_TENANT, configuration });
    assert.equal((await otherTenantRuntime.application.listProfiles(OTHER_TENANT)).length, 0);
    await otherTenantRuntime.close();
    await runtimeB.close();
    pass('Profile B and another tenant cannot expose Profile A interview state');

    restartAlphaContainer();

    const runtimeC = await createProfileAnamnesisServerRuntime({ actor: OWNER, configuration });
    const restoredApproved = await runtimeC.application.retrieveCurrentInterviewState(OWNER, profileA.id);
    assert.equal(restoredApproved.approvedIdentity?.id, approvedIdentityId);
    assert.equal(restoredApproved.profile.status, 'eligible');
    assert.equal((await runtimeC.application.listProfileIdentityVersions(OWNER, profileA.id)).length, 1);
    await runtimeC.close();
    pass('second stop/start restored the immutable approved identity and version history');

    assert.deepEqual(unrelatedContainerState(), unrelatedBefore);
    pass('n8n and every unrelated container retained its start and restart state');
    console.log('Alpha 0.3 real PostgreSQL smoke: 6 passed, 0 failed.');
  } finally {
    ensureAlphaContainerRunning();
    if (schemaCreated) await dropSchema();
  }
}

async function migrationAndHealthChecks(): Promise<void> {
  const database = new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 2 }));
  try {
    const migrator = new ProfileAnamnesisPostgresMigrator(database);
    const first = await migrator.migrate();
    const repeated = await migrator.migrate();
    assert.deepEqual(repeated.applied.map((item) => item.id), first.applied.map((item) => item.id));
    await migrator.validate();
    const health = await checkProfileAnamnesisPostgresHealth(database);
    assert.equal(health.ok, true);
    assert(health.checks.every((check) => check.ok));
    pass('clean setup, repeated setup, migration validation, and health detection passed');
  } finally {
    await database.close();
  }
}

async function answer(
  application: Awaited<ReturnType<typeof createProfileAnamnesisServerRuntime>>['application'],
  projection: CurrentInterviewProjection,
  text: string,
  clientAnswerId: string,
): Promise<CurrentInterviewProjection> {
  assert(projection.session && projection.pendingQuestion && projection.pendingReview);
  return application.submitInterviewAnswer(OWNER, {
    profileId: projection.profile.id,
    sessionId: projection.session.id,
    graphRunId: projection.session.graphRunId,
    reviewTaskId: projection.pendingReview.id,
    answer: {
      kind: 'text',
      text,
      clientAnswerId,
      questionId: projection.pendingQuestion.id,
    },
  });
}

async function createSchema(): Promise<void> {
  const pool = new Pool({ connectionString: baseDatabaseUrl, max: 1 });
  try { await pool.query(`CREATE SCHEMA "${schemaName}"`); } finally { await pool.end(); }
}

async function dropSchema(): Promise<void> {
  const pool = new Pool({ connectionString: baseDatabaseUrl, max: 1 });
  try { await pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`); } finally { await pool.end(); }
}

function scopedDatabaseUrl(value: string, schema: string): string {
  const url = new URL(value);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return url.toString();
}

function assertAlphaContainer(): void {
  const labels = docker([
    'container',
    'inspect',
    '--format',
    '{{ index .Config.Labels "com.impulso.environment" }}|{{ index .Config.Labels "com.impulso.project" }}',
    containerName as string,
  ]).trim();
  assert.equal(labels, 'alpha-0.1-local|impulso');
}

function restartAlphaContainer(): void {
  assertAlphaContainer();
  docker(['container', 'stop', '--time', '20', containerName as string]);
  docker(['container', 'start', containerName as string]);
  waitForHealthyContainer();
}

function ensureAlphaContainerRunning(): void {
  try {
    const state = docker(['container', 'inspect', '--format', '{{.State.Status}}', containerName as string]).trim();
    if (state !== 'running') docker(['container', 'start', containerName as string]);
    waitForHealthyContainer();
  } catch {
    // Preserve the original failure. The operator can recover with alpha:setup.
  }
}

function waitForHealthyContainer(): void {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const state = docker([
      'container',
      'inspect',
      '--format',
      '{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}',
      containerName as string,
    ]).trim();
    if (state === 'running|healthy') return;
    execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Start-Sleep -Milliseconds 500']);
  }
  throw new Error('Alpha PostgreSQL did not become healthy after restart.');
}

function unrelatedContainerState(): Record<string, { startedAt: string; restartCount: number; status: string }> {
  const ids = docker(['container', 'ls', '--all', '--quiet']).split(/\r?\n/).filter(Boolean);
  const state: Record<string, { startedAt: string; restartCount: number; status: string }> = {};
  for (const id of ids) {
    const details = JSON.parse(docker(['container', 'inspect', id])) as Array<{
      Id: string;
      Name: string;
      RestartCount: number;
      State: { StartedAt: string; Status: string };
    }>;
    const item = details[0];
    if (!item || item.Name === `/${containerName}`) continue;
    state[item.Id] = {
      startedAt: item.State.StartedAt,
      restartCount: item.RestartCount,
      status: item.State.Status,
    };
  }
  return state;
}

function docker(args: string[]): string {
  return execFileSync('docker.exe', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function pass(name: string): void {
  console.log(`[PASS] ${name}`);
}

void main();
