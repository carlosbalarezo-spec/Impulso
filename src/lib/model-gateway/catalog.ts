import { GraphKernelError, isJsonObject, type JsonObject } from '../graph-kernel';
import type {
  CredentialScope,
  ModelConfigurationRepository,
  ModelProviderRegistry,
  NodeModelPolicy,
} from './types';
import { decimalToScaledInteger, OPENROUTER_PROVIDER_ID } from './openRouter';
import { resolveProviderEndpoint } from './registry';

export const OPENROUTER_CATALOG_SOURCE = 'openrouter-models-api' as const;
export const OPENROUTER_CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
export const OPENROUTER_MINIMUM_CONTEXT_TOKENS = 16_384;

const REQUIRED_ZERO_PRICE_FIELDS = [
  'prompt',
  'completion',
  'request',
  'internal_reasoning',
  'input_cache_read',
  'input_cache_write',
] as const;

type OpenRouterCatalogHttpClient = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type CatalogFreshnessStatus = 'FRESH' | 'STALE' | 'INVALID';
export type CatalogModelEligibility =
  | 'DISCOVERED_ZERO_COST'
  | 'CAPABILITY_CANDIDATE'
  | 'INELIGIBLE'
  | 'UNKNOWN';
export type CatalogRouteEligibility = 'ROUTE_VALIDATION_REQUIRED' | 'INELIGIBLE';
export type CatalogDiscoveryClassification =
  | CatalogModelEligibility
  | Extract<CatalogRouteEligibility, 'ROUTE_VALIDATION_REQUIRED'>;

export interface CatalogPriceEvidence {
  status: 'VERIFIED_ZERO_COST' | 'PAID' | 'UNKNOWN';
  zeroCostEligible: boolean;
  inputUsdPerToken?: string;
  outputUsdPerToken?: string;
  requestUsd?: string;
  reasoningUsdPerToken?: string;
  cachedInputReadUsdPerToken?: string;
  cachedInputWriteUsdPerToken?: string;
}

export interface OpenRouterCatalogModelRecord {
  providerId: typeof OPENROUTER_PROVIDER_ID;
  modelId: string;
  canonicalModelId: string;
  contextLengthTokens?: number;
  maximumOutputTokens?: number;
  inputModalities: string[];
  outputModalities: string[];
  textGeneration: boolean;
  supportedParameters: string[];
  structuredOutputAdvertised: boolean;
  maximumOutputControlAdvertised: boolean;
  reasoningAdvertised: boolean;
  reasoningEfforts: string[];
  pricing: CatalogPriceEvidence;
  privacyMetadata: {
    exposed: boolean;
    dataCollection?: string;
    zdr?: boolean;
  };
  source: typeof OPENROUTER_CATALOG_SOURCE;
  fetchedAt: string;
}

export interface OpenRouterCatalogSnapshot {
  providerId: typeof OPENROUTER_PROVIDER_ID;
  source: typeof OPENROUTER_CATALOG_SOURCE;
  fetchedAt: string;
  expiresAt: string;
  httpStatus: number;
  contentType?: string;
  schemaMetadata: {
    objectType?: string;
    version?: string;
  };
  returnedRecordCount: number;
  malformedRecordCount: number;
  duplicateIdCount: number;
  records: OpenRouterCatalogModelRecord[];
}

export interface ModelCatalogRepository {
  saveCatalogSnapshot(scope: CredentialScope, snapshot: OpenRouterCatalogSnapshot): Promise<void>;
  getCatalogSnapshot(
    scope: CredentialScope,
    providerId: typeof OPENROUTER_PROVIDER_ID,
  ): Promise<OpenRouterCatalogSnapshot | undefined>;
}

export interface CatalogNodeRequirement {
  nodeId: string;
  minimumContextTokens: number;
  maximumOutputTokens: number;
  structuredOutputRequired: boolean;
  reasoningControlsRequired: boolean;
}

export interface CatalogCandidateResolution {
  providerId: typeof OPENROUTER_PROVIDER_ID;
  modelId: string;
  canonicalModelId: string;
  pricing: CatalogPriceEvidence;
  contextLengthTokens?: number;
  maximumOutputTokens?: number;
  structuredOutputAdvertised: boolean;
  maximumOutputControlAdvertised: boolean;
  reasoningAdvertised: boolean;
  reasoningEfforts: string[];
  supportedParameters: string[];
  eligibleNodeIds: string[];
  incompatibleNodeIds: string[];
  modelEligibility: Extract<CatalogModelEligibility, 'CAPABILITY_CANDIDATE'>;
  routeEligibility: Extract<CatalogRouteEligibility, 'ROUTE_VALIDATION_REQUIRED'>;
  discoveryClassification: Extract<CatalogDiscoveryClassification, 'ROUTE_VALIDATION_REQUIRED'>;
}

export interface DefaultFreeCatalogResolution {
  providerId: typeof OPENROUTER_PROVIDER_ID;
  status: 'DISCOVERY_REQUIRED' | 'STALE' | 'NO_CAPABILITY_CANDIDATE' | 'SHORTLIST_READY';
  message: string;
  source?: typeof OPENROUTER_CATALOG_SOURCE;
  fetchedAt?: string;
  expiresAt?: string;
  freshness: CatalogFreshnessStatus;
  returnedRecordCount: number;
  verifiedZeroCostRecordCount: number;
  capabilityCandidateCount: number;
  shortlist: CatalogCandidateResolution[];
  automaticSelection: false;
  routeValidationRequired: true;
  policy: {
    allowFallbacks: false;
    requireParameters: true;
    dataCollection: 'deny';
  };
}

export interface OpenRouterCatalogRequestDiagnostic {
  logicalPath: '/models';
  serializedPath: string;
  timestamp: string;
  latencyMs: number;
  requestCount: 1;
  incrementalCostUsd: '0';
  httpStatus?: number;
  contentType?: string;
  recordsReturned?: number;
  schemaMetadata?: OpenRouterCatalogSnapshot['schemaMetadata'];
  error?: { code: string; message: string };
}

export type OpenRouterCatalogFetchResult =
  | { ok: true; diagnostic: OpenRouterCatalogRequestDiagnostic; snapshot: OpenRouterCatalogSnapshot }
  | { ok: false; diagnostic: OpenRouterCatalogRequestDiagnostic };

export type OpenRouterCatalogDiscoveryResult =
  | {
    ok: true;
    diagnostic: OpenRouterCatalogRequestDiagnostic;
    resolution: DefaultFreeCatalogResolution;
  }
  | {
    ok: false;
    diagnostic: OpenRouterCatalogRequestDiagnostic;
  };

export class OpenRouterModelCatalogClient {
  constructor(
    private readonly http: OpenRouterCatalogHttpClient = fetch,
    private readonly now: () => Date = () => new Date(),
    private readonly clockMs: () => number = () => Date.now(),
    private readonly validityMs = OPENROUTER_CATALOG_TTL_MS,
  ) {}

  async fetchCatalog(input: { endpoint: string; signal?: AbortSignal }): Promise<OpenRouterCatalogFetchResult> {
    const timestamp = this.now();
    const logicalPath = '/models' as const;
    const request = new Request(`${input.endpoint.replace(/\/$/, '')}${logicalPath}`, {
      method: 'GET',
      signal: input.signal,
    });
    const serializedPath = new URL(request.url).pathname;
    const started = this.clockMs();
    let response: Response;
    try {
      response = await this.http(request);
    } catch {
      return {
        ok: false,
        diagnostic: {
          logicalPath,
          serializedPath,
          timestamp: timestamp.toISOString(),
          latencyMs: nonNegativeElapsed(started, this.clockMs()),
          requestCount: 1,
          incrementalCostUsd: '0',
          error: { code: 'NETWORK_ERROR', message: 'OpenRouter catalog request failed safely.' },
        },
      };
    }
    const contentType = response.headers.get('content-type') ?? undefined;
    let value: unknown;
    try {
      value = await response.json() as unknown;
    } catch {
      value = undefined;
    }
    const baseDiagnostic: OpenRouterCatalogRequestDiagnostic = {
      logicalPath,
      serializedPath,
      timestamp: timestamp.toISOString(),
      latencyMs: nonNegativeElapsed(started, this.clockMs()),
      requestCount: 1,
      incrementalCostUsd: '0',
      httpStatus: response.status,
      contentType,
    };
    if (!response.ok) {
      return {
        ok: false,
        diagnostic: {
          ...baseDiagnostic,
          error: safeCatalogError(value, response.status),
        },
      };
    }
    let snapshot: OpenRouterCatalogSnapshot;
    try {
      snapshot = parseOpenRouterModelCatalog(value, {
        fetchedAt: timestamp,
        validityMs: this.validityMs,
        httpStatus: response.status,
        contentType,
      });
    } catch {
      return {
        ok: false,
        diagnostic: {
          ...baseDiagnostic,
          error: {
            code: 'MODEL_CATALOG_SCHEMA_INVALID',
            message: 'OpenRouter catalog response did not match the supported Models API shape.',
          },
        },
      };
    }
    return {
      ok: true,
      diagnostic: {
        ...baseDiagnostic,
        recordsReturned: snapshot.returnedRecordCount,
        schemaMetadata: { ...snapshot.schemaMetadata },
      },
      snapshot,
    };
  }
}

export class OpenRouterCatalogDiscoveryService {
  constructor(
    private readonly configurations: ModelConfigurationRepository,
    private readonly providers: ModelProviderRegistry,
    private readonly catalogs: ModelCatalogRepository,
    private readonly client: OpenRouterModelCatalogClient,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async discover(
    scope: CredentialScope,
    requirements: CatalogNodeRequirement[],
  ): Promise<OpenRouterCatalogDiscoveryResult> {
    const configuration = await this.configurations.get(scope);
    if (!configuration || configuration.providerId !== OPENROUTER_PROVIDER_ID) {
      throw new GraphKernelError(
        'OPENROUTER_CATALOG_CONFIGURATION_REQUIRED',
        'Catalog discovery requires an active OpenRouter configuration.',
      );
    }
    const preset = this.providers.getPreset(OPENROUTER_PROVIDER_ID);
    const endpoint = resolveProviderEndpoint(preset, configuration.endpoint);
    if (endpoint !== preset.baseUrl) {
      throw new GraphKernelError(
        'OPENROUTER_CATALOG_ENDPOINT_MISMATCH',
        'Catalog discovery requires the official OpenRouter endpoint.',
      );
    }
    const fetched = await this.client.fetchCatalog({ endpoint });
    if (!fetched.ok) return fetched;
    await this.catalogs.saveCatalogSnapshot(scope, fetched.snapshot);
    return {
      ok: true,
      diagnostic: fetched.diagnostic,
      resolution: resolveDefaultFreeCatalog({
        snapshot: fetched.snapshot,
        requirements,
        now: this.now(),
      }),
    };
  }

  async resolveCached(
    scope: CredentialScope,
    requirements: CatalogNodeRequirement[],
  ): Promise<DefaultFreeCatalogResolution> {
    return resolveDefaultFreeCatalog({
      snapshot: await this.catalogs.getCatalogSnapshot(scope, OPENROUTER_PROVIDER_ID),
      requirements,
      now: this.now(),
    });
  }
}

export function parseOpenRouterModelCatalog(
  value: unknown,
  input: {
    fetchedAt?: Date;
    validityMs?: number;
    httpStatus?: number;
    contentType?: string;
  } = {},
): OpenRouterCatalogSnapshot {
  if (!isJsonObject(value) || !Array.isArray(value.data)) {
    throw new GraphKernelError('MODEL_CATALOG_SCHEMA_INVALID', 'OpenRouter catalog must contain a data array.');
  }
  const fetchedAt = input.fetchedAt ?? new Date();
  const validityMs = input.validityMs ?? OPENROUTER_CATALOG_TTL_MS;
  if (!Number.isFinite(fetchedAt.getTime()) || !Number.isSafeInteger(validityMs) || validityMs <= 0) {
    throw new GraphKernelError('MODEL_CATALOG_TIME_INVALID', 'OpenRouter catalog freshness policy is invalid.');
  }
  const normalized: OpenRouterCatalogModelRecord[] = [];
  let malformedRecordCount = 0;
  for (const item of value.data) {
    const record = normalizeCatalogRecord(item, fetchedAt.toISOString());
    if (record) normalized.push(record);
    else malformedRecordCount += 1;
  }
  const idCounts = new Map<string, number>();
  for (const record of normalized) idCounts.set(record.modelId, (idCounts.get(record.modelId) ?? 0) + 1);
  const duplicateIds = new Set([...idCounts].filter(([, count]) => count > 1).map(([id]) => id));
  const records = normalized
    .filter((record) => !duplicateIds.has(record.modelId))
    .sort((left, right) => left.canonicalModelId.localeCompare(right.canonicalModelId) || left.modelId.localeCompare(right.modelId));
  return {
    providerId: OPENROUTER_PROVIDER_ID,
    source: OPENROUTER_CATALOG_SOURCE,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: new Date(fetchedAt.getTime() + validityMs).toISOString(),
    httpStatus: input.httpStatus ?? 200,
    contentType: input.contentType,
    schemaMetadata: catalogSchemaMetadata(value),
    returnedRecordCount: value.data.length,
    malformedRecordCount,
    duplicateIdCount: duplicateIds.size,
    records,
  };
}

export function catalogRequirementsFromNodePolicies(
  policies: Record<string, NodeModelPolicy>,
  minimumContextTokens = OPENROUTER_MINIMUM_CONTEXT_TOKENS,
): CatalogNodeRequirement[] {
  return Object.entries(policies)
    .map(([nodeId, policy]) => ({
      nodeId,
      minimumContextTokens,
      maximumOutputTokens: policy.maximumOutputTokens,
      structuredOutputRequired: policy.minimumCapabilities.includes('structuredJson') ||
        policy.minimumCapabilities.includes('schemaCompliance'),
      reasoningControlsRequired: policy.minimumCapabilities.includes('reasoningControls'),
    }))
    .sort((left, right) => left.nodeId.localeCompare(right.nodeId));
}

export function catalogFreshness(snapshot: OpenRouterCatalogSnapshot | undefined, now: string): CatalogFreshnessStatus {
  if (!snapshot) return 'INVALID';
  const current = Date.parse(now);
  const fetchedAt = Date.parse(snapshot.fetchedAt);
  const expiresAt = Date.parse(snapshot.expiresAt);
  if (!Number.isFinite(current) || !Number.isFinite(fetchedAt) || !Number.isFinite(expiresAt) ||
    fetchedAt > current || expiresAt <= fetchedAt) return 'INVALID';
  return expiresAt <= current ? 'STALE' : 'FRESH';
}

export function resolveDefaultFreeCatalog(input: {
  snapshot?: OpenRouterCatalogSnapshot;
  requirements: CatalogNodeRequirement[];
  now: string;
  maximumShortlistSize?: number;
}): DefaultFreeCatalogResolution {
  const freshness = catalogFreshness(input.snapshot, input.now);
  const base = {
    providerId: OPENROUTER_PROVIDER_ID,
    source: input.snapshot?.source,
    fetchedAt: input.snapshot?.fetchedAt,
    expiresAt: input.snapshot?.expiresAt,
    freshness,
    returnedRecordCount: input.snapshot?.returnedRecordCount ?? 0,
    automaticSelection: false as const,
    routeValidationRequired: true as const,
    policy: { allowFallbacks: false as const, requireParameters: true as const, dataCollection: 'deny' as const },
  };
  if (!input.snapshot || freshness === 'INVALID') {
    return {
      ...base,
      status: 'DISCOVERY_REQUIRED',
      message: 'Se requiere un catálogo vigente antes de resolver modelos de costo cero.',
      verifiedZeroCostRecordCount: 0,
      capabilityCandidateCount: 0,
      shortlist: [],
    };
  }
  const verifiedZeroCostRecordCount = input.snapshot.records.filter(
    (record) => record.pricing.status === 'VERIFIED_ZERO_COST' && record.pricing.zeroCostEligible,
  ).length;
  if (freshness === 'STALE') {
    return {
      ...base,
      status: 'STALE',
      message: 'El catálogo está obsoleto y no puede certificar candidatos nuevos.',
      verifiedZeroCostRecordCount,
      capabilityCandidateCount: 0,
      shortlist: [],
    };
  }
  const candidates = input.snapshot.records
    .map((record) => resolveRecord(record, input.requirements))
    .filter((candidate): candidate is CatalogCandidateResolution => candidate !== undefined)
    .sort(compareCandidates);
  const maximumShortlistSize = input.maximumShortlistSize ?? 5;
  if (!Number.isSafeInteger(maximumShortlistSize) || maximumShortlistSize < 1 || maximumShortlistSize > 25) {
    throw new GraphKernelError('MODEL_CATALOG_SHORTLIST_INVALID', 'Catalog shortlist size is invalid.');
  }
  return {
    ...base,
    status: candidates.length > 0 ? 'SHORTLIST_READY' : 'NO_CAPABILITY_CANDIDATE',
    message: candidates.length > 0
      ? 'Catálogo resuelto; cada candidato aún requiere validación de modelo y ruta antes de fijarse.'
      : 'Ningún modelo del catálogo vigente satisface el filtro técnico de costo cero.',
    verifiedZeroCostRecordCount,
    capabilityCandidateCount: candidates.length,
    shortlist: candidates.slice(0, maximumShortlistSize),
  };
}

export function cloneCatalogSnapshot(snapshot: OpenRouterCatalogSnapshot): OpenRouterCatalogSnapshot {
  return {
    ...snapshot,
    schemaMetadata: { ...snapshot.schemaMetadata },
    records: snapshot.records.map((record) => ({
      ...record,
      inputModalities: [...record.inputModalities],
      outputModalities: [...record.outputModalities],
      supportedParameters: [...record.supportedParameters],
      reasoningEfforts: [...record.reasoningEfforts],
      pricing: { ...record.pricing },
      privacyMetadata: { ...record.privacyMetadata },
    })),
  };
}

export function catalogSnapshotFromJson(value: unknown): OpenRouterCatalogSnapshot {
  if (!isJsonObject(value) || value.providerId !== OPENROUTER_PROVIDER_ID ||
    value.source !== OPENROUTER_CATALOG_SOURCE || typeof value.fetchedAt !== 'string' ||
    typeof value.expiresAt !== 'string' || !safeNonNegativeInteger(value.returnedRecordCount) ||
    !safeNonNegativeInteger(value.malformedRecordCount) || !safeNonNegativeInteger(value.duplicateIdCount) ||
    !safePositiveInteger(value.httpStatus) || !Array.isArray(value.records) ||
    !isJsonObject(value.schemaMetadata)) {
    throw corruptedCatalog();
  }
  const fetchedAtText = value.fetchedAt as string;
  const expiresAtText = value.expiresAt as string;
  const httpStatus = value.httpStatus as number;
  const fetchedAt = Date.parse(fetchedAtText);
  const expiresAt = Date.parse(expiresAtText);
  if (!Number.isFinite(fetchedAt) || !Number.isFinite(expiresAt) || expiresAt <= fetchedAt) throw corruptedCatalog();
  const records = value.records.map((record) => persistedCatalogRecord(record, fetchedAtText));
  const ids = new Set(records.map((record) => record.modelId));
  if (ids.size !== records.length) throw corruptedCatalog();
  return cloneCatalogSnapshot({
    providerId: OPENROUTER_PROVIDER_ID,
    source: OPENROUTER_CATALOG_SOURCE,
    fetchedAt: fetchedAtText,
    expiresAt: expiresAtText,
    httpStatus,
    contentType: typeof value.contentType === 'string' ? value.contentType : undefined,
    schemaMetadata: {
      objectType: firstString(value.schemaMetadata.objectType),
      version: firstString(value.schemaMetadata.version),
    },
    returnedRecordCount: value.returnedRecordCount,
    malformedRecordCount: value.malformedRecordCount,
    duplicateIdCount: value.duplicateIdCount,
    records,
  });
}

function normalizeCatalogRecord(value: unknown, fetchedAt: string): OpenRouterCatalogModelRecord | undefined {
  if (!isJsonObject(value) || !safeModelId(value.id)) return undefined;
  const canonicalModelId = safeModelId(value.canonical_slug) ? value.canonical_slug : value.id;
  const architecture = isJsonObject(value.architecture) ? value.architecture : {};
  const inputModalities = safeStringArray(architecture.input_modalities);
  const outputModalities = safeStringArray(architecture.output_modalities);
  const modality = typeof architecture.modality === 'string' ? architecture.modality.toLowerCase() : '';
  if (inputModalities.length === 0 && modality.includes('->')) inputModalities.push(...modality.split('->')[0]!.split('+'));
  if (outputModalities.length === 0 && modality.includes('->')) outputModalities.push(...modality.split('->')[1]!.split('+'));
  const supportedParameters = uniqueSorted(safeStringArray(value.supported_parameters));
  const reasoning = isJsonObject(value.reasoning) ? value.reasoning : {};
  const reasoningEfforts = uniqueSorted(safeStringArray(reasoning.supported_efforts));
  const topProvider = isJsonObject(value.top_provider) ? value.top_provider : {};
  const dataCollection = firstString(value.data_collection, topProvider.data_collection);
  const zdr = typeof value.zdr === 'boolean'
    ? value.zdr
    : typeof topProvider.zdr === 'boolean' ? topProvider.zdr : undefined;
  return {
    providerId: OPENROUTER_PROVIDER_ID,
    modelId: value.id,
    canonicalModelId,
    contextLengthTokens: safePositiveInteger(value.context_length),
    maximumOutputTokens: safePositiveInteger(topProvider.max_completion_tokens),
    inputModalities: uniqueSorted(inputModalities),
    outputModalities: uniqueSorted(outputModalities),
    textGeneration: inputModalities.includes('text') && outputModalities.includes('text'),
    supportedParameters,
    structuredOutputAdvertised: supportedParameters.includes('structured_outputs') || supportedParameters.includes('response_format'),
    maximumOutputControlAdvertised: supportedParameters.includes('max_tokens') || supportedParameters.includes('max_completion_tokens'),
    reasoningAdvertised: supportedParameters.includes('reasoning') ||
      supportedParameters.includes('include_reasoning') || reasoningEfforts.length > 0,
    reasoningEfforts,
    pricing: catalogPricing(value.pricing),
    privacyMetadata: { exposed: dataCollection !== undefined || zdr !== undefined, dataCollection, zdr },
    source: OPENROUTER_CATALOG_SOURCE,
    fetchedAt,
  };
}

function persistedCatalogRecord(value: unknown, expectedFetchedAt: string): OpenRouterCatalogModelRecord {
  if (!isJsonObject(value) || value.providerId !== OPENROUTER_PROVIDER_ID ||
    value.source !== OPENROUTER_CATALOG_SOURCE || value.fetchedAt !== expectedFetchedAt ||
    !safeModelId(value.modelId) || !safeModelId(value.canonicalModelId) ||
    !Array.isArray(value.inputModalities) || value.inputModalities.some((item) => typeof item !== 'string') ||
    !Array.isArray(value.outputModalities) || value.outputModalities.some((item) => typeof item !== 'string') ||
    !Array.isArray(value.supportedParameters) || value.supportedParameters.some((item) => typeof item !== 'string') ||
    !Array.isArray(value.reasoningEfforts) || value.reasoningEfforts.some((item) => typeof item !== 'string') ||
    typeof value.textGeneration !== 'boolean' || typeof value.structuredOutputAdvertised !== 'boolean' ||
    typeof value.maximumOutputControlAdvertised !== 'boolean' || typeof value.reasoningAdvertised !== 'boolean' ||
    !isJsonObject(value.pricing) || !isJsonObject(value.privacyMetadata)) throw corruptedCatalog();
  const priceStatus = value.pricing.status;
  if (!['VERIFIED_ZERO_COST', 'PAID', 'UNKNOWN'].includes(String(priceStatus)) ||
    typeof value.pricing.zeroCostEligible !== 'boolean' ||
    (priceStatus === 'VERIFIED_ZERO_COST') !== value.pricing.zeroCostEligible) throw corruptedCatalog();
  const optionalPrices = [
    value.pricing.inputUsdPerToken, value.pricing.outputUsdPerToken, value.pricing.requestUsd,
    value.pricing.reasoningUsdPerToken, value.pricing.cachedInputReadUsdPerToken,
    value.pricing.cachedInputWriteUsdPerToken,
  ];
  if (optionalPrices.some((item) => item !== undefined && safeDecimalString(item) === undefined) ||
    typeof value.privacyMetadata.exposed !== 'boolean') throw corruptedCatalog();
  return {
    providerId: OPENROUTER_PROVIDER_ID,
    modelId: value.modelId,
    canonicalModelId: value.canonicalModelId,
    contextLengthTokens: optionalPositiveInteger(value.contextLengthTokens),
    maximumOutputTokens: optionalPositiveInteger(value.maximumOutputTokens),
    inputModalities: uniqueSorted(value.inputModalities as string[]),
    outputModalities: uniqueSorted(value.outputModalities as string[]),
    textGeneration: value.textGeneration,
    supportedParameters: uniqueSorted(value.supportedParameters as string[]),
    structuredOutputAdvertised: value.structuredOutputAdvertised,
    maximumOutputControlAdvertised: value.maximumOutputControlAdvertised,
    reasoningAdvertised: value.reasoningAdvertised,
    reasoningEfforts: uniqueSorted(value.reasoningEfforts as string[]),
    pricing: {
      status: priceStatus as CatalogPriceEvidence['status'],
      zeroCostEligible: value.pricing.zeroCostEligible,
      inputUsdPerToken: optionalDecimal(value.pricing.inputUsdPerToken),
      outputUsdPerToken: optionalDecimal(value.pricing.outputUsdPerToken),
      requestUsd: optionalDecimal(value.pricing.requestUsd),
      reasoningUsdPerToken: optionalDecimal(value.pricing.reasoningUsdPerToken),
      cachedInputReadUsdPerToken: optionalDecimal(value.pricing.cachedInputReadUsdPerToken),
      cachedInputWriteUsdPerToken: optionalDecimal(value.pricing.cachedInputWriteUsdPerToken),
    },
    privacyMetadata: {
      exposed: value.privacyMetadata.exposed,
      dataCollection: firstString(value.privacyMetadata.dataCollection),
      zdr: typeof value.privacyMetadata.zdr === 'boolean' ? value.privacyMetadata.zdr : undefined,
    },
    source: OPENROUTER_CATALOG_SOURCE,
    fetchedAt: expectedFetchedAt,
  };
}

function catalogPricing(value: unknown): CatalogPriceEvidence {
  const pricing = isJsonObject(value) ? value : {};
  const normalized = new Map<string, string>();
  const parsed = new Map<string, bigint>();
  for (const key of REQUIRED_ZERO_PRICE_FIELDS) {
    const text = safeDecimalString(pricing[key]);
    const amount = decimalToScaledInteger(pricing[key], 12);
    if (text !== undefined) normalized.set(key, text);
    if (amount !== undefined) parsed.set(key, amount);
  }
  const anyPositive = [...parsed.values()].some((amount) => amount > BigInt(0));
  const allRequiredZero = REQUIRED_ZERO_PRICE_FIELDS.every((key) => parsed.get(key) === BigInt(0));
  const status = anyPositive ? 'PAID' as const : allRequiredZero ? 'VERIFIED_ZERO_COST' as const : 'UNKNOWN' as const;
  return {
    status,
    zeroCostEligible: status === 'VERIFIED_ZERO_COST',
    inputUsdPerToken: normalized.get('prompt'),
    outputUsdPerToken: normalized.get('completion'),
    requestUsd: normalized.get('request'),
    reasoningUsdPerToken: normalized.get('internal_reasoning'),
    cachedInputReadUsdPerToken: normalized.get('input_cache_read'),
    cachedInputWriteUsdPerToken: normalized.get('input_cache_write'),
  };
}

function resolveRecord(
  record: OpenRouterCatalogModelRecord,
  requirements: CatalogNodeRequirement[],
): CatalogCandidateResolution | undefined {
  if (!record.pricing.zeroCostEligible || record.pricing.status !== 'VERIFIED_ZERO_COST' || !record.textGeneration) return undefined;
  const eligibleNodeIds: string[] = [];
  const incompatibleNodeIds: string[] = [];
  for (const requirement of requirements) {
    const contextCompatible = record.contextLengthTokens !== undefined &&
      record.contextLengthTokens >= requirement.minimumContextTokens;
    const outputCompatible = record.maximumOutputControlAdvertised &&
      (record.maximumOutputTokens === undefined || record.maximumOutputTokens >= requirement.maximumOutputTokens);
    const structuredCompatible = !requirement.structuredOutputRequired || record.structuredOutputAdvertised;
    const reasoningCompatible = !requirement.reasoningControlsRequired || record.reasoningAdvertised;
    if (contextCompatible && outputCompatible && structuredCompatible && reasoningCompatible) {
      eligibleNodeIds.push(requirement.nodeId);
    } else {
      incompatibleNodeIds.push(requirement.nodeId);
    }
  }
  if (requirements.length > 0 && eligibleNodeIds.length === 0) return undefined;
  if (requirements.length === 0 && (!record.structuredOutputAdvertised || !record.maximumOutputControlAdvertised)) return undefined;
  return {
    providerId: OPENROUTER_PROVIDER_ID,
    modelId: record.modelId,
    canonicalModelId: record.canonicalModelId,
    pricing: { ...record.pricing },
    contextLengthTokens: record.contextLengthTokens,
    maximumOutputTokens: record.maximumOutputTokens,
    structuredOutputAdvertised: record.structuredOutputAdvertised,
    maximumOutputControlAdvertised: record.maximumOutputControlAdvertised,
    reasoningAdvertised: record.reasoningAdvertised,
    reasoningEfforts: [...record.reasoningEfforts],
    supportedParameters: [...record.supportedParameters],
    eligibleNodeIds,
    incompatibleNodeIds,
    modelEligibility: 'CAPABILITY_CANDIDATE',
    routeEligibility: 'ROUTE_VALIDATION_REQUIRED',
    discoveryClassification: 'ROUTE_VALIDATION_REQUIRED',
  };
}

function compareCandidates(left: CatalogCandidateResolution, right: CatalogCandidateResolution): number {
  const leftUniversal = left.incompatibleNodeIds.length === 0 ? 1 : 0;
  const rightUniversal = right.incompatibleNodeIds.length === 0 ? 1 : 0;
  return rightUniversal - leftUniversal ||
    right.eligibleNodeIds.length - left.eligibleNodeIds.length ||
    Number(right.reasoningAdvertised) - Number(left.reasoningAdvertised) ||
    left.canonicalModelId.localeCompare(right.canonicalModelId) ||
    left.modelId.localeCompare(right.modelId);
}

function catalogSchemaMetadata(value: JsonObject): OpenRouterCatalogSnapshot['schemaMetadata'] {
  const metadata = isJsonObject(value.meta) ? value.meta : {};
  return {
    objectType: firstString(value.object, metadata.object),
    version: firstString(value.version, value.schema_version, metadata.version, metadata.schema_version),
  };
}

function safeCatalogError(value: unknown, status: number): { code: string; message: string } {
  const error = isJsonObject(value) && isJsonObject(value.error) ? value.error : {};
  return {
    code: safeScalar(error.code) ?? `HTTP_${status}`,
    message: safeText(error.message) ?? `OpenRouter catalog returned HTTP ${status}.`,
  };
}

function safeModelId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,191}$/.test(value);
}

function safeStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 128)
    : [];
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.map((value) => value.toLowerCase()))].sort();
}

function safePositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function safeNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function optionalPositiveInteger(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  const parsed = safePositiveInteger(value);
  if (parsed === undefined) throw corruptedCatalog();
  return parsed;
}

function safeDecimalString(value: unknown): string | undefined {
  const text = typeof value === 'string'
    ? value.trim()
    : typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value.toString() : undefined;
  return text && /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text) ? text : undefined;
}

function optionalDecimal(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const parsed = safeDecimalString(value);
  if (parsed === undefined) throw corruptedCatalog();
  return parsed;
}

function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && value.length > 0);
}

function safeScalar(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  return String(value).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 96) || undefined;
}

function safeText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 256) || undefined;
}

function nonNegativeElapsed(started: number, completed: number): number {
  const elapsed = completed - started;
  return Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed) : 0;
}

function corruptedCatalog(): GraphKernelError {
  return new GraphKernelError('MODEL_CATALOG_CACHE_CORRUPTED', 'Persisted model catalog evidence is invalid.');
}
