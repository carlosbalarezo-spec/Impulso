import assert from 'assert/strict';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { GraphKernelError, type ExecutionEvent, type GraphRunSnapshot } from '../lib/graph-kernel';
import {
  Aes256GcmCipher,
  PostgresModelGatewayRepository,
  ServerSecretVault,
  disabledFallback,
  parseOpenRouterModelCatalog,
  parseOpenRouterEndpointMetadata,
  pricingApprovalFingerprint,
  selectRequestShapeCandidate,
  SYNTHETIC_ANAMNESIS_REQUEST_SHAPE,
} from '../lib/model-gateway';
import {
  createProfileAnamnesisGraphDefinition,
  createProfileAnamnesisServerRuntime,
  createActorResolver,
  NodePostgresProvider,
  PostgresProfileAnamnesisOperationalPersistence,
  ProfileAnamnesisPostgresMigrator,
  readProfileAnamnesisConfiguration,
  type ActorScope,
  type CurrentInterviewProjection,
  type ProfileAnamnesisConfiguration,
  type ProfileAnamnesisServerRuntime,
} from '../lib/profile-anamnesis';

const baseDatabaseUrl = process.env.PROFILE_ANAMNESIS_TEST_DATABASE_URL;
if (!baseDatabaseUrl) {
  throw new Error('PROFILE_ANAMNESIS_TEST_DATABASE_URL is required; this lane never substitutes SQLite or mocks');
}

const schemaName = `p3og_${crypto.randomUUID().replaceAll('-', '')}`;
const schemaDatabaseUrl = scopedDatabaseUrl(baseDatabaseUrl, schemaName);
const adminPool = new Pool({ connectionString: baseDatabaseUrl, max: 2 });

const OWNER: ActorScope = {
  tenantId: 'tenant-postgres-alpha',
  userId: 'user-postgres-owner',
  roles: ['profile_owner'],
};
const REVIEWER: ActorScope = {
  tenantId: OWNER.tenantId,
  userId: 'user-postgres-reviewer',
  roles: ['identity_reviewer'],
};
const OTHER_USER: ActorScope = {
  tenantId: OWNER.tenantId,
  userId: 'user-postgres-other',
  roles: ['profile_owner'],
};
const OTHER_TENANT: ActorScope = {
  tenantId: 'tenant-postgres-beta',
  userId: 'user-postgres-beta',
  roles: ['profile_owner'],
};

const configuration: ProfileAnamnesisConfiguration = {
  mode: 'test',
  persistence: 'postgres',
  databaseUrl: schemaDatabaseUrl,
  databasePoolMax: 4,
  databaseStatementTimeoutMs: 5_000,
  migrationMode: 'apply',
  developmentDemoActor: false,
  alphaLocalDemo: false,
  deterministicModelDemo: true,
  liveProviderValidation: false,
};

const passed: string[] = [];

async function main(): Promise<void> {
  await adminPool.query(`CREATE SCHEMA ${schemaName}`);
  try {
    await migrationTests();
    await modelGatewayPersistenceTests();
    await lifecycleReconstructionTests();
    await concurrencyAndIsolationTests();
    await failureModeTests();
    const version = await adminPool.query<{ server_version: string }>('SHOW server_version');
    console.log(`PostgreSQL execution: server ${version.rows[0]?.server_version}; isolated schema ${schemaName}`);
    for (const name of passed) console.log(`[PASS] ${name}`);
    console.log(`Profile Anamnesis real PostgreSQL integration tests: ${passed.length} passed, 0 failed.`);
  } finally {
    await adminPool.query(`DROP SCHEMA ${schemaName} CASCADE`);
    await adminPool.end();
  }
}

async function modelGatewayPersistenceTests(): Promise<void> {
  const database = new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 2 }));
  try {
    const repository = new PostgresModelGatewayRepository(database);
    const cipher = new Aes256GcmCipher({
      current: { id: 'postgres-test-key', key: new Uint8Array(32).fill(17) },
      previous: [],
    });
    const vault = new ServerSecretVault(repository, cipher);
    const credentialId = 'postgres-encrypted-credential';
    const secret = 'synthetic-postgres-secret-1234';
    const stored = await vault.store({
      scope: OWNER,
      providerId: 'openai',
      credentialId,
      secret,
      storageMode: 'encrypted',
      now: '2026-08-08T10:00:00.000Z',
    });
    assert(!JSON.stringify(stored).includes(secret));
    const row = await database.query<{ ciphertext: string | null; encryption_metadata: unknown }>(
      `SELECT ciphertext, encryption_metadata FROM model_credentials
       WHERE tenant_id=$1 AND user_id=$2 AND credential_id=$3`,
      [OWNER.tenantId, OWNER.userId, credentialId],
    );
    assert(row.rows[0]?.ciphertext && row.rows[0].ciphertext !== secret);
    assert(!JSON.stringify(row.rows[0]).includes(secret));
    pass('BYOK ciphertext and authenticated-encryption metadata persist without plaintext');

    const reconstructedVault = new ServerSecretVault(
      new PostgresModelGatewayRepository(database),
      new Aes256GcmCipher({
        current: { id: 'postgres-test-key', key: new Uint8Array(32).fill(17) },
        previous: [],
      }),
    );
    assert.equal(await reconstructedVault.resolve(OWNER, credentialId), secret);
    await expectKernelError(
      () => reconstructedVault.resolve({ ...OWNER, userId: OTHER_USER.userId }, credentialId),
      'CREDENTIAL_UNAVAILABLE',
    );
    pass('encrypted BYOK credential survives repository reconstruction and remains user scoped');

    const persistedPricing = {
      state: 'configured' as const, currency: 'USD' as const,
      inputMicrosPerMillionTokens: BigInt(120),
      outputMicrosPerMillionTokens: BigInt(340),
      source: 'synthetic-test', effectiveAt: '2026-08-08T10:00:00.000Z',
      verification: {
        providerId: 'openai' as const, modelId: 'synthetic-postgres-model', source: 'synthetic-provider-metadata',
        verifiedAt: '2026-08-08T10:00:00.000Z', expiresAt: '2026-08-09T10:00:00.000Z',
        status: 'PAID' as const, zeroCostEligible: false, existence: 'VERIFIED' as const,
        reachability: 'REACHABLE' as const, supportedParameters: ['structured_outputs'],
        contextWindowTokens: 128_000, zdrEligibility: 'UNKNOWN' as const,
      },
    };
    await repository.save({
      tenantId: OWNER.tenantId,
      userId: OWNER.userId,
      providerId: 'openai',
      credentialId,
      modelId: 'synthetic-postgres-model',
      reasoningLevel: 'deep',
      perRunSpendingLimitMicros: BigInt(1_000),
      warningThresholdBps: 8_000,
      pricing: persistedPricing,
      enabled: true,
      fallback: disabledFallback(),
      unknownPricingAcknowledgedAt: '2026-08-08T10:00:00.000Z',
      paidExecutionApproval: {
        providerId: 'openai', modelId: 'synthetic-postgres-model', reasoningLevel: 'deep',
        pricingFingerprint: pricingApprovalFingerprint(persistedPricing),
        perRunSpendingLimitMicros: BigInt(1_000), acknowledgedAt: '2026-08-08T10:00:00.000Z',
      },
      lastSuccessfulLiveSmokeAt: '2026-08-08T10:00:30.000Z',
      liveSmokeFingerprint: 'postgres-live-smoke-fingerprint',
      createdAt: '2026-08-08T10:00:00.000Z',
      updatedAt: '2026-08-08T10:00:00.000Z',
    });
    const reconstructedConfiguration = await new PostgresModelGatewayRepository(database).get(OWNER);
    assert.equal(reconstructedConfiguration?.perRunSpendingLimitMicros, BigInt(1_000));
    assert.equal(reconstructedConfiguration?.pricing.outputMicrosPerMillionTokens, BigInt(340));
    assert.equal(reconstructedConfiguration?.fallback.enabled, false);
    assert.equal(reconstructedConfiguration?.unknownPricingAcknowledgedAt, '2026-08-08T10:00:00.000Z');
    assert.equal(reconstructedConfiguration?.pricing.verification?.status, 'PAID');
    assert.equal(reconstructedConfiguration?.paidExecutionApproval?.perRunSpendingLimitMicros, BigInt(1_000));
    assert.equal(reconstructedConfiguration?.lastSuccessfulLiveSmokeAt, '2026-08-08T10:00:30.000Z');
    assert.equal(reconstructedConfiguration?.liveSmokeFingerprint, 'postgres-live-smoke-fingerprint');
    pass('provider selection, reasoning, pricing, budget, fallback, and live-smoke policy survive PostgreSQL reconstruction');

    await repository.recordExecution({
      id: 'postgres-live-audit-001',
      tenantId: OWNER.tenantId,
      userId: OWNER.userId,
      runtimeInstanceId: 'runtime-before-restart',
      profileId: 'profile-live-audit',
      graphRunId: 'run-live-audit',
      nodeId: 'adaptive-question',
      providerId: 'openai',
      modelId: 'synthetic-postgres-model',
      protocol: 'openai-responses',
      capability: 'adaptive_question',
      requestedReasoningLevel: 'deep',
      effectiveReasoningLevel: 'deep',
      reasoningPolicy: { effort: 'high' },
      contextSelection: {
        policyId: 'p3-ai-002-minimum-relevant-context-v1',
        includedRecordCounts: { evidence: 2, gaps: 1 },
        excludesOtherProfiles: true,
        excludesSecrets: true,
      },
      status: 'succeeded',
      attempts: 2,
      providerCalls: 2,
      repairAttempts: 1,
      schemaFailures: 1,
      structuredOutputFailureClasses: ['output_truncated'],
      unsupportedAssertionRejections: 0,
      evidenceReferenceValidationFailures: 0,
      schemaValidFirstResponse: false,
      outputSchemaValid: true,
      inputTokens: 40,
      outputTokens: 12,
      totalTokens: 52,
      providerInputTokens: 40,
      providerOutputTokens: 12,
      providerTotalTokens: 52,
      cachedInputTokens: 8,
      reasoningTokens: 4,
      estimatedCostMicros: BigInt(7),
      reconciledCostMicros: BigInt(7),
      pricingState: 'configured',
      pricingSource: 'synthetic-test',
      pricingEffectiveAt: '2026-08-08T10:00:00.000Z',
      budgetWarning: false,
      requestStartedAt: '2026-08-08T10:01:00.000Z',
      providerCompletedAt: '2026-08-08T10:01:00.080Z',
      validationCompletedAt: '2026-08-08T10:01:00.095Z',
      completedAt: '2026-08-08T10:01:00.100Z',
      latencyMs: 100,
      providerLatencyMs: 80,
      validationLatencyMs: 15,
      providerRequestId: 'safe-provider-request-id',
      maximumOutputTokens: 512,
      diagnosticSource: 'provider_response',
      providerHttpStatus: 200,
      providerModel: 'synthetic-postgres-model-version',
      upstreamProvider: 'synthetic-upstream',
      routingMetadata: { provider_slug: 'synthetic-route', zdr: false },
      candidateCount: 1,
      outputPartTypes: ['text'],
      providerContentType: 'application/json; charset=UTF-8',
      outputMimeType: 'application/json',
      finishReason: 'STOP',
      responseCharacterLength: 14,
      truncated: true,
      fallbackUsed: false,
    });
    const reconstructedAudits = await new PostgresModelGatewayRepository(database).listExecutions({
      scope: OWNER,
      graphRunId: 'run-live-audit',
      limit: 5,
    });
    assert.equal(reconstructedAudits.length, 1);
    assert.equal(reconstructedAudits[0]?.runtimeInstanceId, 'runtime-before-restart');
    assert.equal(reconstructedAudits[0]?.cachedInputTokens, 8);
    assert.equal(reconstructedAudits[0]?.reasoningTokens, 4);
    assert.equal(reconstructedAudits[0]?.reconciledCostMicros, BigInt(7));
    assert.equal(reconstructedAudits[0]?.contextSelection.excludesOtherProfiles, true);
    assert.equal(reconstructedAudits[0]?.providerCalls, 2);
    assert.deepEqual(reconstructedAudits[0]?.structuredOutputFailureClasses, ['output_truncated']);
    assert.deepEqual(reconstructedAudits[0]?.outputPartTypes, ['text']);
    assert.equal(reconstructedAudits[0]?.finishReason, 'STOP');
    assert.equal(reconstructedAudits[0]?.upstreamProvider, 'synthetic-upstream');
    assert.deepEqual(reconstructedAudits[0]?.routingMetadata, { provider_slug: 'synthetic-route', zdr: false });
    assert.equal(reconstructedAudits[0]?.responseCharacterLength, 14);
    const rawAudit = await database.query<{ prompt_count: string; secret_count: string }>(
      `SELECT COUNT(*) FILTER (WHERE column_name IN ('prompt','prompt_json','model_output','output_json','provider_response'))::text AS prompt_count,
              COUNT(*) FILTER (WHERE column_name IN ('secret','api_key','credential_id','ciphertext','authorization_header'))::text AS secret_count
       FROM information_schema.columns
       WHERE table_schema=current_schema() AND table_name='model_execution_audits'`,
    );
    assert.equal(rawAudit.rows[0]?.prompt_count, '0');
    assert.equal(rawAudit.rows[0]?.secret_count, '0');
    pass('safe live execution provenance, usage, cost, context, and runtime identity survive PostgreSQL reconstruction');

    const warning = await repository.reserve({
      scope: OWNER, runId: 'postgres-model-run', nodeId: 'postgres-model-node',
      amountMicros: BigInt(800), runLimitMicros: BigInt(1_000), nodeLimitMicros: BigInt(1_000),
      warningThresholdBps: 8_000, now: '2026-08-08T10:01:00.000Z',
    });
    assert.deepEqual(warning, { spentMicros: BigInt(800), warning: true, stopped: false });
    const stopped = await repository.reserve({
      scope: OWNER, runId: 'postgres-model-run', nodeId: 'postgres-model-node',
      amountMicros: BigInt(250), runLimitMicros: BigInt(1_000), nodeLimitMicros: BigInt(1_000),
      warningThresholdBps: 8_000, now: '2026-08-08T10:02:00.000Z',
    });
    assert.deepEqual(stopped, { spentMicros: BigInt(1_050), warning: true, stopped: true });
    assert.equal(await new PostgresModelGatewayRepository(database).spent(OWNER, 'postgres-model-run'), BigInt(1_050));
    pass('exact model micros, warning, hard stop, and incurred overrun persist transactionally');

    const catalog = parseOpenRouterModelCatalog({ data: [{
      id: 'vendor/postgres-zero', canonical_slug: 'vendor/postgres-zero', context_length: 32_768,
      architecture: { input_modalities: ['text'], output_modalities: ['text'] },
      supported_parameters: ['max_tokens', 'response_format', 'reasoning'],
      pricing: {
        prompt: '0', completion: '0', request: '0', internal_reasoning: '0',
        input_cache_read: '0', input_cache_write: '0',
      },
      top_provider: { max_completion_tokens: 8_192 },
    }] }, { fetchedAt: new Date('2026-08-08T10:02:30.000Z') });
    await repository.saveCatalogSnapshot(OWNER, catalog);
    const reconstructedCatalog = await new PostgresModelGatewayRepository(database).getCatalogSnapshot(OWNER, 'openrouter');
    assert.equal(reconstructedCatalog?.records[0]?.modelId, 'vendor/postgres-zero');
    assert.equal(reconstructedCatalog?.records[0]?.pricing.status, 'VERIFIED_ZERO_COST');
    assert.equal(await repository.getCatalogSnapshot(OTHER_TENANT, 'openrouter'), undefined);
    pass('normalized catalog evidence survives PostgreSQL reconstruction and remains scope-isolated');

    const selection = selectRequestShapeCandidate({
      snapshot: catalog,
      now: '2026-08-08T10:02:31.000Z',
      excludedModelIds: [],
    });
    const routeObservation = parseOpenRouterEndpointMetadata({
      data: {
        id: selection.selected.modelId,
        endpoints: [{
          provider_name: 'synthetic-private-route', model_id: selection.selected.modelId,
          name: 'synthetic-route', status: 0, context_length: 32_768, max_completion_tokens: 8_192,
          supported_parameters: ['max_tokens', 'response_format', 'reasoning'],
          supports_implicit_caching: false,
          data_collection: 'deny',
          pricing: { prompt: '0', completion: '0', request: '0' },
        }],
      },
    }, {
      scope: OWNER,
      selection,
      requestShape: SYNTHETIC_ANAMNESIS_REQUEST_SHAPE,
      observedAt: '2026-08-08T10:02:31.000Z',
    });
    await repository.saveRouteObservation(routeObservation);
    const routeLookup = {
      tenantId: OWNER.tenantId, userId: OWNER.userId, providerId: 'openrouter' as const,
      modelId: selection.selected.modelId, requestShapeId: SYNTHETIC_ANAMNESIS_REQUEST_SHAPE.id,
    };
    const reconstructedRoute = await new PostgresModelGatewayRepository(database).getLatestRouteObservation(routeLookup);
    assert.equal(reconstructedRoute?.routeValidationCandidateCount, 1);
    assert.equal(await repository.getLatestRouteObservation({ ...routeLookup, tenantId: OTHER_TENANT.tenantId }), undefined);
    assert.equal(await repository.getLatestRouteObservation({ ...routeLookup, modelId: 'vendor/other-model' }), undefined);
    pass('request-shape route evidence survives PostgreSQL reconstruction and remains tenant/model isolated');

    await reconstructedVault.delete(OWNER, credentialId, '2026-08-08T10:03:00.000Z');
    const deleted = await database.query<{ ciphertext: string | null; verification_status: string; configuration_count: string }>(
      `SELECT c.ciphertext, c.verification_status,
        (SELECT COUNT(*)::text FROM model_configurations mc
         WHERE mc.tenant_id=c.tenant_id AND mc.user_id=c.user_id) AS configuration_count
       FROM model_credentials c
       WHERE c.tenant_id=$1 AND c.user_id=$2 AND c.credential_id=$3`,
      [OWNER.tenantId, OWNER.userId, credentialId],
    );
    assert.equal(deleted.rows[0]?.ciphertext, null);
    assert.equal(deleted.rows[0]?.verification_status, 'deleted');
    assert.equal(deleted.rows[0]?.configuration_count, '0');
    pass('credential deletion nulls PostgreSQL ciphertext and removes the associated configuration');
  } finally {
    await database.close();
  }
}

async function migrationTests(): Promise<void> {
  const database = new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 2 }));
  try {
    const migrator = new ProfileAnamnesisPostgresMigrator(database);
    const clean = await migrator.migrate();
    assert.equal(clean.applied.length, 12);
    pass('migration on a clean real PostgreSQL schema');
    const repeated = await migrator.migrate();
    assert.deepEqual(repeated.applied.map((record) => record.id), clean.applied.map((record) => record.id));
    pass('repeated migration execution is idempotent');
    const jsonb = await database.query<{ type: string }>(
      `SELECT data_type AS type FROM information_schema.columns
       WHERE table_schema=current_schema() AND table_name='profile_anamnesis_documents'
         AND column_name='document_json'`,
    );
    assert.equal(jsonb.rows[0]?.type, 'jsonb');
    pass('migration creates real JSONB storage');
    const editorialJsonb = await database.query<{ type: string }>(
      `SELECT data_type AS type FROM information_schema.columns
       WHERE table_schema=current_schema() AND table_name='editorial_documents'
         AND column_name='document_json'`,
    );
    assert.equal(editorialJsonb.rows[0]?.type, 'jsonb');
    const productionJsonb = await database.query<{ type: string }>(
      `SELECT data_type AS type FROM information_schema.columns
       WHERE table_schema=current_schema() AND table_name='production_documents'
         AND column_name='document_json'`,
    );
    assert.equal(productionJsonb.rows[0]?.type, 'jsonb');
    pass('updated migration path creates the Phase 4 editorial and Phase 5 production JSONB aggregates');
  } finally {
    await database.close();
  }
}

async function lifecycleReconstructionTests(): Promise<void> {
  const runtimeA = await runtime(OWNER);
  const profile = await runtimeA.application.createProfile(OWNER, {
    commandId: 'postgres-create-profile-001',
    name: 'Perfil PostgreSQL',
  });
  let projection = await runtimeA.application.startAnamnesis(OWNER, {
    commandId: 'postgres-start-001',
    profileId: profile.id,
    locale: 'es',
  });
  assert(projection.session && projection.pendingQuestion && projection.pendingReview);
  const sessionId = projection.session.id;
  const graphRunId = projection.session.graphRunId;
  const firstQuestionId = projection.pendingQuestion.id;
  const firstReviewTaskId = projection.pendingReview.id;
  const firstAnswer = answerInput(projection, 'Mi propósito es enseñar decisiones sostenibles con evidencia.', 'answer-001');
  projection = await runtimeA.application.submitInterviewAnswer(OWNER, firstAnswer);
  assert.equal(projection.turns.length, 1);
  assert(projection.pendingQuestion && projection.pendingReview);
  const restoredQuestionId = projection.pendingQuestion.id;
  const restoredReviewTaskId = projection.pendingReview.id;
  const restoredBudget = projection.graph?.budget;
  await runtimeA.close();
  pass('profile, session, first ordered turn, graph events, and checkpoints persist in runtime A');

  const runtimeB = await runtime(OWNER);
  const duplicateProfile = await runtimeB.application.createProfile(OWNER, {
    commandId: 'postgres-create-profile-001',
    name: 'Perfil PostgreSQL',
  });
  assert.equal(duplicateProfile.id, profile.id);
  assert.equal((await runtimeB.application.listProfiles(OWNER)).length, 1);
  pass('duplicate command idempotency survives restart');

  projection = await runtimeB.application.retrieveCurrentInterviewState(OWNER, profile.id);
  assert.equal(projection.session?.id, sessionId);
  assert.equal(projection.session?.graphRunId, graphRunId);
  assert.equal(projection.pendingQuestion?.id, restoredQuestionId);
  assert.equal(projection.pendingReview?.id, restoredReviewTaskId);
  assert.deepEqual(projection.graph?.budget, restoredBudget);
  assert.equal(projection.turns.length, 1);
  pass('runtime B restores the exact session, pending question, ReviewTask, turns, and budget');

  await expectKernelError(
    () => runtimeB.application.submitInterviewAnswer(OWNER, {
      profileId: profile.id,
      sessionId,
      graphRunId,
      reviewTaskId: firstReviewTaskId,
      answer: {
        kind: 'text',
        text: 'Mi propósito es enseñar decisiones sostenibles con evidencia.',
        clientAnswerId: 'answer-001',
        questionId: firstQuestionId,
      },
    }),
    'ANSWER_QUESTION_MISMATCH',
  );
  projection = await runtimeB.application.retrieveCurrentInterviewState(OWNER, profile.id);
  assert.equal(projection.turns.length, 1);
  pass('duplicate answer protection survives restart');

  const answers = [
    'Busco transformar confusión en criterio para equipos pequeños.',
    'Nuestra voz es clara, sobria y responsable con la seguridad.',
    'Los valores centrales son rigor, cuidado y honestidad.',
    'La identidad visual debe ser serena y accesible.',
    'Las fuentes deben ser verificables y transparentes.',
  ];
  for (let index = 0; index < answers.length && !projection.draft; index += 1) {
    projection = await runtimeB.application.submitInterviewAnswer(
      OWNER,
      answerInput(projection, answers[index] as string, `answer-${index + 2}`),
    );
  }
  assert(projection.draft && projection.pendingReview && projection.session);
  assert.deepEqual(projection.turns.map((turn) => turn.ordinal), projection.turns.map((_, index) => index + 1));
  pass('interview turns retain strict ordinal ordering through PostgreSQL');
  assert.equal(projection.pendingReview.gateId, 'identity_draft_submission_gate');
  projection = await runtimeB.application.submitIdentityForReview(OWNER, {
    commandId: 'postgres-submit-review-001',
    profileId: profile.id,
    sessionId,
    graphRunId,
    draftId: projection.draft.id,
    reviewTaskId: projection.pendingReview.id,
  });
  assert(projection.pendingReview && projection.draft);
  assert.equal(projection.pendingReview.gateId, 'identity_approval_gate');
  const approvalTaskId = projection.pendingReview.id;
  const draftId = projection.draft.id;
  await runtimeB.close();
  pass('runtime B continues to a durable identity draft and pending ReviewTask');

  const runtimeC = await runtime(REVIEWER);
  projection = await runtimeC.application.retrieveCurrentInterviewState(REVIEWER, profile.id);
  assert.equal(projection.pendingReview?.id, approvalTaskId);
  assert.equal(projection.draft?.id, draftId);
  pass('runtime C restores the pending identity review');
  projection = await runtimeC.application.resolveIdentityReview(REVIEWER, {
    commandId: 'postgres-approve-001',
    profileId: profile.id,
    sessionId,
    graphRunId,
    reviewTaskId: approvalTaskId,
    action: 'approve',
    notes: 'Evidencia revisada en PostgreSQL.',
  });
  assert(projection.approvedIdentity);
  const approvedIdentity = projection.approvedIdentity;
  await runtimeC.close();
  pass('exactly-once review resolution persists reviewer provenance');

  const runtimeD = await runtime(OWNER);
  projection = await runtimeD.application.retrieveCurrentInterviewState(OWNER, profile.id);
  assert.equal(projection.approvedIdentity?.id, approvedIdentity.id);
  assert.equal(projection.profile.activeIdentityVersionId, approvedIdentity.id);
  assert.equal(projection.profile.status, 'eligible');
  const versions = await runtimeD.application.listProfileIdentityVersions(OWNER, profile.id);
  assert.equal(versions.length, 1);
  assert.deepEqual(versions[0], approvedIdentity);
  pass('runtime D restores one immutable approved IdentityVersion and active profile selection');

  const database = new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 2 }));
  try {
    const queries = runtimeD.operationalQueries;
    assert(queries);
    const events = await queries.readTimeline(OWNER.tenantId, profile.id, graphRunId);
    assert(events.length > 0);
    assert.deepEqual(events.map((event) => event.sequence), events.map((_, index) => index + 1));
    assert(events.some((event) => event.type === 'checkpoint_restored'));
    pass('graph event sequence and checkpoint restoration are operationally queryable');
    const pendingReviews = await queries.listPendingReviews(OWNER.tenantId, profile.id);
    assert.equal(pendingReviews.length, 0);
    const resolved = await database.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM review_tasks
       WHERE tenant_id=$1 AND graph_run_id=$2 AND review_task_id=$3 AND status='approved'`,
      [OWNER.tenantId, graphRunId, approvalTaskId],
    );
    assert.equal(resolved.rows[0]?.count, '1');
    pass('pending ReviewTask restoration and exactly-once durable resolution are queryable');
    const idempotencyCount = await queries.countIdempotencyRecords(OWNER.tenantId, graphRunId);
    assert(idempotencyCount >= 1);
    pass('persistent side-effect idempotency records survive reconstruction');
    const calls = await database.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM call_records WHERE tenant_id=$1 AND graph_run_id=$2',
      [OWNER.tenantId, graphRunId],
    );
    assert(Number(calls.rows[0]?.count ?? 0) > 0);
    pass('model and tool call accounting persists across reconstruction');
    const jsonb = await database.query<{ type: string }>(
      `SELECT jsonb_typeof(document_json) AS type
       FROM profile_anamnesis_documents WHERE tenant_id=$1`,
      [OWNER.tenantId],
    );
    assert.equal(jsonb.rows[0]?.type, 'object');
    pass('profile aggregate round-trips through the real PostgreSQL JSONB driver');
    await database.query(
      `INSERT INTO usage_records (
         graph_run_id, tenant_id, profile_id, graph_id, graph_version, tokens,
         cost_micros, currency, reason, created_at
       ) VALUES ($1,$2,$3,'profile_anamnesis','1.0.0',0,9007199254740993,'USD','manual_adjustment',now())`,
      [graphRunId, OWNER.tenantId, profile.id],
    );
    const usage = await queries.inspectUsage(OWNER.tenantId, profile.id, graphRunId);
    assert.equal(usage.costMicros, '9007199254740993');
    pass('exact decimal accounting preserves integer micros beyond JavaScript safe integers');
  } finally {
    await database.close();
  }

  await runtimeD.close();
  const duplicateRuntime = await runtime(REVIEWER);
  await expectKernelError(
    () => duplicateRuntime.application.resolveIdentityReview(REVIEWER, {
      commandId: 'postgres-approve-001',
      profileId: profile.id,
      sessionId,
      graphRunId,
      reviewTaskId: approvalTaskId,
      action: 'approve',
    }),
    'REVIEW_TASK_NOT_FOUND',
  );
  assert.equal((await duplicateRuntime.application.listProfileIdentityVersions(REVIEWER, profile.id)).length, 1);
  await duplicateRuntime.close();
  pass('duplicate approved-version protection survives restart');
}

async function concurrencyAndIsolationTests(): Promise<void> {
  const ownerRuntime = await runtime(OWNER);
  const profile = await ownerRuntime.application.createProfile(OWNER, {
    commandId: 'postgres-concurrency-profile',
    name: 'Perfil de concurrencia',
  });
  const projection = await ownerRuntime.application.startAnamnesis(OWNER, {
    commandId: 'postgres-concurrency-start',
    profileId: profile.id,
    locale: 'es',
  });
  assert(projection.session);
  const graphRunId = projection.session.graphRunId;
  await ownerRuntime.close();

  const databaseA = new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 2 }));
  const databaseB = new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 2 }));
  try {
    const persistenceA = new PostgresProfileAnamnesisOperationalPersistence(databaseA, silentTelemetry());
    const persistenceB = new PostgresProfileAnamnesisOperationalPersistence(databaseB, silentTelemetry());
    await persistenceA.hydrateRun(OWNER.tenantId, profile.id, graphRunId);
    await persistenceB.hydrateRun(OWNER.tenantId, profile.id, graphRunId);
    const snapshotA = snapshotFromPersistence(persistenceA, graphRunId);
    const snapshotB = snapshotFromPersistence(persistenceB, graphRunId);
    persistenceA.events.append(syntheticEvent(snapshotA, 'optimistic-a'));
    persistenceB.events.append(syntheticEvent(snapshotB, 'optimistic-b'));
    snapshotA.events = persistenceA.events.list(graphRunId);
    snapshotB.events = persistenceB.events.list(graphRunId);
    const definition = createProfileAnamnesisGraphDefinition();
    await persistenceA.commitRun({ tenantId: OWNER.tenantId, profileId: profile.id, definition, snapshot: snapshotA });
    await expectKernelError(
      () => persistenceB.commitRun({ tenantId: OWNER.tenantId, profileId: profile.id, definition, snapshot: snapshotB }),
      'OPTIMISTIC_CONCURRENCY_FAILURE',
    );
    pass('real PostgreSQL optimistic concurrency rejects a stale runtime');

    let releaseLock: () => void = () => undefined;
    const releasePromise = new Promise<void>((resolve) => { releaseLock = resolve; });
    let locked: () => void = () => undefined;
    const lockedPromise = new Promise<void>((resolve) => { locked = resolve; });
    const first = databaseA.transaction(async (transaction) => {
      await transaction.query(
        'SELECT revision FROM profile_anamnesis_documents WHERE tenant_id=$1 FOR UPDATE',
        [OWNER.tenantId],
      );
      locked();
      await releasePromise;
    });
    await lockedPromise;
    let secondAcquired = false;
    const second = databaseB.transaction(async (transaction) => {
      await transaction.query(
        'SELECT revision FROM profile_anamnesis_documents WHERE tenant_id=$1 FOR UPDATE',
        [OWNER.tenantId],
      );
      secondAcquired = true;
    });
    await delay(150);
    assert.equal(secondAcquired, false);
    releaseLock();
    await Promise.all([first, second]);
    assert.equal(secondAcquired, true);
    pass('SELECT FOR UPDATE enforces real row-lock blocking behavior');
  } finally {
    await Promise.all([databaseA.close(), databaseB.close()]);
  }

  const otherTenantRuntime = await runtime(OTHER_TENANT);
  assert.equal((await otherTenantRuntime.application.listProfiles(OTHER_TENANT)).length, 0);
  assert.equal(await otherTenantRuntime.operationalQueries?.getGraphRun(OTHER_TENANT.tenantId, profile.id, graphRunId), undefined);
  await otherTenantRuntime.close();
  pass('tenant isolation applies to domain and operational queries');

  const otherUserRuntime = await runtime(OTHER_USER);
  assert.equal((await otherUserRuntime.application.listProfiles(OTHER_USER)).length, 0);
  await expectKernelError(
    () => otherUserRuntime.application.retrieveProfile(OTHER_USER, profile.id),
    'USER_SCOPE_VIOLATION',
  );
  await otherUserRuntime.close();
  pass('user isolation rejects another non-reviewer user');
}

async function failureModeTests(): Promise<void> {
  assert.throws(
    () => readProfileAnamnesisConfiguration({
      NODE_ENV: 'production',
      PROFILE_ANAMNESIS_PERSISTENCE: 'memory',
    }),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'INVALID_PROFILE_ANAMNESIS_CONFIGURATION',
  );
  pass('production composition refuses in-memory fallback');

  const productionConfiguration: ProfileAnamnesisConfiguration = {
    ...configuration,
    mode: 'production',
    migrationMode: 'validate',
  };
  await expectKernelError(
    () => createActorResolver(productionConfiguration).resolve(
      new NextRequest('http://localhost/api/profile-anamnesis'),
      'owner',
    ),
    'AUTHENTICATED_ACTOR_REQUIRED',
  );
  pass('production actor resolution fails closed without authenticated context');

  assert.throws(
    () => readProfileAnamnesisConfiguration({
      PROFILE_ANAMNESIS_MODE: 'development',
      PROFILE_ANAMNESIS_PERSISTENCE: 'postgres',
      PROFILE_ANAMNESIS_DATABASE_URL: 'sqlite://not-postgres/database',
    }),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'INVALID_PROFILE_ANAMNESIS_CONFIGURATION',
  );
  pass('invalid PostgreSQL configuration fails fast');

  const unavailable: ProfileAnamnesisConfiguration = {
    ...configuration,
    databaseUrl: 'postgresql://impulso_test:unused@127.0.0.1:1/unavailable',
    databaseStatementTimeoutMs: 200,
  };
  await expectKernelError(
    () => createProfileAnamnesisServerRuntime({ actor: OWNER, configuration: unavailable }),
    'PROFILE_ANAMNESIS_DATABASE_UNAVAILABLE',
  );
  pass('unavailable PostgreSQL fails safely without fallback');

  const database = new NodePostgresProvider(new Pool({ connectionString: schemaDatabaseUrl, max: 2 }));
  try {
    const migrator = new ProfileAnamnesisPostgresMigrator(database);
    const state = await migrator.validate();
    const target = state.applied[0];
    assert(target);
    await database.query(
      'UPDATE impulso_schema_migrations SET checksum=$2 WHERE migration_id=$1',
      [target.id, 'sha256:intentional-mismatch'],
    );
    await assert.rejects(
      () => migrator.validate(),
      (error: unknown) => {
        assert(error instanceof GraphKernelError);
        assert.equal(error.constructor, GraphKernelError);
        assert.equal(error.name, 'GraphKernelError');
        assert.equal(error.code, 'PROFILE_ANAMNESIS_MIGRATION_MISMATCH');
        return true;
      },
    );
    await database.query(
      'UPDATE impulso_schema_migrations SET checksum=$2 WHERE migration_id=$1',
      [target.id, target.checksum],
    );
    await migrator.validate();
    pass('migration checksum mismatch is detected and startup validation fails');
  } finally {
    await database.close();
  }
}

async function runtime(actor: ActorScope): Promise<ProfileAnamnesisServerRuntime> {
  return createProfileAnamnesisServerRuntime({ actor, configuration, telemetry: silentTelemetry() });
}

function answerInput(projection: CurrentInterviewProjection, text: string, clientAnswerId: string) {
  assert(projection.session && projection.pendingQuestion && projection.pendingReview);
  return {
    profileId: projection.profile.id,
    sessionId: projection.session.id,
    graphRunId: projection.session.graphRunId,
    reviewTaskId: projection.pendingReview.id,
    answer: {
      kind: 'text' as const,
      text,
      clientAnswerId,
      questionId: projection.pendingQuestion.id,
    },
  };
}

function snapshotFromPersistence(
  persistence: PostgresProfileAnamnesisOperationalPersistence,
  graphRunId: string,
): GraphRunSnapshot {
  const checkpoint = persistence.checkpoints.latest(graphRunId);
  assert(checkpoint);
  return {
    graphRunId,
    graphId: checkpoint.graphId,
    status: checkpoint.status,
    state: checkpoint.state,
    completedNodeIds: checkpoint.completedNodeIds,
    pendingReviews: checkpoint.pendingReviews,
    budget: checkpoint.budget,
    events: persistence.events.list(graphRunId),
  };
}

function syntheticEvent(snapshot: GraphRunSnapshot, suffix: string): ExecutionEvent {
  const previous = snapshot.events.at(-1);
  return {
    id: `event-${suffix}-${crypto.randomUUID()}`,
    graphRunId: snapshot.graphRunId,
    graphId: snapshot.graphId,
    graphVersion: snapshot.state.schemaVersion,
    correlationId: snapshot.graphRunId,
    ...(previous ? { causationId: previous.id } : {}),
    type: 'trace_recorded',
    sequence: snapshot.events.length + 1,
    occurredAt: new Date().toISOString(),
    payload: { name: 'postgres_optimistic_concurrency_test' },
  };
}

function silentTelemetry() {
  return { databaseOperation: () => undefined };
}

async function expectKernelError(operation: () => Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(operation, (error: unknown) => (
    error instanceof GraphKernelError && error.code === code
  ));
}

function scopedDatabaseUrl(value: string, schema: string): string {
  const url = new URL(value);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return url.toString();
}

function pass(name: string): void {
  passed.push(name);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

void main();
