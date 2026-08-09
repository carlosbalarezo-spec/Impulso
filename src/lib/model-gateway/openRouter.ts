import { GraphKernelError, isJsonObject, type JsonObject } from '../graph-kernel';
import type { ModelPricing, PricingVerificationStatus, RawModelUsage } from './types';

export const OPENROUTER_PROVIDER_ID = 'openrouter' as const;
export const OPENROUTER_PRICING_SOURCE = 'openrouter-models-api';

export const OPENROUTER_REQUEST_POLICY = Object.freeze({
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny' as const,
  zdr: true,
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

  async inspectLiteral(input: {
    endpoint: string;
    modelId: string;
    credential: string;
    signal?: AbortSignal;
  }): Promise<OpenRouterLiteralMetadataDiagnostic> {
    const checkedAt = this.now();
    const logicalPath = openRouterLiteralModelPath(input.modelId);
    const request = new Request(`${input.endpoint.replace(/\/$/, '')}${logicalPath}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${input.credential}` },
      signal: input.signal,
    });
    const serializedPath = new URL(request.url).pathname;
    const started = Date.now();
    let response: Response;
    try {
      response = await this.http(request);
    } catch {
      return {
        logicalPath,
        serializedPath,
        checkedAt: checkedAt.toISOString(),
        existenceStatus: 'UNKNOWN',
        error: { code: 'NETWORK_ERROR', message: 'OpenRouter metadata request failed safely.' },
        elapsedMs: Date.now() - started,
        requestCount: 1,
      };
    }
    const contentType = response.headers.get('content-type') ?? undefined;
    let value: unknown;
    try {
      value = await response.json() as unknown;
    } catch {
      value = undefined;
    }
    const envelope = isJsonObject(value) && isJsonObject(value.data) ? value.data : undefined;
    const error = isJsonObject(value) && isJsonObject(value.error) ? value.error : undefined;
    const pricing = envelope
      ? parseOpenRouterModelMetadata(value, input.modelId, checkedAt, this.validityMs)
      : undefined;
    return {
      logicalPath,
      serializedPath,
      checkedAt: checkedAt.toISOString(),
      httpStatus: response.status,
      contentType,
      existenceStatus: envelope && typeof envelope.id === 'string'
        ? 'VERIFIED'
        : response.status === 404 ? 'UNAVAILABLE' : 'UNKNOWN',
      error: error ? {
        code: safeProviderErrorScalar(error.code),
        message: safeProviderErrorText(error.message),
      } : undefined,
      modelId: envelope ? firstString(envelope.id) : undefined,
      canonicalSlug: envelope ? firstString(envelope.canonical_slug) : undefined,
      pricing: pricing ? safeDiagnosticPricing(pricing) : undefined,
      context: envelope ? safeDiagnosticContext(envelope) : undefined,
      providerAvailability: envelope ? safeDiagnosticProviderAvailability(envelope) : undefined,
      privacy: envelope ? safeDiagnosticPrivacy(envelope) : undefined,
      elapsedMs: Date.now() - started,
      requestCount: 1,
    };
  }
}

export interface OpenRouterLiteralMetadataDiagnostic {
  logicalPath: string;
  serializedPath: string;
  checkedAt: string;
  httpStatus?: number;
  contentType?: string;
  existenceStatus: 'VERIFIED' | 'UNAVAILABLE' | 'UNKNOWN';
  error?: { code?: string; message?: string };
  modelId?: string;
  canonicalSlug?: string;
  pricing?: {
    state: ModelPricing['state'];
    verificationStatus?: PricingVerificationStatus;
    zeroCostEligible: boolean;
    inputMicrosPerMillionTokens?: string;
    outputMicrosPerMillionTokens?: string;
    requestMicrosPerRequest?: string;
    reasoningMicrosPerMillionTokens?: string;
    cachedInputReadMicrosPerMillionTokens?: string;
    cachedInputWriteMicrosPerMillionTokens?: string;
  };
  context?: {
    contextWindowTokens?: number;
    supportedParameters: string[];
    inputModalities: string[];
    outputModalities: string[];
    reasoningEfforts: string[];
  };
  providerAvailability?: {
    metadataExposed: boolean;
    contextWindowTokens?: number;
    maximumCompletionTokens?: number;
    moderated?: boolean;
  };
  privacy?: {
    metadataExposed: boolean;
    dataCollection?: string;
    zdr?: boolean;
  };
  elapsedMs: number;
  requestCount: 1;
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

export function openRouterUsage(value: unknown): Pick<
  RawModelUsage,
  'reportedCostMicros' | 'reportedCostUsd' | 'upstreamInferenceCostUsd'
> {
  if (!isJsonObject(value)) return {};
  const reportedCostUsd = safeDecimal(value.cost);
  const reportedCostMicros = decimalToScaledInteger(value.cost, 6);
  const costDetails = isJsonObject(value.cost_details) ? value.cost_details : {};
  const upstreamInferenceCostUsd = safeDecimal(costDetails.upstream_inference_cost);
  return {
    ...(reportedCostMicros !== undefined ? { reportedCostMicros } : {}),
    ...(reportedCostUsd !== undefined ? { reportedCostUsd } : {}),
    ...(upstreamInferenceCostUsd !== undefined ? { upstreamInferenceCostUsd } : {}),
  };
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
  for (const key of ['requested', 'strategy', 'summary', 'attempt', 'is_byok']) {
    const item = metadata[key];
    if (typeof item === 'string' || typeof item === 'boolean' ||
      (typeof item === 'number' && Number.isSafeInteger(item) && item >= 0)) routingMetadata[key] = item;
  }
  if (isJsonObject(metadata.endpoints)) {
    const endpoints: JsonObject = {};
    if (typeof metadata.endpoints.total === 'number' && Number.isSafeInteger(metadata.endpoints.total) && metadata.endpoints.total >= 0) {
      endpoints.total = metadata.endpoints.total;
    }
    if (Array.isArray(metadata.endpoints.available)) {
      endpoints.available = metadata.endpoints.available.filter(isJsonObject).slice(0, 64).map((candidate) => ({
        ...(typeof candidate.provider === 'string' ? { provider: candidate.provider.slice(0, 128) } : {}),
        ...(typeof candidate.model === 'string' ? { model: candidate.model.slice(0, 192) } : {}),
        ...(typeof candidate.selected === 'boolean' ? { selected: candidate.selected } : {}),
      }));
    }
    if (Object.keys(endpoints).length > 0) routingMetadata.endpoints = endpoints;
  }
  if (Array.isArray(metadata.attempts)) {
    routingMetadata.attempts = metadata.attempts.filter(isJsonObject).slice(0, 16).map((attempt) => ({
      ...(typeof attempt.provider === 'string' ? { provider: attempt.provider.slice(0, 128) } : {}),
      ...(typeof attempt.model === 'string' ? { model: attempt.model.slice(0, 192) } : {}),
      ...(typeof attempt.status === 'number' && Number.isSafeInteger(attempt.status) ? { status: attempt.status } : {}),
    }));
  }
  if (Array.isArray(metadata.pipeline)) {
    routingMetadata.pipeline = metadata.pipeline.filter(isJsonObject).slice(0, 32).map((stage) => {
      const stageData = isJsonObject(stage.data) ? stage.data : undefined;
      return {
        ...(typeof stage.type === 'string' ? { type: stage.type.slice(0, 128) } : {}),
        ...(typeof stage.name === 'string' ? { name: stage.name.slice(0, 128) } : {}),
        ...(stageData ? {
          summary: Object.fromEntries([
          'summary', 'reason', 'category', 'filter', 'constraint', 'action', 'status',
          'rejection_category', 'rejection_reason',
          ].flatMap((key) => typeof stageData[key] === 'string'
            ? [[key, String(stageData[key]).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 256)]] : [])),
        } : {}),
      };
    });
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

function openRouterLiteralModelPath(modelId: string): string {
  const separator = modelId.indexOf('/');
  if (separator < 1 || separator === modelId.length - 1) {
    throw new GraphKernelError('INVALID_MODEL_CONFIGURATION', 'OpenRouter model id must use author/model form');
  }
  const author = encodeURIComponent(modelId.slice(0, separator));
  const slug = modelId.slice(separator + 1);
  if (!/^[a-zA-Z0-9._~-]+(?::[a-zA-Z0-9._~-]+)?$/.test(slug)) {
    throw new GraphKernelError('INVALID_MODEL_CONFIGURATION', 'OpenRouter literal model slug is invalid');
  }
  return `/model/${author}/${slug}`;
}

function safeDiagnosticPricing(pricing: ModelPricing): NonNullable<OpenRouterLiteralMetadataDiagnostic['pricing']> {
  return {
    state: pricing.state,
    verificationStatus: pricing.verification?.status,
    zeroCostEligible: pricing.verification?.zeroCostEligible === true,
    inputMicrosPerMillionTokens: pricing.inputMicrosPerMillionTokens?.toString(),
    outputMicrosPerMillionTokens: pricing.outputMicrosPerMillionTokens?.toString(),
    requestMicrosPerRequest: pricing.requestMicrosPerRequest?.toString(),
    reasoningMicrosPerMillionTokens: pricing.reasoningMicrosPerMillionTokens?.toString(),
    cachedInputReadMicrosPerMillionTokens: pricing.cachedInputReadMicrosPerMillionTokens?.toString(),
    cachedInputWriteMicrosPerMillionTokens: pricing.cachedInputWriteMicrosPerMillionTokens?.toString(),
  };
}

function safeDiagnosticContext(envelope: JsonObject): NonNullable<OpenRouterLiteralMetadataDiagnostic['context']> {
  const architecture = isJsonObject(envelope.architecture) ? envelope.architecture : {};
  const reasoning = isJsonObject(envelope.reasoning) ? envelope.reasoning : {};
  return {
    contextWindowTokens: safePositiveInteger(envelope.context_length),
    supportedParameters: safeStringArray(envelope.supported_parameters),
    inputModalities: safeStringArray(architecture.input_modalities),
    outputModalities: safeStringArray(architecture.output_modalities),
    reasoningEfforts: safeStringArray(reasoning.supported_efforts),
  };
}

function safeDiagnosticProviderAvailability(
  envelope: JsonObject,
): NonNullable<OpenRouterLiteralMetadataDiagnostic['providerAvailability']> {
  const topProvider = isJsonObject(envelope.top_provider) ? envelope.top_provider : {};
  return {
    metadataExposed: Object.keys(topProvider).length > 0,
    contextWindowTokens: safePositiveInteger(topProvider.context_length),
    maximumCompletionTokens: safePositiveInteger(topProvider.max_completion_tokens),
    moderated: typeof topProvider.is_moderated === 'boolean' ? topProvider.is_moderated : undefined,
  };
}

function safeDiagnosticPrivacy(envelope: JsonObject): NonNullable<OpenRouterLiteralMetadataDiagnostic['privacy']> {
  const topProvider = isJsonObject(envelope.top_provider) ? envelope.top_provider : {};
  const dataCollection = firstString(envelope.data_collection, topProvider.data_collection);
  const zdr = typeof envelope.zdr === 'boolean'
    ? envelope.zdr
    : typeof topProvider.zdr === 'boolean' ? topProvider.zdr : undefined;
  return {
    metadataExposed: dataCollection !== undefined || zdr !== undefined,
    dataCollection,
    zdr,
  };
}

function safeStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').slice(0, 128)
    : [];
}

function safeProviderErrorScalar(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  return String(value).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 96) || undefined;
}

function safeProviderErrorText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 256) || undefined;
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

function safeDecimal(value: unknown): string | undefined {
  const text = typeof value === 'string'
    ? value.trim()
    : typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value.toString() : undefined;
  return text && /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text) ? text : undefined;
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
