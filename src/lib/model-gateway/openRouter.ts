import { GraphKernelError, isJsonObject, type JsonObject } from '../graph-kernel';
import type { ModelPricing, PricingVerificationStatus, RawModelUsage } from './types';

export const OPENROUTER_PROVIDER_ID = 'openrouter' as const;
export const OPENROUTER_DEFAULT_FREE_CANDIDATE_MODEL = 'microsoft/mai-ds-r1:free';
export const OPENROUTER_PRICING_SOURCE = 'openrouter-models-api';

export const OPENROUTER_REQUEST_POLICY = Object.freeze({
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny' as const,
});

const REQUIRED_TEXT_PRICE_FIELDS = [
  'prompt',
  'completion',
  'request',
  'internal_reasoning',
  'input_cache_read',
  'input_cache_write',
] as const;

type OpenRouterHttpClient = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class OpenRouterModelMetadataVerifier {
  constructor(
    private readonly http: OpenRouterHttpClient = fetch,
    private readonly now: () => Date = () => new Date(),
    private readonly validityMs = 24 * 60 * 60 * 1000,
  ) {}

  async verify(input: {
    endpoint: string;
    modelId: string;
    credential: string;
    signal?: AbortSignal;
  }): Promise<ModelPricing> {
    const checkedAt = this.now();
    const url = openRouterModelMetadataUrl(input.endpoint, input.modelId);
    let response: Response;
    try {
      response = await this.http(url, {
        method: 'GET',
        headers: { authorization: `Bearer ${input.credential}` },
        signal: input.signal,
      });
    } catch {
      throw new GraphKernelError(
        'MODEL_PRICING_METADATA_UNREACHABLE',
        'OpenRouter pricing metadata could not be reached safely',
        true,
        { errorClass: 'provider', providerCallMade: true },
      );
    }
    if (response.status === 404) {
      return unavailablePricing(input.modelId, checkedAt, this.validityMs);
    }
    if (!response.ok) throw openRouterMetadataHttpError(response.status);
    let value: unknown;
    try {
      value = await response.json() as unknown;
    } catch {
      return unknownPricing(input.modelId, checkedAt, this.validityMs, 'UNKNOWN');
    }
    return parseOpenRouterModelMetadata(value, input.modelId, checkedAt, this.validityMs);
  }
}

export function parseOpenRouterModelMetadata(
  value: unknown,
  requestedModelId: string,
  checkedAt = new Date(),
  validityMs = 24 * 60 * 60 * 1000,
): ModelPricing {
  const envelope = isJsonObject(value) && isJsonObject(value.data) ? value.data : value;
  if (!isJsonObject(envelope) || envelope.id !== requestedModelId) {
    return unknownPricing(requestedModelId, checkedAt, validityMs, 'UNKNOWN');
  }
  const pricing = isJsonObject(envelope.pricing) ? envelope.pricing : undefined;
  const parsed = new Map<string, bigint>();
  if (pricing) {
    for (const key of REQUIRED_TEXT_PRICE_FIELDS) {
      const amount = decimalToScaledInteger(pricing[key], 12);
      if (amount !== undefined) parsed.set(key, amount);
    }
  }
  const anyPositive = [...parsed.values()].some((amount) => amount > BigInt(0));
  const allRequiredZero = REQUIRED_TEXT_PRICE_FIELDS.every((key) => parsed.get(key) === BigInt(0));
  const status: PricingVerificationStatus = anyPositive
    ? 'PAID'
    : allRequiredZero ? 'VERIFIED_ZERO_COST' : 'UNKNOWN';
  const input = parsed.get('prompt');
  const output = parsed.get('completion');
  const verifiedAt = checkedAt.toISOString();
  const supportedParameters = Array.isArray(envelope.supported_parameters)
    ? envelope.supported_parameters.filter((item): item is string => typeof item === 'string')
    : [];
  const contextWindowTokens = safePositiveInteger(envelope.context_length);
  return {
    state: status !== 'UNKNOWN' && input !== undefined && output !== undefined ? 'configured' : 'unknown',
    currency: 'USD',
    inputMicrosPerMillionTokens: input,
    outputMicrosPerMillionTokens: output,
    requestMicrosPerRequest: decimalToScaledInteger(pricing?.request, 6),
    reasoningMicrosPerMillionTokens: parsed.get('internal_reasoning'),
    cachedInputReadMicrosPerMillionTokens: parsed.get('input_cache_read'),
    cachedInputWriteMicrosPerMillionTokens: parsed.get('input_cache_write'),
    effectiveAt: verifiedAt,
    source: OPENROUTER_PRICING_SOURCE,
    verification: {
      providerId: OPENROUTER_PROVIDER_ID,
      modelId: requestedModelId,
      source: OPENROUTER_PRICING_SOURCE,
      verifiedAt,
      expiresAt: new Date(checkedAt.getTime() + validityMs).toISOString(),
      status,
      zeroCostEligible: status === 'VERIFIED_ZERO_COST',
      existence: 'VERIFIED',
      reachability: 'REACHABLE',
      supportedParameters,
      contextWindowTokens,
      zdrEligibility: 'UNKNOWN',
    },
  };
}

export function effectivePricingVerificationStatus(
  pricing: ModelPricing,
  providerId: string,
  modelId: string,
  now: string,
): PricingVerificationStatus {
  const verification = pricing.verification;
  if (!verification || verification.providerId !== providerId || verification.modelId !== modelId) return 'UNKNOWN';
  const current = Date.parse(now);
  const verifiedAt = Date.parse(verification.verifiedAt);
  const expiresAt = Date.parse(verification.expiresAt);
  if (!Number.isFinite(current) || !Number.isFinite(verifiedAt) || !Number.isFinite(expiresAt) ||
    verifiedAt > current || expiresAt <= verifiedAt) return 'UNKNOWN';
  if (expiresAt <= current || pricing.state === 'stale' || verification.status === 'STALE') return 'STALE';
  if (verification.status === 'VERIFIED_ZERO_COST') {
    const requiredAmounts = [
      pricing.inputMicrosPerMillionTokens,
      pricing.outputMicrosPerMillionTokens,
      pricing.requestMicrosPerRequest,
      pricing.reasoningMicrosPerMillionTokens,
      pricing.cachedInputReadMicrosPerMillionTokens,
      pricing.cachedInputWriteMicrosPerMillionTokens,
    ];
    if (!verification.zeroCostEligible || requiredAmounts.some((amount) => amount !== BigInt(0))) return 'UNKNOWN';
  }
  return verification.status;
}

export function openRouterUsage(value: unknown): Pick<RawModelUsage, 'reportedCostMicros'> {
  if (!isJsonObject(value)) return {};
  const reportedCostMicros = decimalToScaledInteger(value.cost, 6);
  return reportedCostMicros === undefined ? {} : { reportedCostMicros };
}

export function safeOpenRouterRoutingMetadata(response: JsonObject): {
  upstreamProvider?: string;
  routingMetadata?: JsonObject;
} {
  const metadata = isJsonObject(response.openrouter_metadata) ? response.openrouter_metadata : {};
  const upstreamProvider = firstString(
    response.provider,
    metadata.provider_name,
    metadata.provider,
    metadata.provider_slug,
  );
  const routingMetadata: JsonObject = {};
  for (const key of ['provider_name', 'provider_slug', 'model', 'route', 'service_tier', 'data_collection', 'zdr']) {
    const item = metadata[key];
    if (typeof item === 'string' || typeof item === 'boolean' ||
      (typeof item === 'number' && Number.isFinite(item))) routingMetadata[key] = item;
  }
  return {
    upstreamProvider,
    ...(Object.keys(routingMetadata).length > 0 ? { routingMetadata } : {}),
  };
}

export function openRouterModelMetadataUrl(endpoint: string, modelId: string): string {
  const separator = modelId.indexOf('/');
  if (separator < 1 || separator === modelId.length - 1) {
    throw new GraphKernelError('INVALID_MODEL_CONFIGURATION', 'OpenRouter model id must use author/model form');
  }
  const author = encodeURIComponent(modelId.slice(0, separator));
  const slug = encodeURIComponent(modelId.slice(separator + 1));
  return `${endpoint.replace(/\/$/, '')}/model/${author}/${slug}`;
}

export function decimalToScaledInteger(value: unknown, scalePower: number): bigint | undefined {
  const text = typeof value === 'string'
    ? value.trim()
    : typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value.toString() : undefined;
  if (!text) return undefined;
  const match = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match) return undefined;
  const digits = BigInt(`${match[1]}${match[2] ?? ''}`);
  const exponent = Number(match[3] ?? '0') - (match[2]?.length ?? 0) + scalePower;
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) return undefined;
  if (exponent >= 0) return digits * (BigInt(10) ** BigInt(exponent));
  const divisor = BigInt(10) ** BigInt(-exponent);
  return (digits + divisor - BigInt(1)) / divisor;
}

function unavailablePricing(modelId: string, checkedAt: Date, validityMs: number): ModelPricing {
  const pricing = unknownPricing(modelId, checkedAt, validityMs, 'UNAVAILABLE');
  return pricing;
}

function unknownPricing(
  modelId: string,
  checkedAt: Date,
  validityMs: number,
  existence: 'UNAVAILABLE' | 'UNKNOWN',
): ModelPricing {
  const verifiedAt = checkedAt.toISOString();
  return {
    state: 'unknown',
    currency: 'USD',
    effectiveAt: verifiedAt,
    source: OPENROUTER_PRICING_SOURCE,
    verification: {
      providerId: OPENROUTER_PROVIDER_ID,
      modelId,
      source: OPENROUTER_PRICING_SOURCE,
      verifiedAt,
      expiresAt: new Date(checkedAt.getTime() + validityMs).toISOString(),
      status: 'UNKNOWN',
      zeroCostEligible: false,
      existence,
      reachability: 'REACHABLE',
      supportedParameters: [],
      zdrEligibility: 'UNKNOWN',
    },
  };
}

function openRouterMetadataHttpError(status: number): GraphKernelError {
  const details = { errorClass: status === 401 || status === 403 ? 'authentication' : 'provider', httpStatus: status, providerCallMade: true };
  if (status === 401 || status === 403) {
    return new GraphKernelError('MODEL_AUTHENTICATION', 'OpenRouter metadata authentication failed', false, details);
  }
  return new GraphKernelError('MODEL_PRICING_METADATA_UNAVAILABLE', `OpenRouter pricing metadata returned HTTP ${status}`, status >= 500, details);
}

function safePositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && value.length > 0);
}
