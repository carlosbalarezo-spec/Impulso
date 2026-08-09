import { randomUUID } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { GraphKernelError, isJsonObject } from '@/lib/graph-kernel';
import { createActorResolver } from '@/lib/profile-anamnesis/actorResolver';
import { readProfileAnamnesisConfiguration } from '@/lib/profile-anamnesis/configuration';
import { ANAMNESIS_NODE_MODEL_POLICIES } from '@/lib/model-gateway/anamnesis';
import { disabledFallback } from '@/lib/model-gateway/configurationService';
import { catalogRequirementsFromNodePolicies } from '@/lib/model-gateway/catalog';
import { getModelGatewayServerRuntime } from '@/lib/model-gateway/runtime';
import { PROVIDER_IDS, type ExplicitFallbackPolicy, type ModelPricing } from '@/lib/model-gateway/types';

export const runtime = 'nodejs';

const providerSchema = z.enum(PROVIDER_IDS);
const fallbackSchema = z.object({
  enabled: z.boolean(),
  routes: z.array(z.object({
    providerId: providerSchema,
    modelId: z.string().min(2).max(192),
    credentialId: z.string().min(3).max(192),
    endpoint: z.string().url().optional(),
  }).strict()).max(4),
  maximumAdditionalCostMicros: z.string().regex(/^\d{1,20}$/),
  dataRoutingConsent: z.boolean(),
  eligibleErrorClasses: z.array(z.enum(['authentication', 'rate_limit', 'timeout', 'provider', 'malformed_output', 'schema_violation', 'unsupported_parameter', 'budget', 'configuration', 'capability', 'security'])).max(12),
  crossProviderTransmissionAllowed: z.boolean(),
}).strict();

export async function GET(request: NextRequest) {
  try {
    const actor = await resolveOwner(request);
    const runtimeValue = await getModelGatewayServerRuntime(actor);
    return NextResponse.json(await safeStatus(runtimeValue, actor));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await resolveOwner(request);
    const body = await request.json() as unknown;
    if (!isJsonObject(body) || typeof body.action !== 'string') {
      throw new GraphKernelError('INVALID_MODEL_SETTINGS_COMMAND', 'A typed model-settings action is required');
    }
    const runtimeValue = await getModelGatewayServerRuntime(actor);
    switch (body.action) {
      case 'save_credential': {
        const providerId = providerSchema.parse(body.providerId);
        const credentialId = optionalString(body.credentialId) ?? `credential-${randomUUID()}`;
        const credential = await runtimeValue.configurations.saveCredential({
          scope: actor,
          providerId,
          credentialId,
          apiKey: requiredString(body.apiKey, 'apiKey'),
          storageMode: body.storageMode === 'encrypted' ? 'encrypted' : body.storageMode === 'session' ? 'session' : invalidStorage(),
        });
        return NextResponse.json({ ...(await safeStatus(runtimeValue, actor)), credential });
      }
      case 'save_configuration': {
        const fallback = body.fallback === undefined ? disabledFallback() : parseFallback(body.fallback);
        await runtimeValue.configurations.saveConfiguration({
          scope: actor,
          providerId: providerSchema.parse(body.providerId),
          credentialId: requiredString(body.credentialId, 'credentialId'),
          endpoint: optionalString(body.endpoint),
          modelId: requiredString(body.modelId, 'modelId'),
          reasoningLevel: parseReasoning(body.reasoningLevel),
          perRunSpendingLimitMicros: parseMicros(body.perRunSpendingLimitMicros),
          warningThresholdBps: body.warningThresholdBps === undefined ? 8_000 : parseBasisPoints(body.warningThresholdBps),
          pricing: parsePricing(body.pricing),
          unknownPricingAcknowledged: body.unknownPricingAcknowledged === true,
          paidExecutionAcknowledged: body.paidExecutionAcknowledged === true,
          enabled: true,
          fallback,
        });
        return NextResponse.json(await safeStatus(runtimeValue, actor));
      }
      case 'test_connection': {
        const result = await runtimeValue.configurations.testConnection(actor);
        return NextResponse.json({ ...(await safeStatus(runtimeValue, actor)), probe: result.probe });
      }
      case 'inspect_openrouter_literal_metadata': {
        const metadata = await runtimeValue.configurations.inspectOpenRouterLiteralMetadata(
          actor,
          requiredString(body.modelId, 'modelId'),
        );
        return NextResponse.json({ ok: true, metadata });
      }
      case 'discover_openrouter_zero_cost_catalog': {
        const discovery = await runtimeValue.catalogDiscovery.discover(
          actor,
          catalogRequirementsFromNodePolicies(ANAMNESIS_NODE_MODEL_POLICIES),
        );
        return NextResponse.json({ ok: discovery.ok, discovery });
      }
      case 'resolve_openrouter_request_shape_candidate': {
        const selection = await runtimeValue.requestShapeValidation.selectCandidate(actor);
        return NextResponse.json({ ok: true, selection });
      }
      case 'inspect_openrouter_request_shape_endpoints': {
        const inspection = await runtimeValue.requestShapeValidation.inspectSelectedCandidate(actor);
        return NextResponse.json({ ok: inspection.result.ok, inspection });
      }
      case 'reevaluate_openrouter_request_shape_routes': {
        const observation = await runtimeValue.requestShapeValidation.reevaluateAndPinPersistedRoute(
          actor,
          requiredString(body.modelId, 'modelId'),
        );
        return NextResponse.json({ ok: true, observation });
      }
      case 'audit_openrouter_pinned_request_locally': {
        const audit = await runtimeValue.requestShapeValidation.auditPinnedRequestLocally(
          actor,
          requiredString(body.modelId, 'modelId'),
        );
        return NextResponse.json({ ok: true, audit });
      }
      case 'delete_credential': {
        await runtimeValue.configurations.deleteCredential(actor, requiredString(body.credentialId, 'credentialId'));
        return NextResponse.json(await safeStatus(runtimeValue, actor));
      }
      case 'disable_provider': {
        await runtimeValue.configurations.disable(actor);
        return NextResponse.json(await safeStatus(runtimeValue, actor));
      }
      default:
        throw new GraphKernelError('MODEL_SETTINGS_ACTION_NOT_ALLOWED', 'The requested model-settings action is not allowed');
    }
  } catch (error) {
    return errorResponse(error);
  }
}

async function safeStatus(runtimeValue: Awaited<ReturnType<typeof getModelGatewayServerRuntime>>, actor: { tenantId: string; userId: string }) {
  const status = await runtimeValue.configurations.status(actor);
  const probe = status.configuration?.latestProbe;
  const eligibility = Object.entries(ANAMNESIS_NODE_MODEL_POLICIES).map(([nodeId, policy]) => ({
    nodeId,
    capability: policy.capability,
    eligible: Boolean(probe?.passed && policy.minimumCapabilities.every((key) => capabilitySatisfied(probe.capabilities[key]))),
    minimumReasoningLevel: policy.minimumReasoningLevel,
    maximumCostMicros: policy.maximumCostMicros.toString(),
    maximumCallCostMicros: (policy.maximumCallCostMicros ?? policy.maximumCostMicros).toString(),
    missingCapabilities: policy.minimumCapabilities.filter((key) => !probe || !capabilitySatisfied(probe.capabilities[key])),
  }));
  const catalogRequirements = catalogRequirementsFromNodePolicies(ANAMNESIS_NODE_MODEL_POLICIES);
  const catalogSnapshot = await runtimeValue.catalogs.getCatalogSnapshot(actor, 'openrouter');
  return {
    ok: true,
    ...status,
    eligibility,
    pricingState: status.configuration?.pricing.state ?? 'unknown' as const,
    defaultModel: runtimeValue.defaultPolicy.resolve({
      snapshot: catalogSnapshot,
      requirements: catalogRequirements,
      now: new Date().toISOString(),
    }),
    liveValidation: await runtimeValue.liveValidation.status(actor),
  };
}

async function resolveOwner(request: NextRequest) {
  const configuration = readProfileAnamnesisConfiguration();
  return createActorResolver(configuration).resolve(request, 'owner');
}

function parseFallback(value: unknown): ExplicitFallbackPolicy {
  const parsed = fallbackSchema.parse(value);
  return { ...parsed, maximumAdditionalCostMicros: BigInt(parsed.maximumAdditionalCostMicros) };
}

function parseReasoning(value: unknown) {
  const parsed = z.enum(['economy', 'balanced', 'deep', 'maximum']).safeParse(value);
  if (!parsed.success) throw new GraphKernelError('INVALID_MODEL_SETTINGS_COMMAND', 'reasoningLevel is invalid');
  return parsed.data;
}

function parseMicros(value: unknown): bigint {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value)) {
    throw new GraphKernelError('INVALID_MODEL_SETTINGS_COMMAND', 'Spending limit must be integer micros');
  }
  return BigInt(value);
}

function parseBasisPoints(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10_000) {
    throw new GraphKernelError('INVALID_MODEL_SETTINGS_COMMAND', 'warningThresholdBps is invalid');
  }
  return value;
}

function parsePricing(value: unknown): ModelPricing {
  if (value === undefined) return { state: 'unknown', currency: 'USD' };
  if (!isJsonObject(value) || value.currency !== 'USD') {
    throw new GraphKernelError('INVALID_MODEL_SETTINGS_COMMAND', 'pricing is invalid');
  }
  if (value.state === 'unknown') return { state: 'unknown', currency: 'USD' };
  if (value.state !== 'configured') {
    throw new GraphKernelError('INVALID_MODEL_SETTINGS_COMMAND', 'pricing state is invalid');
  }
  return {
    state: 'configured',
    currency: 'USD',
    inputMicrosPerMillionTokens: parseMicros(value.inputMicrosPerMillionTokens),
    outputMicrosPerMillionTokens: parseMicros(value.outputMicrosPerMillionTokens),
    effectiveAt: new Date().toISOString(),
    source: 'user-configured',
  };
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new GraphKernelError('INVALID_MODEL_SETTINGS_COMMAND', `${name} is required`);
  }
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function invalidStorage(): never {
  throw new GraphKernelError('INVALID_MODEL_SETTINGS_COMMAND', 'storageMode must be session or encrypted');
}

function capabilitySatisfied(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  return Array.isArray(value) && value.length > 0;
}

function errorResponse(error: unknown) {
  const safe = error instanceof GraphKernelError
    ? error
    : new GraphKernelError('MODEL_SETTINGS_REQUEST_FAILED', 'Model settings request failed safely');
  const status = safe.code.includes('DATABASE') || safe.code.includes('MIGRATION')
    ? 503
    : safe.code.includes('RATE_LIMIT') || safe.code.includes('PROVIDER')
      ? 502
      : safe.code.includes('AUTHENTICATED') ? 401 : 400;
  return NextResponse.json({ ok: false, error: { code: safe.code, message: safe.message } }, { status });
}
