import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { GraphKernelError } from '../lib/graph-kernel';
import {
  DefaultModelCapabilityProbe,
  DefaultModelCapabilityRegistry,
  DefaultModelGateway,
  DefaultModelProviderRegistry,
  InMemoryModelGatewayRepository,
  LiveProviderValidationService,
  ModelConfigurationService,
  ReasoningPolicy,
  ServerSecretVault,
  clearSessionSecretsForTests,
  disabledFallback,
  selectAnamnesisPrompt,
  syntheticLiveSmokePrompt,
  type ModelInvocationRequest,
  type ModelProviderAdapter,
  type NodeModelPolicy,
  type RawModelResult,
} from '../lib/model-gateway';
import type { InterviewSessionRecord, ProfileRecord } from '../lib/profile-anamnesis/types';

type AsyncTest = () => void | Promise<void>;
const tests: Array<{ name: string; run: AsyncTest }> = [];
const test = (name: string, run: AsyncTest) => tests.push({ name, run });

const NOW = '2026-08-08T12:00:00.000Z';
const SCOPE = { tenantId: 'tenant-live-tests', userId: 'user-live-tests' };

test('context selection sends only the minimum active-session records', () => {
  const profile: ProfileRecord = {
    id: 'profile-private-id', tenantId: SCOPE.tenantId, ownerUserId: SCOPE.userId,
    name: 'Private profile label', status: 'anamnesis_in_progress', currentProfileVersionId: 'version-private',
    createdAt: NOW, updatedAt: NOW,
  };
  const session = sessionRecord();
  const prompt = selectAnamnesisPrompt('adaptive_question', 'Ask one contextual question.', {
    profile, session, hypotheses: [], gaps: [], contradictions: [], evidence: [],
  });
  const serialized = JSON.stringify(prompt.untrustedData);
  assert.doesNotMatch(serialized, /tenant-live-tests|user-live-tests|profile-private-id|Private profile label|version-private/);
  assert.deepEqual(prompt.contextSelection?.includedRecordCounts, {
    hypotheses: 0, gaps: 0, contradictions: 0, evidence: 0,
  });
  assert.equal(prompt.contextSelection?.excludesOtherProfiles, true);
  assert.equal(prompt.contextSelection?.excludesSecrets, true);
});

test('Lane A requires explicit cost acknowledgement before provider execution', async () => {
  const harness = await configuredHarness([smokeResult()]);
  const callsBefore = harness.adapter.calls.length;
  await assert.rejects(
    () => harness.live.runSyntheticSmoke(SCOPE, false),
    code('MODEL_LIVE_COST_ACKNOWLEDGEMENT_REQUIRED'),
  );
  assert.equal(harness.adapter.calls.length, callsBefore);
});

test('Lane A records real provenance, normalized reasoning, usage, exact micros, and latency', async () => {
  const harness = await configuredHarness([smokeResult()]);
  const smoke = await harness.live.runSyntheticSmoke(SCOPE, true);
  assert.equal(smoke.provider, 'openai');
  assert.equal(smoke.model, 'live-test-model');
  assert.equal(smoke.normalizedReasoningLevel, 'balanced');
  assert.equal(smoke.structuredOutputValid, true);
  assert.equal(smoke.tokenUsage.input, 12);
  assert.equal(smoke.tokenUsage.output, 4);
  assert.equal(smoke.tokenUsage.cachedInput, 3);
  assert.equal(smoke.tokenUsage.reasoning, 2);
  assert.equal(smoke.providerReportedCostMicros, '7');
  assert.equal(smoke.providerCalls, 1);
  assert.equal(smoke.diagnostics.httpStatus, 200);
  assert.equal(smoke.diagnostics.finishReason, 'STOP');
  assert.equal(smoke.diagnostics.responseCharacterLength, 15);
  assert.equal(smoke.fallbackUsed, false);
  const status = await harness.live.status(SCOPE);
  assert.equal(status.smokeCurrent, true);
  assert.equal(status.readyForHumanAnamnesis, true);
  const audits = await harness.repository.listExecutions({ scope: SCOPE, graphRunId: smoke.runId });
  assert.equal(audits.length, 1);
  assert.equal(audits[0]?.status, 'succeeded');
  assert.equal(audits[0]?.contextSelection.policyId, 'p3-ai-002-synthetic-smoke-v1');
  assert.equal(audits[0]?.runtimeInstanceId, 'runtime-live-tests');
});

test('unknown pricing fails closed until the user acknowledges it', async () => {
  const harness = await configuredHarness([smokeResult()], { pricingKnown: false, acknowledgeUnknownPricing: false });
  await assert.rejects(
    () => harness.live.runSyntheticSmoke(SCOPE, true),
    code('MODEL_PRICING_ACKNOWLEDGEMENT_REQUIRED'),
  );
  assert.equal(harness.adapter.calls.length, 1);
});

test('session-only availability disappears on runtime loss without deleting safe metadata', async () => {
  const harness = await configuredHarness([smokeResult()]);
  await harness.live.runSyntheticSmoke(SCOPE, true);
  clearSessionSecretsForTests();
  const status = await harness.live.status(SCOPE);
  assert.equal(status.credential?.storageMode, 'session');
  assert.equal(status.credential?.verificationStatus, 'verified');
  assert.equal(status.credential?.available, false);
  assert.equal(status.readyForHumanAnamnesis, false);
});

test('schema failure persists safe failure provenance and never marks Lane A passed', async () => {
  const harness = await configuredHarness([{ text: '{not-json', usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6 } }]);
  await assert.rejects(() => harness.live.runSyntheticSmoke(SCOPE, true), code('MODEL_STRUCTURED_OUTPUT_INVALID_JSON'));
  const audits = await harness.repository.listExecutions({ scope: SCOPE, nodeId: 'synthetic_live_smoke' });
  assert.equal(audits.length, 1);
  assert.equal(audits[0]?.status, 'failed');
  assert.equal(audits[0]?.schemaFailures, 1);
  assert.deepEqual(audits[0]?.structuredOutputFailureClasses, ['syntactically_invalid_json']);
  assert.equal(audits[0]?.outputSchemaValid, false);
  assert.equal((await harness.live.status(SCOPE)).smokeCurrent, false);
});

test('provider failure does not invent zero-valued provider usage or billing', async () => {
  const harness = await configuredHarness([
    new GraphKernelError('MODEL_AUTHENTICATION', 'Authentication failed safely', false, { errorClass: 'authentication' }),
  ]);
  await assert.rejects(() => harness.live.runSyntheticSmoke(SCOPE, true), code('MODEL_AUTHENTICATION'));
  const audit = (await harness.repository.listExecutions({ scope: SCOPE, nodeId: 'synthetic_live_smoke' }))[0];
  assert.equal(audit?.status, 'failed');
  assert.equal(audit?.errorClass, 'authentication');
  assert.equal(audit?.providerTotalTokens, undefined);
  assert.equal(audit?.reportedCostMicros, undefined);
  assert.equal(audit?.reconciledCostMicros, undefined);
});

test('bounded repair counts unsupported assertions and preserves no-fallback routing', async () => {
  const harness = await configuredHarness([
    { text: JSON.stringify({ status: 'unsupported' }), usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } },
    smokeResult(),
  ]);
  const configuration = await harness.configurations.getInternal(SCOPE);
  assert.ok(configuration);
  const policy: NodeModelPolicy = {
    capability: 'answer_interpretation',
    minimumCapabilities: ['structuredJson', 'schemaCompliance', 'reasoningControls', 'contextCompatibility', 'tokenUsageReporting'],
    minimumReasoningLevel: 'balanced', maximumCallCostMicros: BigInt(50_000), maximumCostMicros: BigInt(100_000),
    maximumOutputTokens: 256, timeoutMs: 10_000, schemaId: 'repair-test',
    schema: { type: 'object', required: ['status'], properties: { status: { type: 'string' } } },
    maxRepairAttempts: 1, fallbackAllowed: false,
  };
  const result = await harness.gateway.execute({
    configuration, policy, prompt: syntheticLiveSmokePrompt(), runId: 'repair-run', nodeId: 'interpret_answer',
    profileId: 'profile-repair',
    validate: (value) => {
      if (typeof value !== 'object' || value === null || (value as { status?: string }).status !== 'ok') {
        throw new GraphKernelError('MODEL_UNSUPPORTED_ASSERTION', 'Unsupported assertion');
      }
      return value;
    },
  });
  assert.equal(result.metadata.attempts, 2);
  assert.equal(result.metadata.repairAttempts, 1);
  assert.deepEqual(result.metadata.structuredOutputFailureClasses, ['schema_violation']);
  assert.equal(result.metadata.unsupportedAssertionRejections, 1);
  assert.equal(result.metadata.fallbackUsed, false);
  const audit = (await harness.repository.listExecutions({ scope: SCOPE, graphRunId: 'repair-run' }))[0];
  assert.equal(audit?.unsupportedAssertionRejections, 1);
  assert.equal(audit?.schemaFailures, 1);
  assert.equal(audit?.schemaValidFirstResponse, false);
});

test('technical report keeps provider usage categories and local estimates distinct', async () => {
  const harness = await configuredHarness([smokeResult()]);
  const smoke = await harness.live.runSyntheticSmoke(SCOPE, true);
  const report = await harness.live.report(SCOPE, { graphRunId: smoke.runId });
  assert.equal(report.providerCalls, 1);
  assert.equal(report.successfulGatewayExecutions, 1);
  assert.deepEqual(report.tokenUsage.input, { value: 12, reporting: 'complete', missingExecutions: 0 });
  assert.deepEqual(report.tokenUsage.cachedInput, { value: 3, reporting: 'complete', missingExecutions: 0 });
  assert.equal(report.costMicros.providerReported.value, '7');
  assert.equal(report.fallbackCalls, 0);
  assert.equal(report.realProviderProvenance, true);
});

test('operator commands use the local Alpha API and never accept a command-line secret', async () => {
  const files = await Promise.all(['live-status.ps1', 'live-smoke.ps1', 'live-report.ps1'].map((name) => (
    readFile(path.join(process.cwd(), 'scripts', 'alpha', name), 'utf8')
  )));
  for (const source of files) {
    assert.match(source, /127\.0\.0\.1/);
    assert.doesNotMatch(source, /api[_-]?key|MODEL_GATEWAY_SMOKE_KEY|Authorization/i);
  }
  assert.match(files[1] ?? '', /may incur provider cost/);
  assert.match(files[1] ?? '', /Read-Host/);
});

test('migration stores diagnostics and catalog evidence but no prompt, output, or credential value columns', async () => {
  const [base, diagnostics, zeroCostPolicy, dynamicCatalog] = await Promise.all([
    '0005_p3_ai_002_live_validation.sql', '0006_p3_ai_002_provider_diagnostics.sql',
    '0007_p3_ai_002a_zero_cost_policy.sql', '0008_p3_ai_002a_dynamic_model_catalog.sql',
  ].map((name) => readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', name), 'utf8')));
  assert.match(base, /CREATE TABLE model_execution_audits/);
  assert.match(base, /cached_input_tokens/);
  assert.match(base, /reasoning_tokens/);
  assert.match(base, /runtime_instance_id/);
  assert.match(diagnostics, /structured_output_failure_classes_json/);
  assert.match(diagnostics, /finish_reason/);
  assert.match(diagnostics, /output_part_types_json/);
  assert.match(zeroCostPolicy, /routing_metadata_json/);
  assert.match(dynamicCatalog, /model_catalog_snapshots/);
  assert.doesNotMatch(`${base}\n${diagnostics}\n${zeroCostPolicy}\n${dynamicCatalog}`, /prompt_text|response_text|api_key|credential_value|authorization_header/i);
});

interface HarnessOptions {
  pricingKnown?: boolean;
  acknowledgeUnknownPricing?: boolean;
}

async function configuredHarness(outputs: Array<RawModelResult | GraphKernelError>, options: HarnessOptions = {}) {
  clearSessionSecretsForTests();
  const adapter = new ScriptedOpenAiAdapter([probeResult(), ...outputs]);
  const providers = new DefaultModelProviderRegistry([adapter]);
  const capabilities = new DefaultModelCapabilityRegistry();
  const repository = new InMemoryModelGatewayRepository();
  const vault = new ServerSecretVault(repository);
  const configurations = new ModelConfigurationService(
    repository, vault, providers, capabilities,
    new DefaultModelCapabilityProbe(providers, () => new Date(NOW)),
    () => NOW,
  );
  await configurations.saveCredential({
    scope: SCOPE, providerId: 'openai', credentialId: 'credential-live-tests',
    apiKey: 'fixture-credential-value-123456789', storageMode: 'session',
  });
  await configurations.saveConfiguration({
    scope: SCOPE, providerId: 'openai', credentialId: 'credential-live-tests', modelId: 'live-test-model',
    reasoningLevel: 'balanced', perRunSpendingLimitMicros: BigInt(500_000), fallback: disabledFallback(),
    pricing: options.pricingKnown === false
      ? { state: 'unknown', currency: 'USD' }
      : {
        state: 'configured', currency: 'USD', inputMicrosPerMillionTokens: BigInt(1_000_000),
        outputMicrosPerMillionTokens: BigInt(2_000_000), effectiveAt: NOW, source: 'test-fixture',
      },
    unknownPricingAcknowledged: options.acknowledgeUnknownPricing === true,
    paidExecutionAcknowledged: options.pricingKnown !== false || options.acknowledgeUnknownPricing === true,
  });
  await configurations.testConnection(SCOPE);
  const gateway = new DefaultModelGateway(
    providers, capabilities, vault, repository, new ReasoningPolicy(), () => NOW, repository, 'runtime-live-tests',
  );
  const live = new LiveProviderValidationService(
    configurations, gateway, providers, capabilities, repository, () => NOW,
  );
  return { adapter, capabilities, configurations, gateway, live, providers, repository, vault };
}

class ScriptedOpenAiAdapter implements ModelProviderAdapter {
  readonly protocol = 'openai-responses' as const;
  readonly calls: Array<ModelInvocationRequest<unknown>> = [];

  constructor(private readonly outputs: Array<RawModelResult | GraphKernelError>) {}

  async invoke<T>(request: ModelInvocationRequest<T>): Promise<RawModelResult> {
    this.calls.push(request as ModelInvocationRequest<unknown>);
    const next = this.outputs.shift();
    if (!next) throw new GraphKernelError('MODEL_PROVIDER', 'No scripted provider result', true, { errorClass: 'provider' });
    if (next instanceof GraphKernelError) throw next;
    return next;
  }
}

function probeResult(): RawModelResult {
  return { text: JSON.stringify({ probe: 'ok' }), usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } };
}

function smokeResult(): RawModelResult {
  return {
    text: JSON.stringify({ status: 'ok' }),
    usage: {
      inputTokens: 12, outputTokens: 4, totalTokens: 16, cachedInputTokens: 3, reasoningTokens: 2,
      reportedCostMicros: BigInt(7),
    },
    providerRequestId: 'provider-request-safe-id',
    providerModel: 'live-test-model-version',
    finishReason: 'STOP',
    diagnostics: {
      source: 'provider_response', httpStatus: 200, candidateCount: 1, outputPartTypes: ['text'],
      providerContentType: 'application/json', outputMimeType: 'application/json',
      responseCharacterLength: 15, truncated: false,
    },
  };
}

function sessionRecord(): InterviewSessionRecord {
  return {
    id: 'session-private', tenantId: SCOPE.tenantId, userId: SCOPE.userId, profileId: 'profile-private-id',
    graphRunId: 'run-private', graphId: 'profile_anamnesis', graphVersion: 'v1.0.0', status: 'active',
    locale: 'es', turnCount: 2, maxTurns: 6, startedAt: NOW, updatedAt: NOW,
  };
}

function code(expected: string) {
  return (error: unknown) => error instanceof GraphKernelError && error.code === expected;
}

async function run() {
  let passed = 0;
  let failed = 0;
  for (const item of tests) {
    try {
      await item.run();
      passed += 1;
      console.log(`[PASS] ${item.name}`);
    } catch (error) {
      failed += 1;
      console.error(`[FAIL] ${item.name}`);
      console.error(error);
    }
  }
  console.log(`Live provider validation tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

void run();
