import { GraphKernelError, isJsonObject, type JsonObject } from '../lib/graph-kernel';
import {
  createDefaultModelAdapters,
  DefaultModelCapabilityProbe,
  DefaultModelProviderRegistry,
  PROVIDER_IDS,
  ReasoningPolicy,
  resolveProviderEndpoint,
  type ModelProviderId,
  type NodeModelPolicy,
} from '../lib/model-gateway';

type SmokeMode = 'provider' | 'model' | 'structured' | 'compare';

interface SmokeTarget {
  providerId: ModelProviderId;
  modelId: string;
  endpoint?: string;
  credentialEnv?: string;
}

const mode = process.argv[2] as SmokeMode | undefined;
const providers = new DefaultModelProviderRegistry(createDefaultModelAdapters());

async function main(): Promise<void> {
  if (!mode || !['provider', 'model', 'structured', 'compare'].includes(mode)) {
    throw new Error('Use provider, model, structured, or compare. Live smoke commands are always explicit and credential-gated.');
  }
  if (mode === 'compare') {
    const targets = comparisonTargets();
    const outcomes = [];
    for (const target of targets) outcomes.push(await execute(target, true));
    console.log(JSON.stringify({ mode, synthetic: true, private: true, outcomes }, null, 2));
    return;
  }
  const target = environmentTarget();
  const outcome = await execute(target, mode === 'structured');
  console.log(JSON.stringify({ mode, synthetic: true, outcome }, null, 2));
}

async function execute(target: SmokeTarget, structured: boolean) {
  const preset = providers.getPreset(target.providerId);
  const endpoint = resolveProviderEndpoint(preset, target.endpoint);
  const credential = requiredEnvironment(target.credentialEnv ?? 'MODEL_GATEWAY_SMOKE_API_KEY');
  const probe = await new DefaultModelCapabilityProbe(providers).probe({
    providerId: target.providerId,
    modelId: target.modelId,
    endpoint,
    credential,
  });
  if (!probe.passed) {
    throw new GraphKernelError(
      'MODEL_LIVE_SMOKE_FAILED',
      `Synthetic capability probe failed for ${target.providerId}/${target.modelId} (${probe.errorClass ?? 'unknown'}).`,
    );
  }
  if (!structured) return safeOutcome(target, probe.latencyMs, probe.capabilities.tokenUsageReporting);

  const policy: NodeModelPolicy = {
    capability: 'answer_interpretation',
    minimumCapabilities: ['structuredJson', 'schemaCompliance'],
    minimumReasoningLevel: 'economy',
    maximumCostMicros: BigInt(100_000),
    maximumOutputTokens: 96,
    timeoutMs: 15_000,
    schemaId: 'impulso_live_smoke_v1',
    schema: {
      type: 'object', additionalProperties: false, required: ['synthetic', 'language'],
      properties: {
        synthetic: { type: 'boolean', const: true },
        language: { type: 'string', enum: ['es'] },
      },
    },
    maxRepairAttempts: 0,
    fallbackAllowed: false,
  };
  const started = Date.now();
  const raw = await providers.adapterFor(target.providerId).invoke({
    providerId: target.providerId,
    modelId: target.modelId,
    endpoint,
    credential,
    prompt: {
      system: 'Return only the requested JSON. This is synthetic private smoke-test data. Do not call tools.',
      untrustedData: { synthetic: true, requestedLanguage: 'es' },
    },
    policy,
    reasoningLevel: 'economy',
    reasoningParameters: new ReasoningPolicy().translate({
      providerId: target.providerId,
      level: 'economy',
      capabilities: probe.capabilities,
    }),
    validate: validateSynthetic,
    runId: 'live-smoke-synthetic',
    nodeId: 'live-smoke-structured',
    tenantId: 'live-smoke-private',
    profileId: 'live-smoke-synthetic',
  });
  validateSynthetic(JSON.parse(raw.text) as unknown);
  return {
    ...safeOutcome(target, Date.now() - started, raw.usage.totalTokens !== undefined),
    inputTokens: raw.usage.inputTokens,
    outputTokens: raw.usage.outputTokens,
    totalTokens: raw.usage.totalTokens,
    reportedCostMicros: raw.usage.reportedCostMicros?.toString(),
    pricingState: raw.usage.reportedCostMicros === undefined ? 'unknown' : 'provider_reported',
  };
}

function environmentTarget(): SmokeTarget {
  return {
    providerId: providerId(requiredEnvironment('MODEL_GATEWAY_SMOKE_PROVIDER')),
    modelId: requiredEnvironment('MODEL_GATEWAY_SMOKE_MODEL'),
    endpoint: optionalEnvironment('MODEL_GATEWAY_SMOKE_ENDPOINT'),
  };
}

function comparisonTargets(): SmokeTarget[] {
  const raw = requiredEnvironment('MODEL_GATEWAY_COMPARISON_TARGETS_JSON');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('MODEL_GATEWAY_COMPARISON_TARGETS_JSON must be valid JSON.'); }
  if (!Array.isArray(parsed) || parsed.length < 2 || parsed.length > 4) {
    throw new Error('Private comparison requires between two and four synthetic targets.');
  }
  return parsed.map((value, index) => {
    if (!isJsonObject(value)) throw new Error(`Comparison target ${index + 1} is invalid.`);
    return {
      providerId: providerId(requiredString(value.providerId, `target ${index + 1} providerId`)),
      modelId: requiredString(value.modelId, `target ${index + 1} modelId`),
      endpoint: optionalString(value.endpoint),
      credentialEnv: requiredString(value.credentialEnv, `target ${index + 1} credentialEnv`),
    };
  });
}

function validateSynthetic(value: unknown): JsonObject {
  if (!isJsonObject(value) || value.synthetic !== true || value.language !== 'es' || Object.keys(value).length !== 2) {
    throw new GraphKernelError('MODEL_SCHEMA_VIOLATION', 'Synthetic live-smoke output did not match the exact schema.');
  }
  return value;
}

function safeOutcome(target: SmokeTarget, latencyMs: number, tokenUsageReporting: boolean) {
  return {
    providerId: target.providerId,
    modelId: target.modelId,
    passed: true,
    latencyMs,
    tokenUsageReporting,
  };
}

function providerId(value: string): ModelProviderId {
  if (!PROVIDER_IDS.includes(value as ModelProviderId)) throw new Error('MODEL_GATEWAY_SMOKE_PROVIDER is not registered.');
  return value as ModelProviderId;
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required for this optional live smoke command.`);
  return value;
}

function optionalEnvironment(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Live smoke failed safely.';
  console.error(message);
  process.exitCode = 1;
});
