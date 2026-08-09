import { GraphKernelError, isJsonObject, type JsonObject } from '../graph-kernel';
import type {
  CredentialScope,
  ModelInvocationRequest,
  ModelConfigurationRepository,
  ModelProviderId,
  ModelProviderRegistry,
  NodeModelPolicy,
  RawModelResult,
  SecretVault,
} from './types';
import { buildOpenAICompatibleRequestBody } from './adapters';
import {
  catalogFreshness,
  type ModelCatalogRepository,
  type OpenRouterCatalogModelRecord,
  type OpenRouterCatalogSnapshot,
} from './catalog';
import { decimalToScaledInteger, OPENROUTER_PROVIDER_ID, OPENROUTER_REQUEST_POLICY } from './openRouter';
import { ReasoningPolicy } from './policies';
import { resolveProviderEndpoint } from './registry';

export const OPENROUTER_REASONING_BILLING_SOURCE = 'openrouter-reasoning-tokens-contract';
export const OPENROUTER_ENDPOINTS_SOURCE = 'openrouter-model-endpoints-api';
export const OPENROUTER_PUBLIC_PRICING_CONTRACT = 'openrouter-public-pricing-v2';

export const P3A_DEFINITIVE_UNAVAILABLE_MODEL_IDS = Object.freeze([
  'microsoft/mai-ds-r1:free',
  'openai/gpt-oss-120b:free',
] as const);

export interface AnamnesisRequestShape {
  id: 'p3-ai-002a-synthetic-lane-a-v1';
  inputModalities: ['text'];
  outputModalities: ['text'];
  maximumInputTokens: number;
  maximumOutputTokens: number;
  structuredOutput: true;
  normalizedReasoningLevel: 'economy';
  reasoningEnabled: true;
  explicitPromptCaching: false;
  responseCaching: false;
  tools: false;
  webSearch: false;
  image: false;
  audio: false;
  routing: {
    allowFallbacks: false;
    requireParameters: true;
    dataCollection: 'deny';
    zdr: true;
  };
}

export const SYNTHETIC_ANAMNESIS_REQUEST_SHAPE: AnamnesisRequestShape = Object.freeze({
  id: 'p3-ai-002a-synthetic-lane-a-v1',
  inputModalities: ['text'] as ['text'],
  outputModalities: ['text'] as ['text'],
  maximumInputTokens: 4_096,
  maximumOutputTokens: 512,
  structuredOutput: true,
  normalizedReasoningLevel: 'economy',
  reasoningEnabled: true,
  explicitPromptCaching: false,
  responseCaching: false,
  tools: false,
  webSearch: false,
  image: false,
  audio: false,
  routing: {
    allowFallbacks: OPENROUTER_REQUEST_POLICY.allow_fallbacks,
    requireParameters: OPENROUTER_REQUEST_POLICY.require_parameters,
    dataCollection: OPENROUTER_REQUEST_POLICY.data_collection,
    zdr: OPENROUTER_REQUEST_POLICY.zdr,
  },
});

export interface RequestShapeCandidateSelection {
  providerId: typeof OPENROUTER_PROVIDER_ID;
  requestShapeId: AnamnesisRequestShape['id'];
  catalogFetchedAt: string;
  catalogExpiresAt: string;
  eligibleRecordCount: number;
  selected: {
    modelId: string;
    canonicalModelId: string;
    promptUsdPerToken: string;
    completionUsdPerToken: string;
    contextLengthTokens: number;
    maximumOutputTokens?: number;
    structuredOutputAdvertised: true;
    maximumOutputControlAdvertised: true;
    reasoningAdvertised: true;
    supportedParameters: string[];
    deterministicReason: 'canonical_model_id_ascending';
  };
  excludedDefinitiveUnavailableModels: string[];
  providerRequests: 0;
}

export type PriceDimensionState =
  | 'ZERO'
  | 'PAID'
  | 'UNKNOWN'
  | 'NO_DECLARED_CHARGE'
  | 'NON_BILLABLE_FOR_THIS_ROUTE'
  | 'INCLUDED_IN_COMPLETION';

export interface PriceDimensionInterpretation {
  dimension: string;
  state: PriceDimensionState;
  usdPerUnit?: string;
  provenance: string;
  detail: string;
}

export type GlobalPricingClassification =
  | 'ALL_STANDARD_DIMENSIONS_EXPLICIT_ZERO'
  | 'ALL_DECLARED_PRICES_ZERO'
  | 'KNOWN_NON_ZERO_DIMENSIONS'
  | 'INCOMPLETE_PRICING_METADATA';

export interface PriceModifierInterpretation {
  modifier: 'discount';
  state: 'ABSENT' | 'APPLIED' | 'INVALID';
  fraction?: string;
  provenance: string;
  detail: string;
}

export type ExecutionCostEligibility =
  | 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST'
  | 'PAID_FOR_ANAMNESIS_REQUEST'
  | 'UNKNOWN_COST_FOR_ANAMNESIS_REQUEST';

export interface EndpointRouteEvaluation {
  providerName?: string;
  providerTag?: string;
  endpointName?: string;
  modelId?: string;
  providerStatusCode?: number;
  routeReady: 'READY' | 'NOT_READY' | 'UNKNOWN';
  contextLengthTokens?: number;
  maximumOutputTokens?: number;
  supportedParameters: string[];
  supportsImplicitCaching?: boolean;
  globalPricingClassification: GlobalPricingClassification;
  executionCostEligibility: ExecutionCostEligibility;
  priceDimensions: PriceDimensionInterpretation[];
  pricingModifiers: PriceModifierInterpretation[];
  applicableOverrides: Array<{
    kind: string;
    status: 'APPLICABLE' | 'NOT_APPLICABLE' | 'UNKNOWN_APPLICABILITY';
    detail: string;
  }>;
  capabilityStatus: 'ELIGIBLE' | 'INELIGIBLE' | 'UNKNOWN';
  capabilityReasons: string[];
  privacyStatus: 'ELIGIBLE' | 'INELIGIBLE' | 'UNKNOWN';
  privacyEvidence: {
    dataCollection?: string;
    zdr?: boolean;
    provenance: string;
  };
  routeValidationStatus: 'ROUTE_VALIDATION_CANDIDATE' | 'NOT_ELIGIBLE';
}

export interface OpenRouterPinnedRoute {
  providerTag: string;
  providerName?: string;
  endpointName?: string;
  selectedAt: string;
  selectionRule: 'provider_tag_ascending';
  requestControls: {
    only: [string];
    allow_fallbacks: false;
    require_parameters: true;
    data_collection: 'deny';
    zdr: true;
    max_price: { prompt: 0; completion: 0; request: 0 };
  };
}

export interface OpenRouterPinnedCapabilityProbeObservation {
  attemptedAt: string;
  status: 'PASSED_ZERO_COST' | 'FAILED' | 'SUCCEEDED_COST_UNKNOWN' | 'SUCCEEDED_PAID';
  requestedModel: string;
  returnedModel?: string;
  pinnedProviderTag: string;
  pinnedEndpointName?: string;
  actualUpstreamProvider?: string;
  httpStatus?: number;
  finishReason?: string;
  nativeFinishReason?: string;
  structuredOutputValid: boolean;
  reasoningTranslation: JsonObject;
  usage: {
    inputTokens?: number;
    outputTokens?: number;
    reasoningTokens?: number;
    cachedTokens?: number;
    totalTokens?: number;
    costUsd?: string;
    upstreamInferenceCostUsd?: string;
    costProvenance: 'openrouter-response.usage.cost' | 'not_reported';
  };
  latencyMs: number;
  retries: 0;
  fallbackUsed: false;
  providerRequestCount: 1;
  routeMatched: boolean;
  privacyRoutingStatus:
    | 'ENFORCED_AND_ACCEPTED'
    | 'DATA_COLLECTION_DENY_ACCEPTED_ZDR_NOT_REQUIRED_SYNTHETIC_ONLY'
    | 'REJECTED_OR_FAILED'
    | 'ACTUAL_ROUTE_UNVERIFIED';
  responseContentType?: string;
  generationId?: string;
  routerAttempt?: number;
  routerMetadata?: JsonObject;
  darkbloomAttempted?: boolean;
  routingConstraintEvidence?: string[];
  failureClassification?:
    | 'ROUTER_FILTERED_BEFORE_PROVIDER'
    | 'PINNED_PROVIDER_ATTEMPTED_AND_RETURNED_404'
    | 'OPENROUTER_MODEL_OR_ROUTE_NOT_FOUND'
    | 'REQUEST_VALIDATION_ERROR'
    | 'OTHER';
  costStatus?: 'AUTHORITATIVE_ZERO' | 'AUTHORITATIVE_PAID' | 'COST_NOT_REPORTED_NO_SUCCESSFUL_INFERENCE_OBSERVED';
  diagnosticCompatibilityOverride?: {
    outputTokenField: 'max_tokens';
    maximumOutputTokens: 128;
    scopedToProbe: true;
  };
  diagnosticPrivacyOverride?: {
    omittedRequestField: 'provider.zdr';
    dataCollection: 'deny';
    syntheticFixtureOnly: true;
  };
  diagnosticConclusion?:
    | 'ENDPOINT_CAPABILITY_METADATA_PARAMETER_NORMALIZATION_MISMATCH'
    | 'MAX_TOKEN_PARAMETER_NAME_NOT_SUFFICIENT_TO_EXPLAIN_FILTERING'
    | 'ZDR_WAS_A_BLOCKING_ROUTING_CONSTRAINT'
    | 'ZDR_WAS_NOT_THE_ONLY_BLOCKING_ROUTING_CONSTRAINT'
    | 'INCONCLUSIVE_ROUTER_EVIDENCE';
  error?: {
    code: string;
    message: string;
    providerCode?: string;
    errorType?: string;
    providerName?: string;
  };
}

export interface RequestShapeEndpointObservation {
  tenantId: string;
  userId: string;
  providerId: typeof OPENROUTER_PROVIDER_ID;
  requestedModelId: string;
  canonicalModelId: string;
  returnedModelId: string;
  requestShape: AnamnesisRequestShape;
  source: typeof OPENROUTER_ENDPOINTS_SOURCE;
  observedAt: string;
  endpointCount: number;
  routeProviders: string[];
  routes: EndpointRouteEvaluation[];
  verifiedZeroCostRouteCount: number;
  routeValidationCandidateCount: number;
  pricingSemanticsVersion?: typeof OPENROUTER_PUBLIC_PRICING_CONTRACT;
  evaluatedAt?: string;
  pinnedRoute?: OpenRouterPinnedRoute;
  capabilityProbe?: OpenRouterPinnedCapabilityProbeObservation;
}

export type SerializedParameterCategory =
  | 'MODEL_PARAMETER'
  | 'STRUCTURED_OUTPUT_PARAMETER'
  | 'REASONING_PARAMETER'
  | 'ROUTER_SELECTION_CONTROL'
  | 'PRIVACY_CONTROL'
  | 'PRICING_GUARD'
  | 'OBSERVABILITY_METADATA_CONTROL'
  | 'STANDARD_REQUEST_FIELD';

export type LocalSupportState = 'SUPPORTED' | 'UNSUPPORTED' | 'UNKNOWN' | 'NOT_APPLICABLE';

export interface LocalPinnedRequestAudit {
  auditedAt: string;
  providerId: typeof OPENROUTER_PROVIDER_ID;
  modelId: string;
  pinnedProviderTag: string;
  method: 'POST';
  logicalPath: '/chat/completions';
  headers: Record<string, string>;
  sanitizedBody: JsonObject;
  parameterInventory: Array<{
    field: string;
    category: SerializedParameterCategory;
    purpose: string;
    serialized: boolean;
    optionalForProbe?: boolean;
  }>;
  supportMatrix: Array<{
    requirement: string;
    category: SerializedParameterCategory;
    darkbloom: LocalSupportState;
    googleAiStudio: LocalSupportState;
    darkbloomEvidence: string;
    googleAiStudioEvidence: string;
    canExplainAttemptZero: boolean;
    plausibility: 'HIGH' | 'MEDIUM' | 'LOW' | 'NOT_PLAUSIBLE';
    rationale: string;
  }>;
  routerControls: Array<{
    field: string;
    category: SerializedParameterCategory;
    correctNesting: boolean;
    serializedType: string;
    structurallySuspicious: boolean;
    filtersRoutesByDesign: boolean;
    persistedCompatibility: LocalSupportState;
    detail: string;
  }>;
  strongestCandidate: {
    requirement: string;
    rationale: string;
  };
  proposedExperiment: {
    independentVariable: 'max_completion_tokens_field_name' | 'optional_reasoning_parameter';
    currentValue: string;
    proposedValue: string;
    changesPrivacy: false;
    changesZeroPriceGuard: false;
    changesFallback: false;
    executeNow: false;
    rationale: string;
  };
  providerRequests: 0;
}

export interface RequestShapeRouteObservationRepository {
  saveRouteObservation(observation: RequestShapeEndpointObservation): Promise<void>;
  getLatestRouteObservation(input: CredentialScope & {
    providerId: typeof OPENROUTER_PROVIDER_ID;
    modelId: string;
    requestShapeId: AnamnesisRequestShape['id'];
  }): Promise<RequestShapeEndpointObservation | undefined>;
}

export interface EndpointMetadataDiagnostic {
  logicalPath: string;
  serializedPath: string;
  timestamp: string;
  latencyMs: number;
  requestCount: 1;
  incrementalCostUsd: '0';
  httpStatus?: number;
  contentType?: string;
  endpointCount?: number;
  error?: { code: string; message: string };
}

export type EndpointMetadataFetchResult =
  | { ok: true; diagnostic: EndpointMetadataDiagnostic; observation: RequestShapeEndpointObservation }
  | { ok: false; diagnostic: EndpointMetadataDiagnostic };

type EndpointMetadataHttpClient = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class OpenRouterEndpointMetadataClient {
  constructor(
    private readonly http: EndpointMetadataHttpClient = fetch,
    private readonly now: () => Date = () => new Date(),
    private readonly clockMs: () => number = () => Date.now(),
  ) {}

  async fetchEndpoints(input: {
    scope: CredentialScope;
    endpoint: string;
    selection: RequestShapeCandidateSelection;
    credential: string;
    requestShape?: AnamnesisRequestShape;
    signal?: AbortSignal;
  }): Promise<EndpointMetadataFetchResult> {
    const observedAt = this.now();
    const logicalPath = openRouterModelEndpointsPath(input.selection.selected.modelId);
    const request = new Request(`${input.endpoint.replace(/\/$/, '')}${logicalPath}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${input.credential}` },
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
        diagnostic: endpointDiagnosticBase(logicalPath, serializedPath, observedAt, elapsed(started, this.clockMs()), {
          error: { code: 'NETWORK_ERROR', message: 'OpenRouter endpoint metadata request failed safely.' },
        }),
      };
    }
    const contentType = response.headers.get('content-type') ?? undefined;
    let value: unknown;
    try {
      value = await response.json() as unknown;
    } catch {
      value = undefined;
    }
    const base = endpointDiagnosticBase(logicalPath, serializedPath, observedAt, elapsed(started, this.clockMs()), {
      httpStatus: response.status,
      contentType,
    });
    if (!response.ok) {
      return {
        ok: false,
        diagnostic: { ...base, error: safeEndpointError(value, response.status) },
      };
    }
    let observation: RequestShapeEndpointObservation;
    try {
      observation = parseOpenRouterEndpointMetadata(value, {
        scope: input.scope,
        selection: input.selection,
        requestShape: input.requestShape ?? SYNTHETIC_ANAMNESIS_REQUEST_SHAPE,
        observedAt: observedAt.toISOString(),
      });
    } catch {
      return {
        ok: false,
        diagnostic: {
          ...base,
          error: { code: 'ENDPOINT_METADATA_SCHEMA_INVALID', message: 'Endpoint metadata did not match the supported OpenRouter shape.' },
        },
      };
    }
    return {
      ok: true,
      diagnostic: { ...base, endpointCount: observation.endpointCount },
      observation,
    };
  }
}

export class RequestShapeZeroCostValidationService {
  constructor(
    private readonly configurations: ModelConfigurationRepository,
    private readonly providers: ModelProviderRegistry,
    private readonly vault: SecretVault,
    private readonly catalogs: ModelCatalogRepository,
    private readonly observations: RequestShapeRouteObservationRepository,
    private readonly client: OpenRouterEndpointMetadataClient,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly clockMs: () => number = () => Date.now(),
  ) {}

  async selectCandidate(scope: CredentialScope): Promise<RequestShapeCandidateSelection> {
    const snapshot = await this.catalogs.getCatalogSnapshot(scope, OPENROUTER_PROVIDER_ID);
    return selectRequestShapeCandidate({
      snapshot,
      requestShape: SYNTHETIC_ANAMNESIS_REQUEST_SHAPE,
      now: this.now(),
    });
  }

  async inspectSelectedCandidate(scope: CredentialScope): Promise<{
    selection: RequestShapeCandidateSelection;
    result: EndpointMetadataFetchResult;
  }> {
    const selection = await this.selectCandidate(scope);
    const configuration = await this.configurations.get(scope);
    if (!configuration || configuration.providerId !== OPENROUTER_PROVIDER_ID) {
      throw new GraphKernelError('OPENROUTER_ENDPOINT_CONFIGURATION_REQUIRED', 'Endpoint inspection requires the configured OpenRouter credential.');
    }
    const preset = this.providers.getPreset(OPENROUTER_PROVIDER_ID);
    const endpoint = resolveProviderEndpoint(preset, configuration.endpoint);
    if (endpoint !== preset.baseUrl) {
      throw new GraphKernelError('OPENROUTER_ENDPOINT_BASE_URL_MISMATCH', 'Endpoint inspection requires the official OpenRouter base URL.');
    }
    const credential = await this.vault.resolve(scope, configuration.credentialId);
    const result = await this.client.fetchEndpoints({
      scope,
      endpoint,
      selection,
      credential,
      requestShape: SYNTHETIC_ANAMNESIS_REQUEST_SHAPE,
    });
    if (result.ok) await this.observations.saveRouteObservation(result.observation);
    return { selection, result };
  }

  async reevaluateAndPinPersistedRoute(scope: CredentialScope, modelId: string): Promise<RequestShapeEndpointObservation> {
    const persisted = await this.observations.getLatestRouteObservation({
      ...scope,
      providerId: OPENROUTER_PROVIDER_ID,
      modelId,
      requestShapeId: SYNTHETIC_ANAMNESIS_REQUEST_SHAPE.id,
    });
    if (!persisted) {
      throw new GraphKernelError('PERSISTED_ROUTE_OBSERVATION_REQUIRED', 'The authorized persisted OpenRouter route observation was not found.');
    }
    const evaluated = reevaluatePersistedOpenRouterObservation(persisted, this.now());
    evaluated.pinnedRoute = pinOpenRouterRouteDeterministically(evaluated, this.now());
    await this.observations.saveRouteObservation(evaluated);
    return cloneRouteObservation(evaluated);
  }

  async auditPinnedRequestLocally(scope: CredentialScope, modelId: string): Promise<LocalPinnedRequestAudit> {
    const persisted = await this.observations.getLatestRouteObservation({
      ...scope,
      providerId: OPENROUTER_PROVIDER_ID,
      modelId,
      requestShapeId: SYNTHETIC_ANAMNESIS_REQUEST_SHAPE.id,
    });
    if (!persisted?.pinnedRoute) {
      throw new GraphKernelError('PINNED_ROUTE_REQUIRED', 'A persisted pinned route is required for the local request audit.');
    }
    const configuration = await this.configurations.get(scope);
    if (!configuration || configuration.providerId !== OPENROUTER_PROVIDER_ID) {
      throw new GraphKernelError('OPENROUTER_ENDPOINT_CONFIGURATION_REQUIRED', 'The existing OpenRouter configuration is required for the local request audit.');
    }
    const preset = this.providers.getPreset(OPENROUTER_PROVIDER_ID);
    const endpoint = resolveProviderEndpoint(preset, configuration.endpoint);
    const reasoningTranslation = new ReasoningPolicy().translate({
      providerId: OPENROUTER_PROVIDER_ID,
      level: 'economy',
      capabilities: preset.declaredCapabilities,
    });
    const invocation = createPinnedProbeInvocation({
      scope,
      modelId,
      endpoint,
      credential: '[REDACTED]',
      reasoningTranslation,
      pinnedRoute: persisted.pinnedRoute,
    });
    const body = buildOpenAICompatibleRequestBody(invocation);
    const darkbloom = persisted.routes.find((route) => route.providerTag === 'darkbloom');
    const googleAiStudio = persisted.routes.find((route) => route.providerTag === 'google-ai-studio');
    if (!darkbloom || !googleAiStudio) {
      throw new GraphKernelError('PINNED_ROUTE_AUDIT_EVIDENCE_INCOMPLETE', 'Both preserved Gemma route observations are required for the local audit.');
    }
    return buildLocalPinnedRequestAudit({
      auditedAt: this.now(),
      modelId,
      pinnedProviderTag: persisted.pinnedRoute.providerTag,
      body,
      darkbloom,
      googleAiStudio,
    });
  }

  async probePinnedPersistedRoute(
    scope: CredentialScope,
    modelId: string,
  ): Promise<OpenRouterPinnedCapabilityProbeObservation> {
    return this.executePinnedPersistedRouteProbe(scope, modelId);
  }

  async probePinnedPersistedRouteWithMaxTokensCompatibility(
    scope: CredentialScope,
    modelId: string,
  ): Promise<OpenRouterPinnedCapabilityProbeObservation> {
    return this.executePinnedPersistedRouteProbe(scope, modelId, { outputTokenField: 'max_tokens' });
  }

  async probePinnedPersistedRouteWithMaxTokensWithoutZdr(
    scope: CredentialScope,
    modelId: string,
  ): Promise<OpenRouterPinnedCapabilityProbeObservation> {
    return this.executePinnedPersistedRouteProbe(scope, modelId, {
      outputTokenField: 'max_tokens',
      omitZdr: true,
    });
  }

  async probePinnedPersistedRouteWithMaxCompletionTokensWithoutZdr(
    scope: CredentialScope,
    modelId: string,
  ): Promise<OpenRouterPinnedCapabilityProbeObservation> {
    return this.executePinnedPersistedRouteProbe(scope, modelId, { omitZdr: true });
  }

  private async executePinnedPersistedRouteProbe(
    scope: CredentialScope,
    modelId: string,
    diagnostic?: { outputTokenField?: 'max_tokens'; omitZdr?: true },
  ): Promise<OpenRouterPinnedCapabilityProbeObservation> {
    const persisted = await this.observations.getLatestRouteObservation({
      ...scope,
      providerId: OPENROUTER_PROVIDER_ID,
      modelId,
      requestShapeId: SYNTHETIC_ANAMNESIS_REQUEST_SHAPE.id,
    });
    if (!persisted?.pinnedRoute || persisted.pricingSemanticsVersion !== OPENROUTER_PUBLIC_PRICING_CONTRACT) {
      throw new GraphKernelError('PINNED_ROUTE_REQUIRED', 'A locally re-evaluated and pinned route is required before the capability probe.');
    }
    const route = persisted.routes.find((candidate) => candidate.providerTag === persisted.pinnedRoute?.providerTag);
    if (!route || route.executionCostEligibility !== 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST' ||
      route.capabilityStatus !== 'ELIGIBLE' || route.routeReady !== 'READY' || route.privacyStatus === 'INELIGIBLE') {
      throw new GraphKernelError('PINNED_ROUTE_NOT_ELIGIBLE', 'The pinned persisted route is not eligible for the authorized probe.');
    }
    const configuration = await this.configurations.get(scope);
    if (!configuration || configuration.providerId !== OPENROUTER_PROVIDER_ID) {
      throw new GraphKernelError('OPENROUTER_ENDPOINT_CONFIGURATION_REQUIRED', 'The existing OpenRouter configuration is required to resolve its credential.');
    }
    const preset = this.providers.getPreset(OPENROUTER_PROVIDER_ID);
    const endpoint = resolveProviderEndpoint(preset, configuration.endpoint);
    if (endpoint !== preset.baseUrl) {
      throw new GraphKernelError('OPENROUTER_ENDPOINT_BASE_URL_MISMATCH', 'The controlled probe requires the official OpenRouter base URL.');
    }
    const credential = await this.vault.resolve(scope, configuration.credentialId);
    const reasoningTranslation = new ReasoningPolicy().translate({
      providerId: OPENROUTER_PROVIDER_ID,
      level: 'economy',
      capabilities: preset.declaredCapabilities,
    });
    const attemptedAt = this.now();
    const started = this.clockMs();
    let observation: OpenRouterPinnedCapabilityProbeObservation;
    try {
      const result = await this.providers.adapterFor(OPENROUTER_PROVIDER_ID).invoke(createPinnedProbeInvocation({
        scope,
        modelId,
        endpoint,
        credential,
        reasoningTranslation,
        pinnedRoute: persisted.pinnedRoute,
        diagnostic,
      }));
      const structuredOutputValid = isExactProbeOutput(result.text);
      const actualUpstreamProvider = actualRouteProvider(result.diagnostics);
      const routeMatched = routeIdentityMatches(actualUpstreamProvider, persisted.pinnedRoute, route);
      const costUsd = result.usage.reportedCostUsd;
      const costState = authoritativeCostState(costUsd);
      const status: OpenRouterPinnedCapabilityProbeObservation['status'] = !structuredOutputValid || !routeMatched
        ? 'FAILED'
        : costState === 'ZERO' ? 'PASSED_ZERO_COST'
          : costState === 'PAID' ? 'SUCCEEDED_PAID' : 'SUCCEEDED_COST_UNKNOWN';
      const nativeFinishReason = safeRoutingString(result.diagnostics?.routingMetadata, 'native_finish_reason');
      const routerAttempt = safeRoutingInteger(result.diagnostics?.routingMetadata, 'attempt');
      observation = {
        attemptedAt,
        status,
        requestedModel: modelId,
        returnedModel: result.providerModel,
        pinnedProviderTag: persisted.pinnedRoute.providerTag,
        pinnedEndpointName: persisted.pinnedRoute.endpointName,
        actualUpstreamProvider,
        httpStatus: result.diagnostics?.httpStatus,
        finishReason: result.finishReason,
        nativeFinishReason,
        structuredOutputValid,
        reasoningTranslation: { ...reasoningTranslation },
        usage: {
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          reasoningTokens: result.usage.reasoningTokens,
          cachedTokens: result.usage.cachedInputTokens,
          totalTokens: result.usage.totalTokens,
          costUsd,
          upstreamInferenceCostUsd: result.usage.upstreamInferenceCostUsd,
          costProvenance: costUsd === undefined ? 'not_reported' : 'openrouter-response.usage.cost',
        },
        latencyMs: elapsed(started, this.clockMs()),
        retries: 0,
        fallbackUsed: false,
        providerRequestCount: 1,
        routeMatched,
        privacyRoutingStatus: routeMatched
          ? diagnostic?.omitZdr
            ? 'DATA_COLLECTION_DENY_ACCEPTED_ZDR_NOT_REQUIRED_SYNTHETIC_ONLY'
            : 'ENFORCED_AND_ACCEPTED'
          : 'ACTUAL_ROUTE_UNVERIFIED',
        routerAttempt,
        routerMetadata: result.diagnostics?.routingMetadata ? { ...result.diagnostics.routingMetadata } : undefined,
        darkbloomAttempted: routeAttemptEvidence(result.diagnostics?.routingMetadata, persisted.pinnedRoute.providerTag),
        costStatus: costState === 'ZERO' ? 'AUTHORITATIVE_ZERO'
          : costState === 'PAID' ? 'AUTHORITATIVE_PAID' : 'COST_NOT_REPORTED_NO_SUCCESSFUL_INFERENCE_OBSERVED',
        ...(diagnostic?.outputTokenField ? {
          diagnosticCompatibilityOverride: {
            outputTokenField: diagnostic.outputTokenField,
            maximumOutputTokens: 128 as const,
            scopedToProbe: true as const,
          },
        } : {}),
        ...(diagnostic?.omitZdr ? {
          diagnosticPrivacyOverride: syntheticZdrOverrideEvidence(),
          diagnosticConclusion: 'ZDR_WAS_A_BLOCKING_ROUTING_CONSTRAINT' as const,
        } : diagnostic?.outputTokenField ? {
          diagnosticConclusion: 'ENDPOINT_CAPABILITY_METADATA_PARAMETER_NORMALIZATION_MISMATCH' as const,
        } : {}),
        ...(!structuredOutputValid ? {
          error: { code: 'CAPABILITY_PROBE_SCHEMA_INVALID', message: 'The provider response did not satisfy the exact synthetic schema.' },
        } : !routeMatched ? {
          error: { code: 'PINNED_ROUTE_PROVENANCE_MISMATCH', message: 'The actual provider route did not match the pinned route.' },
        } : {}),
      };
    } catch (error) {
      const safe = safeProbeError(error);
      const classification = classifyProbeFailure(safe, persisted.pinnedRoute.providerTag);
      const diagnosticConclusion = diagnostic?.omitZdr
        ? (safe.routerAttempt !== undefined && safe.routerAttempt >= 1) || classification.darkbloomAttempted === true
          ? 'ZDR_WAS_A_BLOCKING_ROUTING_CONSTRAINT' as const
          : safe.routerAttempt === 0
            ? 'ZDR_WAS_NOT_THE_ONLY_BLOCKING_ROUTING_CONSTRAINT' as const
            : 'INCONCLUSIVE_ROUTER_EVIDENCE' as const
        : diagnostic?.outputTokenField
          ? safe.routerAttempt === 0
          ? 'MAX_TOKEN_PARAMETER_NAME_NOT_SUFFICIENT_TO_EXPLAIN_FILTERING' as const
          : (safe.routerAttempt !== undefined && safe.routerAttempt >= 1) || classification.darkbloomAttempted === true
            ? 'ENDPOINT_CAPABILITY_METADATA_PARAMETER_NORMALIZATION_MISMATCH' as const
            : 'INCONCLUSIVE_ROUTER_EVIDENCE' as const
          : undefined;
      observation = {
        attemptedAt,
        status: 'FAILED',
        requestedModel: modelId,
        pinnedProviderTag: persisted.pinnedRoute.providerTag,
        pinnedEndpointName: persisted.pinnedRoute.endpointName,
        httpStatus: safe.httpStatus,
        structuredOutputValid: false,
        reasoningTranslation: { ...reasoningTranslation },
        usage: { costProvenance: 'not_reported' },
        latencyMs: elapsed(started, this.clockMs()),
        retries: 0,
        fallbackUsed: false,
        providerRequestCount: 1,
        routeMatched: false,
        privacyRoutingStatus: 'REJECTED_OR_FAILED',
        responseContentType: safe.responseContentType,
        generationId: safe.generationId,
        routerAttempt: safe.routerAttempt,
        routerMetadata: safe.routerMetadata,
        darkbloomAttempted: classification.darkbloomAttempted,
        routingConstraintEvidence: classification.constraints,
        failureClassification: classification.classification,
        costStatus: 'COST_NOT_REPORTED_NO_SUCCESSFUL_INFERENCE_OBSERVED',
        ...(diagnostic?.outputTokenField ? {
          diagnosticCompatibilityOverride: {
            outputTokenField: diagnostic.outputTokenField,
            maximumOutputTokens: 128 as const,
            scopedToProbe: true as const,
          },
        } : {}),
        ...(diagnostic?.omitZdr ? { diagnosticPrivacyOverride: syntheticZdrOverrideEvidence() } : {}),
        ...(diagnosticConclusion ? { diagnosticConclusion } : {}),
        error: {
          code: safe.providerError?.code ?? safe.code,
          message: safe.providerError?.message ?? safe.message,
          providerCode: safe.providerError?.providerCode,
          errorType: safe.providerError?.errorType,
          providerName: safe.providerError?.providerName,
        },
      };
    }
    const updated = cloneRouteObservation(persisted);
    updated.capabilityProbe = observation;
    await this.observations.saveRouteObservation(updated);
    return { ...observation, reasoningTranslation: { ...observation.reasoningTranslation }, usage: { ...observation.usage } };
  }
}

function createPinnedProbeInvocation(input: {
  scope: CredentialScope;
  modelId: string;
  endpoint: string;
  credential: string;
  reasoningTranslation: JsonObject;
  pinnedRoute: OpenRouterPinnedRoute;
  diagnostic?: { outputTokenField?: 'max_tokens'; omitZdr?: true };
}): ModelInvocationRequest<unknown> {
  const policy: NodeModelPolicy = {
    capability: 'answer_interpretation',
    minimumCapabilities: ['structuredJson', 'schemaCompliance'],
    minimumReasoningLevel: 'economy',
    maximumCostMicros: BigInt(0),
    maximumCallCostMicros: BigInt(0),
    maximumOutputTokens: 128,
    timeoutMs: 30_000,
    schemaId: 'p3_ai_002a_pinned_zero_cost_probe_v1',
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['probe'],
      properties: { probe: { type: 'string', enum: ['ok'] } },
    },
    maxRepairAttempts: 0,
    fallbackAllowed: false,
  };
  return {
    providerId: OPENROUTER_PROVIDER_ID,
    modelId: input.modelId,
    endpoint: input.endpoint,
    credential: input.credential,
    prompt: {
      system: 'Return exactly the required synthetic JSON object. Do not call tools.',
      untrustedData: { syntheticProbe: true, expected: 'ok', privateProfileData: false },
      contextSelection: {
        policyId: 'p3-ai-001-capability-probe-v1',
        includedRecordCounts: { syntheticRecords: 1 },
        excludesOtherProfiles: true,
        excludesSecrets: true,
      },
    },
    policy,
    reasoningLevel: 'economy',
    reasoningParameters: { ...input.reasoningTranslation },
    validate: (value) => value,
    runId: 'p3-ai-002a-pinned-zero-cost-probe',
    nodeId: 'p3-ai-002a-capability-probe',
    tenantId: input.scope.tenantId,
    profileId: 'synthetic-no-profile-data',
    openRouterRouting: {
      ...input.pinnedRoute.requestControls,
      only: [...input.pinnedRoute.requestControls.only] as [string],
      max_price: { ...input.pinnedRoute.requestControls.max_price },
    },
    ...(input.diagnostic ? {
      openRouterDiagnosticCompatibility: {
        ...(input.diagnostic.outputTokenField ? { outputTokenField: input.diagnostic.outputTokenField } : {}),
        ...(input.diagnostic.omitZdr ? { omitZdr: true as const } : {}),
      },
    } : {}),
  };
}

function syntheticZdrOverrideEvidence(): NonNullable<OpenRouterPinnedCapabilityProbeObservation['diagnosticPrivacyOverride']> {
  return {
    omittedRequestField: 'provider.zdr',
    dataCollection: 'deny',
    syntheticFixtureOnly: true,
  };
}

function buildLocalPinnedRequestAudit(input: {
  auditedAt: string;
  modelId: string;
  pinnedProviderTag: string;
  body: JsonObject;
  darkbloom: EndpointRouteEvaluation;
  googleAiStudio: EndpointRouteEvaluation;
}): LocalPinnedRequestAudit {
  const inventory = localParameterInventory();
  const matrix = localSupportMatrix(input.darkbloom, input.googleAiStudio);
  const exactOutputFieldAbsent = !input.darkbloom.supportedParameters.includes('max_completion_tokens') &&
    !input.googleAiStudio.supportedParameters.includes('max_completion_tokens');
  const equivalentOutputFieldPresent = input.darkbloom.supportedParameters.includes('max_tokens') &&
    input.googleAiStudio.supportedParameters.includes('max_tokens');
  const preferOutputAliasAudit = exactOutputFieldAbsent && equivalentOutputFieldPresent;
  return {
    auditedAt: input.auditedAt,
    providerId: OPENROUTER_PROVIDER_ID,
    modelId: input.modelId,
    pinnedProviderTag: input.pinnedProviderTag,
    method: 'POST',
    logicalPath: '/chat/completions',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer [REDACTED]',
      'X-OpenRouter-Metadata': 'enabled',
    },
    sanitizedBody: cloneAuditJson(input.body),
    parameterInventory: inventory,
    supportMatrix: matrix,
    routerControls: localRouterControlAudit(input.darkbloom, input.googleAiStudio),
    strongestCandidate: preferOutputAliasAudit ? {
      requirement: 'max_completion_tokens',
      rationale: 'Both routes advertise max_tokens but neither advertises the exact serialized max_completion_tokens name; require_parameters=true can filter on model-facing parameter support.',
    } : {
      requirement: 'reasoning',
      rationale: 'Reasoning is optional for this schema-only probe and endpoint metadata does not attest the accepted effort values, making it the least policy-sensitive remaining model-facing variable.',
    },
    proposedExperiment: preferOutputAliasAudit ? {
      independentVariable: 'max_completion_tokens_field_name',
      currentValue: 'max_completion_tokens',
      proposedValue: 'max_tokens',
      changesPrivacy: false,
      changesZeroPriceGuard: false,
      changesFallback: false,
      executeNow: false,
      rationale: 'Change only the output-limit field name to the exact name advertised by both endpoints while preserving the 128-token limit and every router/privacy/cost control.',
    } : {
      independentVariable: 'optional_reasoning_parameter',
      currentValue: 'reasoning={effort:"low"}',
      proposedValue: 'omitted',
      changesPrivacy: false,
      changesZeroPriceGuard: false,
      changesFallback: false,
      executeNow: false,
      rationale: 'Remove only an optional probe parameter while preserving schema, output limit, privacy, cost, pinning, and fallback policy.',
    },
    providerRequests: 0,
  };
}

function localParameterInventory(): LocalPinnedRequestAudit['parameterInventory'] {
  const entries: LocalPinnedRequestAudit['parameterInventory'] = [];
  const add = (
    field: string,
    category: SerializedParameterCategory,
    purpose: string,
    optionalForProbe?: boolean,
  ) => entries.push({ field, category, purpose, serialized: true, optionalForProbe });
  add('headers.content-type', 'STANDARD_REQUEST_FIELD', 'Declares a JSON HTTP body.');
  add('headers.authorization', 'STANDARD_REQUEST_FIELD', 'Authenticates OpenRouter; value is redacted from the audit.');
  add('headers.X-OpenRouter-Metadata', 'OBSERVABILITY_METADATA_CONTROL', 'Opts into allowlisted router diagnostics.');
  add('model', 'MODEL_PARAMETER', 'Selects the requested OpenRouter model slug.');
  add('messages', 'STANDARD_REQUEST_FIELD', 'Carries the synthetic system and user messages.');
  add('messages[0].role', 'STANDARD_REQUEST_FIELD', 'Marks the synthetic system instruction.');
  add('messages[0].content', 'STANDARD_REQUEST_FIELD', 'Contains only the fixed synthetic system instruction.');
  add('messages[1].role', 'STANDARD_REQUEST_FIELD', 'Marks the synthetic user fixture.');
  add('messages[1].content', 'STANDARD_REQUEST_FIELD', 'Contains only the delimited synthetic fixture.');
  add('response_format', 'STRUCTURED_OUTPUT_PARAMETER', 'Requests native structured output.');
  add('response_format.type', 'STRUCTURED_OUTPUT_PARAMETER', 'Selects json_schema mode.');
  add('response_format.json_schema', 'STRUCTURED_OUTPUT_PARAMETER', 'Carries the named strict schema contract.');
  add('response_format.json_schema.name', 'STRUCTURED_OUTPUT_PARAMETER', 'Names the synthetic schema.');
  add('response_format.json_schema.strict', 'STRUCTURED_OUTPUT_PARAMETER', 'Requires strict schema adherence.');
  add('response_format.json_schema.schema', 'STRUCTURED_OUTPUT_PARAMETER', 'Defines the exact JSON Schema.');
  add('response_format.json_schema.schema.type', 'STRUCTURED_OUTPUT_PARAMETER', 'Requires an object.');
  add('response_format.json_schema.schema.additionalProperties', 'STRUCTURED_OUTPUT_PARAMETER', 'Rejects unspecified properties.');
  add('response_format.json_schema.schema.required', 'STRUCTURED_OUTPUT_PARAMETER', 'Requires probe.');
  add('response_format.json_schema.schema.properties.probe.type', 'STRUCTURED_OUTPUT_PARAMETER', 'Requires a string probe field.');
  add('response_format.json_schema.schema.properties.probe.enum', 'STRUCTURED_OUTPUT_PARAMETER', 'Restricts probe to ok.');
  add('stream', 'STANDARD_REQUEST_FIELD', 'Requests one non-streaming response.');
  add('max_completion_tokens', 'MODEL_PARAMETER', 'Caps candidate plus reasoning output at 128 tokens.');
  add('reasoning', 'REASONING_PARAMETER', 'Carries the normalized Economy reasoning control.', true);
  add('reasoning.effort', 'REASONING_PARAMETER', 'Translates Economy to low.', true);
  add('provider', 'ROUTER_SELECTION_CONTROL', 'Contains OpenRouter routing policy.');
  add('provider.only', 'ROUTER_SELECTION_CONTROL', 'Pins routing to darkbloom.');
  add('provider.allow_fallbacks', 'ROUTER_SELECTION_CONTROL', 'Disables provider fallback.');
  add('provider.require_parameters', 'ROUTER_SELECTION_CONTROL', 'Filters endpoints that cannot satisfy serialized model-facing parameters.');
  add('provider.data_collection', 'PRIVACY_CONTROL', 'Requires denial of data collection.');
  add('provider.zdr', 'PRIVACY_CONTROL', 'Requires a Zero Data Retention endpoint.');
  add('provider.max_price', 'PRICING_GUARD', 'Contains zero-price execution ceilings.');
  add('provider.max_price.prompt', 'PRICING_GUARD', 'Requires zero prompt price.');
  add('provider.max_price.completion', 'PRICING_GUARD', 'Requires zero completion price.');
  add('provider.max_price.request', 'PRICING_GUARD', 'Requires zero fixed request price.');
  return entries;
}

function localSupportMatrix(
  darkbloom: EndpointRouteEvaluation,
  googleAiStudio: EndpointRouteEvaluation,
): LocalPinnedRequestAudit['supportMatrix'] {
  const row = (
    requirement: string,
    category: SerializedParameterCategory,
    exact: string,
    equivalents: string[],
    plausibility: LocalPinnedRequestAudit['supportMatrix'][number]['plausibility'],
    rationale: string,
  ): LocalPinnedRequestAudit['supportMatrix'][number] => {
    const dark = modelParameterSupport(darkbloom, exact, equivalents);
    const google = modelParameterSupport(googleAiStudio, exact, equivalents);
    return {
      requirement,
      category,
      darkbloom: dark.state,
      googleAiStudio: google.state,
      darkbloomEvidence: dark.evidence,
      googleAiStudioEvidence: google.evidence,
      canExplainAttemptZero: dark.state !== 'SUPPORTED' || google.state !== 'SUPPORTED',
      plausibility,
      rationale,
    };
  };
  const rows = [
    row('response_format', 'STRUCTURED_OUTPUT_PARAMETER', 'response_format', ['structured_outputs'], 'NOT_PLAUSIBLE',
      'Both routes explicitly advertise the serialized response_format parameter; JSON Schema keywords are not separate endpoint parameters.'),
    row('max_completion_tokens', 'MODEL_PARAMETER', 'max_completion_tokens', ['max_tokens'], 'HIGH',
      'The adapter serializes max_completion_tokens while the persisted routes may advertise only max_tokens; exact-name normalization before require_parameters is not proven locally.'),
    row('reasoning', 'REASONING_PARAMETER', 'reasoning', ['include_reasoning'], 'LOW',
      'Both routes advertise reasoning, but endpoint metadata does not attest the accepted effort value; reasoning is optional for this schema-only probe.'),
  ];
  for (const absent of ['temperature', 'top_p', 'seed', 'tools', 'stop']) rows.push({
    requirement: absent,
    category: absent === 'tools' ? 'MODEL_PARAMETER' : 'MODEL_PARAMETER',
    darkbloom: 'NOT_APPLICABLE',
    googleAiStudio: 'NOT_APPLICABLE',
    darkbloomEvidence: 'Not serialized by the current probe request.',
    googleAiStudioEvidence: 'Not serialized by the current probe request.',
    canExplainAttemptZero: false,
    plausibility: 'NOT_PLAUSIBLE',
    rationale: 'A field absent from the outgoing request cannot trigger require_parameters filtering.',
  });
  return rows;
}

function modelParameterSupport(
  route: EndpointRouteEvaluation,
  exact: string,
  equivalents: string[],
): { state: LocalSupportState; evidence: string } {
  if (route.supportedParameters.includes(exact)) {
    return { state: 'SUPPORTED', evidence: `Explicit endpoint supported_parameters contains ${exact}.` };
  }
  const equivalent = equivalents.find((candidate) => route.supportedParameters.includes(candidate));
  if (equivalent) {
    return {
      state: 'UNKNOWN',
      evidence: `Exact ${exact} is absent; endpoint advertises equivalent/related ${equivalent}, but normalization order is not proven.`,
    };
  }
  return { state: 'UNSUPPORTED', evidence: `Endpoint supported_parameters does not contain ${exact} or a recognized equivalent.` };
}

function localRouterControlAudit(
  darkbloom: EndpointRouteEvaluation,
  googleAiStudio: EndpointRouteEvaluation,
): LocalPinnedRequestAudit['routerControls'] {
  const both = [darkbloom, googleAiStudio];
  const bothZero = (dimension: string) => both.every((route) =>
    ['ZERO', 'NO_DECLARED_CHARGE'].includes(route.priceDimensions.find((item) => item.dimension === dimension)?.state ?? ''));
  return [
    routerControl('provider.only', 'ROUTER_SELECTION_CONTROL', 'array<string>', true, 'SUPPORTED',
      'Correctly nested; darkbloom is an observed canonical provider tag and this control filters routes by design.'),
    routerControl('provider.allow_fallbacks', 'ROUTER_SELECTION_CONTROL', 'boolean(false)', false, 'NOT_APPLICABLE',
      'Correctly nested and intentionally prevents alternate provider execution; supported_parameters is not authoritative for it.'),
    routerControl('provider.require_parameters', 'ROUTER_SELECTION_CONTROL', 'boolean(true)', true, 'NOT_APPLICABLE',
      'Correctly nested; it filters using model-facing request parameters, not by appearing in endpoint supported_parameters.'),
    routerControl('provider.data_collection', 'PRIVACY_CONTROL', 'string("deny")', true, 'UNKNOWN',
      'Correctly nested and can filter routes; persisted endpoint metadata exposes no decisive data-collection compatibility.'),
    routerControl('provider.zdr', 'PRIVACY_CONTROL', 'boolean(true)', true, 'UNKNOWN',
      'Correctly nested and can filter routes; persisted endpoint metadata exposes no decisive ZDR compatibility.'),
    routerControl('provider.max_price.prompt', 'PRICING_GUARD', 'number(0)', true,
      bothZero('prompt') ? 'SUPPORTED' : 'UNKNOWN',
      'Correctly nested zero-price guard; both persisted prompt prices are explicitly zero.'),
    routerControl('provider.max_price.completion', 'PRICING_GUARD', 'number(0)', true,
      bothZero('completion') ? 'SUPPORTED' : 'UNKNOWN',
      'Correctly nested zero-price guard; both persisted completion prices are explicitly zero.'),
    routerControl('provider.max_price.request', 'PRICING_GUARD', 'number(0)', true, 'UNKNOWN',
      'Correctly nested, but persisted routes omit the optional request price; local evidence cannot prove how the router evaluates a zero ceiling against an absent fixed-price field.'),
    routerControl('headers.X-OpenRouter-Metadata', 'OBSERVABILITY_METADATA_CONTROL', 'string("enabled")', false, 'NOT_APPLICABLE',
      'Correct HTTP-header placement; it requests diagnostics and is outside endpoint supported_parameters.'),
  ];
}

function routerControl(
  field: string,
  category: SerializedParameterCategory,
  serializedType: string,
  filtersRoutesByDesign: boolean,
  persistedCompatibility: LocalSupportState,
  detail: string,
): LocalPinnedRequestAudit['routerControls'][number] {
  return {
    field,
    category,
    correctNesting: true,
    serializedType,
    structurallySuspicious: false,
    filtersRoutesByDesign,
    persistedCompatibility,
    detail,
  };
}

function cloneAuditJson(value: JsonObject): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject;
}

export function selectRequestShapeCandidate(input: {
  snapshot?: OpenRouterCatalogSnapshot;
  requestShape?: AnamnesisRequestShape;
  now: string;
  excludedModelIds?: readonly string[];
}): RequestShapeCandidateSelection {
  const requestShape = input.requestShape ?? SYNTHETIC_ANAMNESIS_REQUEST_SHAPE;
  if (!input.snapshot || catalogFreshness(input.snapshot, input.now) !== 'FRESH') {
    throw new GraphKernelError('FRESH_MODEL_CATALOG_REQUIRED', 'A fresh persisted OpenRouter catalog is required.');
  }
  const excluded = new Set(input.excludedModelIds ?? P3A_DEFINITIVE_UNAVAILABLE_MODEL_IDS);
  const candidates = input.snapshot.records
    .filter((record) => !excluded.has(record.modelId) && !excluded.has(record.canonicalModelId))
    .filter((record) => catalogRecordSupportsShape(record, requestShape))
    .sort((left, right) => left.canonicalModelId.localeCompare(right.canonicalModelId) || left.modelId.localeCompare(right.modelId));
  const selected = candidates[0];
  if (!selected || selected.contextLengthTokens === undefined ||
    selected.pricing.inputUsdPerToken === undefined || selected.pricing.outputUsdPerToken === undefined) {
    throw new GraphKernelError('NO_REQUEST_SHAPE_CANDIDATE', 'No catalog model satisfies the synthetic Anamnesis request shape.');
  }
  return {
    providerId: OPENROUTER_PROVIDER_ID,
    requestShapeId: requestShape.id,
    catalogFetchedAt: input.snapshot.fetchedAt,
    catalogExpiresAt: input.snapshot.expiresAt,
    eligibleRecordCount: candidates.length,
    selected: {
      modelId: selected.modelId,
      canonicalModelId: selected.canonicalModelId,
      promptUsdPerToken: selected.pricing.inputUsdPerToken,
      completionUsdPerToken: selected.pricing.outputUsdPerToken,
      contextLengthTokens: selected.contextLengthTokens,
      maximumOutputTokens: selected.maximumOutputTokens,
      structuredOutputAdvertised: true,
      maximumOutputControlAdvertised: true,
      reasoningAdvertised: true,
      supportedParameters: [...selected.supportedParameters],
      deterministicReason: 'canonical_model_id_ascending',
    },
    excludedDefinitiveUnavailableModels: [...excluded].sort(),
    providerRequests: 0,
  };
}

export function parseOpenRouterEndpointMetadata(value: unknown, input: {
  scope: CredentialScope;
  selection: RequestShapeCandidateSelection;
  requestShape: AnamnesisRequestShape;
  observedAt: string;
}): RequestShapeEndpointObservation {
  const data = isJsonObject(value) && isJsonObject(value.data) ? value.data : undefined;
  if (!data || typeof data.id !== 'string' || !Array.isArray(data.endpoints)) throw invalidEndpointMetadata();
  if (data.id !== input.selection.selected.modelId && data.id !== input.selection.selected.canonicalModelId) {
    throw new GraphKernelError('ENDPOINT_METADATA_MODEL_MISMATCH', 'Endpoint metadata returned a different model.');
  }
  const routes = data.endpoints.map((endpoint) => evaluateEndpointRoute(endpoint, input.requestShape));
  return {
    tenantId: input.scope.tenantId,
    userId: input.scope.userId,
    providerId: OPENROUTER_PROVIDER_ID,
    requestedModelId: input.selection.selected.modelId,
    canonicalModelId: input.selection.selected.canonicalModelId,
    returnedModelId: data.id,
    requestShape: cloneRequestShape(input.requestShape),
    source: OPENROUTER_ENDPOINTS_SOURCE,
    observedAt: input.observedAt,
    endpointCount: routes.length,
    routeProviders: uniqueSorted(routes.map((route) => route.providerName ?? route.providerTag).filter(isString)),
    routes,
    verifiedZeroCostRouteCount: routes.filter(
      (route) => route.executionCostEligibility === 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST',
    ).length,
    routeValidationCandidateCount: routes.filter(
      (route) => route.routeValidationStatus === 'ROUTE_VALIDATION_CANDIDATE',
    ).length,
  };
}

export function cloneRouteObservation(value: RequestShapeEndpointObservation): RequestShapeEndpointObservation {
  return {
    tenantId: value.tenantId,
    userId: value.userId,
    providerId: value.providerId,
    requestedModelId: value.requestedModelId,
    canonicalModelId: value.canonicalModelId,
    returnedModelId: value.returnedModelId,
    requestShape: cloneRequestShape(value.requestShape),
    source: value.source,
    observedAt: value.observedAt,
    endpointCount: value.endpointCount,
    routeProviders: [...value.routeProviders],
    routes: value.routes.map(cloneRouteEvaluation),
    verifiedZeroCostRouteCount: value.verifiedZeroCostRouteCount,
    routeValidationCandidateCount: value.routeValidationCandidateCount,
    pricingSemanticsVersion: value.pricingSemanticsVersion,
    evaluatedAt: value.evaluatedAt,
    pinnedRoute: value.pinnedRoute ? {
      ...value.pinnedRoute,
      requestControls: {
        ...value.pinnedRoute.requestControls,
        only: [...value.pinnedRoute.requestControls.only] as [string],
        max_price: { ...value.pinnedRoute.requestControls.max_price },
      },
    } : undefined,
    capabilityProbe: value.capabilityProbe ? {
      ...value.capabilityProbe,
      reasoningTranslation: { ...value.capabilityProbe.reasoningTranslation },
      usage: { ...value.capabilityProbe.usage },
      diagnosticCompatibilityOverride: value.capabilityProbe.diagnosticCompatibilityOverride
        ? { ...value.capabilityProbe.diagnosticCompatibilityOverride }
        : undefined,
      diagnosticPrivacyOverride: value.capabilityProbe.diagnosticPrivacyOverride
        ? { ...value.capabilityProbe.diagnosticPrivacyOverride }
        : undefined,
      error: value.capabilityProbe.error ? { ...value.capabilityProbe.error } : undefined,
    } : undefined,
  };
}

function cloneRouteEvaluation(route: EndpointRouteEvaluation): EndpointRouteEvaluation {
  return {
    providerName: route.providerName,
    providerTag: route.providerTag,
    endpointName: route.endpointName,
    modelId: route.modelId,
    providerStatusCode: route.providerStatusCode,
    routeReady: route.routeReady,
    contextLengthTokens: route.contextLengthTokens,
    maximumOutputTokens: route.maximumOutputTokens,
    supportedParameters: [...route.supportedParameters],
    supportsImplicitCaching: route.supportsImplicitCaching,
    globalPricingClassification: route.globalPricingClassification,
    executionCostEligibility: route.executionCostEligibility,
    priceDimensions: route.priceDimensions.map((dimension) => ({ ...dimension })),
    pricingModifiers: route.pricingModifiers.map((modifier) => ({ ...modifier })),
    applicableOverrides: route.applicableOverrides.map((override) => ({ ...override })),
    capabilityStatus: route.capabilityStatus,
    capabilityReasons: [...route.capabilityReasons],
    privacyStatus: route.privacyStatus,
    privacyEvidence: { ...route.privacyEvidence },
    routeValidationStatus: route.routeValidationStatus,
  };
}

export function routeObservationFromJson(value: unknown): RequestShapeEndpointObservation {
  if (!isJsonObject(value) || value.providerId !== OPENROUTER_PROVIDER_ID ||
    typeof value.tenantId !== 'string' || typeof value.userId !== 'string' ||
    typeof value.requestedModelId !== 'string' || typeof value.canonicalModelId !== 'string' ||
    typeof value.returnedModelId !== 'string' || value.source !== OPENROUTER_ENDPOINTS_SOURCE ||
    typeof value.observedAt !== 'string' || !Number.isFinite(Date.parse(value.observedAt)) ||
    !isJsonObject(value.requestShape) || !Array.isArray(value.routes) || !Array.isArray(value.routeProviders) ||
    !safeNonNegativeInteger(value.endpointCount) || !safeNonNegativeInteger(value.verifiedZeroCostRouteCount) ||
    !safeNonNegativeInteger(value.routeValidationCandidateCount)) throw corruptedRouteObservation();
  const shape = requestShapeFromJson(value.requestShape);
  const routes = value.routes.map(routeEvaluationFromJson);
  if (routes.length !== value.endpointCount || value.routeProviders.some((item) => typeof item !== 'string')) {
    throw corruptedRouteObservation();
  }
  return cloneRouteObservation({
    tenantId: value.tenantId,
    userId: value.userId,
    providerId: OPENROUTER_PROVIDER_ID,
    requestedModelId: value.requestedModelId,
    canonicalModelId: value.canonicalModelId,
    returnedModelId: value.returnedModelId,
    requestShape: shape,
    source: OPENROUTER_ENDPOINTS_SOURCE,
    observedAt: value.observedAt,
    endpointCount: value.endpointCount,
    routeProviders: value.routeProviders as string[],
    routes,
    verifiedZeroCostRouteCount: value.verifiedZeroCostRouteCount,
    routeValidationCandidateCount: value.routeValidationCandidateCount,
    pricingSemanticsVersion: value.pricingSemanticsVersion === OPENROUTER_PUBLIC_PRICING_CONTRACT
      ? OPENROUTER_PUBLIC_PRICING_CONTRACT : undefined,
    evaluatedAt: validTimestamp(value.evaluatedAt),
    pinnedRoute: pinnedRouteFromJson(value.pinnedRoute),
    capabilityProbe: capabilityProbeFromJson(value.capabilityProbe),
  });
}

export function reevaluatePersistedOpenRouterObservation(
  observation: RequestShapeEndpointObservation,
  evaluatedAt: string,
): RequestShapeEndpointObservation {
  if (observation.providerId !== OPENROUTER_PROVIDER_ID || !Number.isFinite(Date.parse(evaluatedAt))) {
    throw new GraphKernelError('ROUTE_REEVALUATION_INVALID', 'A valid persisted OpenRouter observation is required.');
  }
  const routes = observation.routes.map((route) => {
    const correctedDimensions = route.priceDimensions
      .filter((dimension) => dimension.dimension !== 'discount')
      .map((dimension) => dimension.dimension === 'request' && dimension.state === 'UNKNOWN'
        ? interpretAbsentOptionalRequestPrice(OPENROUTER_PROVIDER_ID)
        : { ...dimension });
    const legacyDiscountWasObserved = route.priceDimensions.some((dimension) => dimension.dimension === 'discount');
    const pricingModifiers: PriceModifierInterpretation[] = route.pricingModifiers.length > 0
      ? route.pricingModifiers.map((modifier) => ({ ...modifier }))
      : [{
          modifier: 'discount',
          state: legacyDiscountWasObserved ? 'APPLIED' : 'ABSENT',
          provenance: `${OPENROUTER_PUBLIC_PRICING_CONTRACT}:persisted-endpoint-observation`,
          detail: legacyDiscountWasObserved
            ? 'The previously observed discount is a modifier; persisted zero base prices remain zero under any valid 0..1 discount.'
            : 'No discount modifier was preserved in the endpoint observation.',
        }];
    const anyPaid = correctedDimensions.some((dimension) => dimension.state === 'PAID');
    const anyUnknown = correctedDimensions.some((dimension) => dimension.state === 'UNKNOWN') ||
      pricingModifiers.some((modifier) => modifier.state === 'INVALID') ||
      route.applicableOverrides.some((override) => override.status === 'UNKNOWN_APPLICABILITY');
    const executionCostEligibility: ExecutionCostEligibility = anyPaid
      ? 'PAID_FOR_ANAMNESIS_REQUEST'
      : anyUnknown ? 'UNKNOWN_COST_FOR_ANAMNESIS_REQUEST' : 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST';
    const globalPricingClassification: GlobalPricingClassification = anyPaid
      ? 'KNOWN_NON_ZERO_DIMENSIONS'
      : anyUnknown ? 'INCOMPLETE_PRICING_METADATA' : 'ALL_DECLARED_PRICES_ZERO';
    const routeValidationStatus = executionCostEligibility === 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST' &&
      route.capabilityStatus === 'ELIGIBLE' && route.routeReady === 'READY' && route.privacyStatus !== 'INELIGIBLE'
      ? 'ROUTE_VALIDATION_CANDIDATE' as const
      : 'NOT_ELIGIBLE' as const;
    return {
      ...cloneRouteEvaluation(route),
      priceDimensions: correctedDimensions,
      pricingModifiers,
      globalPricingClassification,
      executionCostEligibility,
      routeValidationStatus,
    };
  });
  return cloneRouteObservation({
    ...observation,
    routes,
    verifiedZeroCostRouteCount: routes.filter(
      (route) => route.executionCostEligibility === 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST',
    ).length,
    routeValidationCandidateCount: routes.filter(
      (route) => route.routeValidationStatus === 'ROUTE_VALIDATION_CANDIDATE',
    ).length,
    pricingSemanticsVersion: OPENROUTER_PUBLIC_PRICING_CONTRACT,
    evaluatedAt,
    pinnedRoute: undefined,
    capabilityProbe: undefined,
  });
}

export function pinOpenRouterRouteDeterministically(
  observation: RequestShapeEndpointObservation,
  selectedAt: string,
): OpenRouterPinnedRoute {
  const eligible = observation.routes
    .filter((route) => route.executionCostEligibility === 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST')
    .filter((route) => route.capabilityStatus === 'ELIGIBLE' && route.routeReady === 'READY')
    .filter((route) => route.privacyStatus !== 'INELIGIBLE' && isString(route.providerTag))
    .sort((left, right) => String(left.providerTag).localeCompare(String(right.providerTag), 'en', { sensitivity: 'base' }));
  const selected = eligible[0];
  if (!selected?.providerTag) {
    throw new GraphKernelError('NO_ELIGIBLE_PINNED_ROUTE', 'No persisted route satisfies cost, capability, readiness, and fail-closed privacy constraints.');
  }
  return {
    providerTag: selected.providerTag,
    providerName: selected.providerName,
    endpointName: selected.endpointName,
    selectedAt,
    selectionRule: 'provider_tag_ascending',
    requestControls: {
      only: [selected.providerTag],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
      max_price: { prompt: 0, completion: 0, request: 0 },
    },
  };
}

export function openRouterModelEndpointsPath(modelId: string): string {
  const separator = modelId.indexOf('/');
  if (separator < 1 || separator === modelId.length - 1) {
    throw new GraphKernelError('INVALID_MODEL_CONFIGURATION', 'OpenRouter model id must use author/model form.');
  }
  const author = encodeURIComponent(modelId.slice(0, separator));
  const slug = modelId.slice(separator + 1);
  if (!/^[a-zA-Z0-9._~-]+(?::[a-zA-Z0-9._~-]+)?$/.test(slug)) {
    throw new GraphKernelError('INVALID_MODEL_CONFIGURATION', 'OpenRouter endpoint model slug is invalid.');
  }
  return `/models/${author}/${slug}/endpoints`;
}

function catalogRecordSupportsShape(record: OpenRouterCatalogModelRecord, shape: AnamnesisRequestShape): boolean {
  return priceIsZero(record.pricing.inputUsdPerToken) &&
    priceIsZero(record.pricing.outputUsdPerToken) &&
    record.textGeneration &&
    record.contextLengthTokens !== undefined && record.contextLengthTokens >= 16_384 &&
    record.structuredOutputAdvertised &&
    record.maximumOutputControlAdvertised &&
    (!shape.reasoningEnabled || record.reasoningAdvertised) &&
    (record.maximumOutputTokens === undefined || record.maximumOutputTokens >= shape.maximumOutputTokens);
}

function evaluateEndpointRoute(value: unknown, shape: AnamnesisRequestShape): EndpointRouteEvaluation {
  if (!isJsonObject(value)) throw invalidEndpointMetadata();
  const supportedParameters = uniqueSorted(safeStringArray(value.supported_parameters));
  const pricingTiers = endpointPricingTiers(value.pricing);
  const pricingModifiers = priceModifiers(pricingTiers, shape);
  const priceDimensions = requestShapePriceDimensions(value, pricingTiers, shape);
  const applicableOverrides = endpointOverrides(value, pricingTiers, shape);
  const anyPaid = priceDimensions.some((dimension) => dimension.state === 'PAID');
  const anyUnknown = priceDimensions.some((dimension) => dimension.state === 'UNKNOWN') ||
    pricingModifiers.some((modifier) => modifier.state === 'INVALID') ||
    applicableOverrides.some((override) => override.status === 'UNKNOWN_APPLICABILITY');
  const executionCostEligibility: ExecutionCostEligibility = anyPaid
    ? 'PAID_FOR_ANAMNESIS_REQUEST'
    : anyUnknown ? 'UNKNOWN_COST_FOR_ANAMNESIS_REQUEST' : 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST';
  const contextLengthTokens = safePositiveInteger(value.context_length);
  const maximumOutputTokens = safePositiveInteger(value.max_completion_tokens);
  const capabilityReasons: string[] = [];
  if (contextLengthTokens === undefined) capabilityReasons.push('context_unknown');
  else if (contextLengthTokens < 16_384) capabilityReasons.push('context_insufficient');
  if (maximumOutputTokens === undefined) capabilityReasons.push('maximum_output_unknown');
  else if (maximumOutputTokens < shape.maximumOutputTokens) capabilityReasons.push('maximum_output_insufficient');
  if (!supportedParameters.includes('response_format') && !supportedParameters.includes('structured_outputs')) {
    capabilityReasons.push('structured_output_unsupported');
  }
  if (!supportedParameters.includes('max_tokens') && !supportedParameters.includes('max_completion_tokens')) {
    capabilityReasons.push('maximum_output_control_unsupported');
  }
  if (shape.reasoningEnabled && !supportedParameters.includes('reasoning') && !supportedParameters.includes('include_reasoning')) {
    capabilityReasons.push('reasoning_control_unsupported');
  }
  const hasKnownCapabilityFailure = capabilityReasons.some((reason) => !reason.endsWith('_unknown'));
  const capabilityStatus = hasKnownCapabilityFailure
    ? 'INELIGIBLE' as const
    : capabilityReasons.length > 0 ? 'UNKNOWN' as const : 'ELIGIBLE' as const;
  const privacy = endpointPrivacy(value);
  const providerStatusCode = safeInteger(value.status);
  const routeReady = typeof value.is_ready === 'boolean'
    ? value.is_ready ? 'READY' as const : 'NOT_READY' as const
    : providerStatusCode === 0 ? 'READY' as const : providerStatusCode === undefined ? 'UNKNOWN' as const : 'NOT_READY' as const;
  const routeValidationStatus = executionCostEligibility === 'VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST' &&
    capabilityStatus === 'ELIGIBLE' && privacy.status !== 'INELIGIBLE' && routeReady === 'READY'
    ? 'ROUTE_VALIDATION_CANDIDATE' as const
    : 'NOT_ELIGIBLE' as const;
  return {
    providerName: safeTextScalar(value.provider_name),
    providerTag: safeTextScalar(value.tag),
    endpointName: safeTextScalar(value.name),
    modelId: safeTextScalar(value.model_id),
    providerStatusCode,
    routeReady,
    contextLengthTokens,
    maximumOutputTokens,
    supportedParameters,
    supportsImplicitCaching: typeof value.supports_implicit_caching === 'boolean' ? value.supports_implicit_caching : undefined,
    globalPricingClassification: globalPricing(pricingTiers, shape),
    executionCostEligibility,
    priceDimensions,
    pricingModifiers,
    applicableOverrides,
    capabilityStatus,
    capabilityReasons,
    privacyStatus: privacy.status,
    privacyEvidence: privacy.evidence,
    routeValidationStatus,
  };
}

function requestShapePriceDimensions(
  endpoint: JsonObject,
  tiers: JsonObject[],
  shape: AnamnesisRequestShape,
): PriceDimensionInterpretation[] {
  const dimensions = [
    evaluateTieredDimension('prompt', tiers, shape, true),
    evaluateTieredDimension('completion', tiers, shape, true),
    evaluateOptionalRequestPrice(OPENROUTER_PROVIDER_ID, tiers, shape),
  ];
  const separateReasoning = tiers.some((tier) => tier.internal_reasoning !== undefined);
  dimensions.push(separateReasoning
    ? evaluateTieredDimension('internal_reasoning', tiers, shape, true)
    : {
      dimension: 'internal_reasoning',
      state: 'INCLUDED_IN_COMPLETION',
      provenance: OPENROUTER_REASONING_BILLING_SOURCE,
      detail: 'OpenRouter documents reasoning tokens as output tokens when no separate reasoning SKU is exposed.',
    });
  const implicitCaching = typeof endpoint.supports_implicit_caching === 'boolean'
    ? endpoint.supports_implicit_caching
    : undefined;
  for (const dimension of ['input_cache_read', 'input_cache_write'] as const) {
    if (implicitCaching === false && !shape.explicitPromptCaching) {
      dimensions.push({
        dimension,
        state: 'NON_BILLABLE_FOR_THIS_ROUTE',
        provenance: 'endpoint.supports_implicit_caching=false + request_shape.explicitPromptCaching=false',
        detail: 'Caching is unreachable for this request on this endpoint.',
      });
    } else {
      dimensions.push(evaluateTieredDimension(dimension, tiers, shape, true));
    }
  }
  for (const dimension of ['image', 'audio', 'web_search', 'tools']) {
    dimensions.push({
      dimension,
      state: 'NON_BILLABLE_FOR_THIS_ROUTE',
      provenance: `request_shape.${dimension}=false`,
      detail: `${dimension} is not exercised by the synthetic Anamnesis request.`,
    });
  }
  const known = new Set([
    'prompt', 'completion', 'request', 'internal_reasoning', 'input_cache_read', 'input_cache_write',
    'image', 'image_token', 'audio', 'audio_output', 'web_search', 'tools', 'file', 'min_context', 'discount',
  ]);
  for (const key of uniqueSorted(tiers.flatMap((tier) => Object.keys(tier)))) {
    if (!known.has(key)) dimensions.push({
      dimension: key,
      state: 'UNKNOWN',
      provenance: OPENROUTER_ENDPOINTS_SOURCE,
      detail: 'Unrecognized pricing SKU may be reachable; applicability is not inferred.',
    });
  }
  return dimensions;
}

export function interpretAbsentOptionalRequestPrice(providerId: ModelProviderId | string): PriceDimensionInterpretation {
  if (providerId === OPENROUTER_PROVIDER_ID) return {
    dimension: 'request',
    state: 'NO_DECLARED_CHARGE',
    provenance: OPENROUTER_PUBLIC_PRICING_CONTRACT,
    detail: 'The recognized OpenRouter PublicPricing contract makes request optional; absence declares no fixed request charge.',
  };
  return {
    dimension: 'request',
    state: 'UNKNOWN',
    provenance: 'provider-specific-pricing-contract-required',
    detail: 'A missing price is not generalized to zero outside the recognized OpenRouter pricing contract.',
  };
}

function evaluateOptionalRequestPrice(
  providerId: ModelProviderId | string,
  tiers: JsonObject[],
  shape: AnamnesisRequestShape,
): PriceDimensionInterpretation {
  const applicable = tiers.filter((tier, index) => index === 0 || tierApplies(tier, shape));
  if (applicable.length === 0) return {
    dimension: 'request',
    state: 'UNKNOWN',
    provenance: OPENROUTER_ENDPOINTS_SOURCE,
    detail: 'Endpoint pricing metadata is absent.',
  };
  if (applicable.every((tier) => tier.request === undefined)) {
    return interpretAbsentOptionalRequestPrice(providerId);
  }
  if (providerId !== OPENROUTER_PROVIDER_ID && applicable.some((tier) => tier.request === undefined)) {
    return interpretAbsentOptionalRequestPrice(providerId);
  }
  return evaluateTieredDimension('request', tiers, shape, true, true);
}

function evaluateTieredDimension(
  dimension: string,
  tiers: JsonObject[],
  shape: AnamnesisRequestShape,
  relevant: boolean,
  optional = false,
): PriceDimensionInterpretation {
  if (!relevant) return {
    dimension,
    state: 'NON_BILLABLE_FOR_THIS_ROUTE',
    provenance: 'request_shape',
    detail: 'The request shape does not exercise this SKU.',
  };
  const applicable = tiers.filter((tier, index) => index === 0 || tierApplies(tier, shape));
  if (applicable.length === 0 || (!optional && applicable.some((tier) => tier[dimension] === undefined))) return {
    dimension,
    state: 'UNKNOWN',
    provenance: OPENROUTER_ENDPOINTS_SOURCE,
    detail: 'A relevant pricing field is absent from applicable endpoint metadata.',
  };
  const amounts = applicable.map((tier) => {
    const base = tier[dimension] === undefined && optional ? BigInt(0) : decimalToScaledInteger(tier[dimension], 12);
    const discount = tier.discount === undefined ? BigInt(0) : decimalToScaledInteger(tier.discount, 12);
    if (base === undefined || discount === undefined || discount < BigInt(0) || discount > PRICE_SCALE) return undefined;
    return base * (PRICE_SCALE - discount);
  });
  if (amounts.some((amount) => amount === undefined)) return {
    dimension,
    state: 'UNKNOWN',
    provenance: OPENROUTER_ENDPOINTS_SOURCE,
    detail: 'A relevant endpoint price is malformed or unsupported.',
  };
  const paid = amounts.some((amount) => amount !== undefined && amount > BigInt(0));
  const first = safeDecimalString(applicable[0]?.[dimension]);
  return {
    dimension,
    state: paid ? 'PAID' : 'ZERO',
    usdPerUnit: first,
    provenance: OPENROUTER_ENDPOINTS_SOURCE,
    detail: paid
      ? 'At least one applicable effective price is non-zero after its declared discount.'
      : 'Every applicable effective price is zero after its declared discount.',
  };
}

const PRICE_SCALE = BigInt(1_000_000_000_000);

function priceModifiers(tiers: JsonObject[], shape: AnamnesisRequestShape): PriceModifierInterpretation[] {
  const applicable = tiers.filter((tier, index) => index === 0 || tierApplies(tier, shape));
  if (applicable.every((tier) => tier.discount === undefined)) return [{
    modifier: 'discount',
    state: 'ABSENT',
    provenance: OPENROUTER_PUBLIC_PRICING_CONTRACT,
    detail: 'No pricing discount modifier is declared.',
  }];
  const values = applicable
    .filter((tier) => tier.discount !== undefined)
    .map((tier) => ({ text: safeDecimalString(tier.discount), scaled: decimalToScaledInteger(tier.discount, 12) }));
  if (values.some((value) => value.scaled === undefined || value.scaled < BigInt(0) || value.scaled > PRICE_SCALE)) return [{
    modifier: 'discount',
    state: 'INVALID',
    provenance: OPENROUTER_PUBLIC_PRICING_CONTRACT,
    detail: 'A declared OpenRouter discount is malformed or outside the inclusive 0..1 interval.',
  }];
  return values.map((value) => ({
    modifier: 'discount' as const,
    state: 'APPLIED' as const,
    fraction: value.text,
    provenance: OPENROUTER_PUBLIC_PRICING_CONTRACT,
    detail: 'The discount modifies declared endpoint prices and is not an independent billing SKU.',
  }));
}

function endpointPricingTiers(value: unknown): JsonObject[] {
  if (isJsonObject(value)) return [value];
  if (Array.isArray(value) && value.length > 0 && value.every(isJsonObject)) return value;
  return [];
}

function endpointOverrides(endpoint: JsonObject, tiers: JsonObject[], shape: AnamnesisRequestShape) {
  const overrides: EndpointRouteEvaluation['applicableOverrides'] = [];
  tiers.slice(1).forEach((tier, index) => {
    const threshold = safePositiveInteger(tier.min_context);
    overrides.push({
      kind: `pricing_tier_${index + 2}`,
      status: threshold === undefined
        ? 'UNKNOWN_APPLICABILITY'
        : threshold > shape.maximumInputTokens ? 'NOT_APPLICABLE' : 'APPLICABLE',
      detail: threshold === undefined
        ? 'Tier threshold is missing; applicability cannot be excluded.'
        : `Tier begins at ${threshold} input tokens; request bound is ${shape.maximumInputTokens}.`,
    });
  });
  for (const key of ['pricing_overrides', 'conditional_pricing', 'per_request_limits']) {
    if (endpoint[key] !== undefined && endpoint[key] !== null) overrides.push({
      kind: key,
      status: 'UNKNOWN_APPLICABILITY',
      detail: 'Endpoint exposes an additional conditional structure whose applicability is not inferred.',
    });
  }
  return overrides;
}

function globalPricing(tiers: JsonObject[], shape: AnamnesisRequestShape): GlobalPricingClassification {
  if (tiers.length === 0) return 'INCOMPLETE_PRICING_METADATA';
  const applicable = tiers.filter((tier, index) => index === 0 || tierApplies(tier, shape));
  const modifiers = priceModifiers(tiers, shape);
  if (modifiers.some((modifier) => modifier.state === 'INVALID')) return 'INCOMPLETE_PRICING_METADATA';
  if (applicable.some((tier) => decimalToScaledInteger(tier.prompt, 12) === undefined ||
    decimalToScaledInteger(tier.completion, 12) === undefined)) return 'INCOMPLETE_PRICING_METADATA';
  const billableKeys = new Set([
    'prompt', 'completion', 'request', 'internal_reasoning', 'input_cache_read', 'input_cache_write',
    'image', 'image_token', 'audio', 'audio_output', 'web_search', 'tools', 'file',
  ]);
  let sawPaid = false;
  for (const tier of applicable) {
    const discount = tier.discount === undefined ? BigInt(0) : decimalToScaledInteger(tier.discount, 12);
    if (discount === undefined || discount < BigInt(0) || discount > PRICE_SCALE) return 'INCOMPLETE_PRICING_METADATA';
    for (const [key, raw] of Object.entries(tier)) {
      if (!billableKeys.has(key)) continue;
      const base = decimalToScaledInteger(raw, 12);
      if (base === undefined) return 'INCOMPLETE_PRICING_METADATA';
      if (base * (PRICE_SCALE - discount) > BigInt(0)) sawPaid = true;
    }
  }
  return sawPaid ? 'KNOWN_NON_ZERO_DIMENSIONS' : 'ALL_DECLARED_PRICES_ZERO';
}

function endpointPrivacy(value: JsonObject): {
  status: EndpointRouteEvaluation['privacyStatus'];
  evidence: EndpointRouteEvaluation['privacyEvidence'];
} {
  const dataCollectionValue = value.data_collection;
  const dataCollection = typeof dataCollectionValue === 'string'
    ? dataCollectionValue.toLowerCase()
    : typeof dataCollectionValue === 'boolean' ? String(dataCollectionValue) : undefined;
  const zdr = typeof value.zdr === 'boolean' ? value.zdr : undefined;
  const evidence = { dataCollection, zdr, provenance: OPENROUTER_ENDPOINTS_SOURCE };
  if (dataCollection === 'deny' || dataCollection === 'false' || dataCollection === 'none') return { status: 'ELIGIBLE', evidence };
  if (dataCollection === 'allow' || dataCollection === 'true' || dataCollection === 'collect') return { status: 'INELIGIBLE', evidence };
  return { status: 'UNKNOWN', evidence };
}

function tierApplies(tier: JsonObject, shape: AnamnesisRequestShape): boolean {
  const threshold = safePositiveInteger(tier.min_context);
  return threshold === undefined || threshold <= shape.maximumInputTokens;
}

function priceIsZero(value: unknown): boolean {
  return decimalToScaledInteger(value, 12) === BigInt(0);
}

function cloneRequestShape(value: AnamnesisRequestShape): AnamnesisRequestShape {
  return {
    ...value,
    inputModalities: ['text'],
    outputModalities: ['text'],
    routing: { ...value.routing },
  };
}

function requestShapeFromJson(value: JsonObject): AnamnesisRequestShape {
  if (value.id !== SYNTHETIC_ANAMNESIS_REQUEST_SHAPE.id || !isJsonObject(value.routing)) throw corruptedRouteObservation();
  return cloneRequestShape(SYNTHETIC_ANAMNESIS_REQUEST_SHAPE);
}

function routeEvaluationFromJson(value: unknown): EndpointRouteEvaluation {
  if (!isJsonObject(value) || !Array.isArray(value.supportedParameters) ||
    !Array.isArray(value.priceDimensions) || !Array.isArray(value.applicableOverrides) ||
    !Array.isArray(value.capabilityReasons) || !isJsonObject(value.privacyEvidence) ||
    !['READY', 'NOT_READY', 'UNKNOWN'].includes(String(value.routeReady)) ||
    !['ALL_STANDARD_DIMENSIONS_EXPLICIT_ZERO', 'ALL_DECLARED_PRICES_ZERO', 'KNOWN_NON_ZERO_DIMENSIONS', 'INCOMPLETE_PRICING_METADATA'].includes(String(value.globalPricingClassification)) ||
    !['VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST', 'PAID_FOR_ANAMNESIS_REQUEST', 'UNKNOWN_COST_FOR_ANAMNESIS_REQUEST'].includes(String(value.executionCostEligibility)) ||
    !['ELIGIBLE', 'INELIGIBLE', 'UNKNOWN'].includes(String(value.capabilityStatus)) ||
    !['ELIGIBLE', 'INELIGIBLE', 'UNKNOWN'].includes(String(value.privacyStatus)) ||
    !['ROUTE_VALIDATION_CANDIDATE', 'NOT_ELIGIBLE'].includes(String(value.routeValidationStatus))) {
    throw corruptedRouteObservation();
  }
  const legacyPricingModifiers: PriceModifierInterpretation[] = [];
  return {
    ...(value as unknown as EndpointRouteEvaluation),
    pricingModifiers: Array.isArray(value.pricingModifiers)
      ? value.pricingModifiers as unknown as PriceModifierInterpretation[]
      : legacyPricingModifiers,
  };
}

function pinnedRouteFromJson(value: unknown): OpenRouterPinnedRoute | undefined {
  if (value === undefined) return undefined;
  if (!isJsonObject(value) || typeof value.providerTag !== 'string' || typeof value.selectedAt !== 'string' ||
    value.selectionRule !== 'provider_tag_ascending' || !isJsonObject(value.requestControls) ||
    !Array.isArray(value.requestControls.only) || value.requestControls.only.length !== 1 ||
    value.requestControls.only[0] !== value.providerTag || value.requestControls.allow_fallbacks !== false ||
    value.requestControls.require_parameters !== true || value.requestControls.data_collection !== 'deny' ||
    value.requestControls.zdr !== true || !isJsonObject(value.requestControls.max_price) ||
    value.requestControls.max_price.prompt !== 0 || value.requestControls.max_price.completion !== 0 ||
    value.requestControls.max_price.request !== 0) throw corruptedRouteObservation();
  return value as unknown as OpenRouterPinnedRoute;
}

function capabilityProbeFromJson(value: unknown): OpenRouterPinnedCapabilityProbeObservation | undefined {
  if (value === undefined) return undefined;
  if (!isJsonObject(value) || typeof value.attemptedAt !== 'string' || typeof value.requestedModel !== 'string' ||
    typeof value.pinnedProviderTag !== 'string' || !isJsonObject(value.reasoningTranslation) ||
    !isJsonObject(value.usage) || value.providerRequestCount !== 1 || value.retries !== 0 ||
    value.fallbackUsed !== false || typeof value.structuredOutputValid !== 'boolean' ||
    typeof value.routeMatched !== 'boolean' || typeof value.latencyMs !== 'number') throw corruptedRouteObservation();
  return value as unknown as OpenRouterPinnedCapabilityProbeObservation;
}

function validTimestamp(value: unknown): string | undefined {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined;
}

function endpointDiagnosticBase(
  logicalPath: string,
  serializedPath: string,
  observedAt: Date,
  latencyMs: number,
  extra: Partial<EndpointMetadataDiagnostic>,
): EndpointMetadataDiagnostic {
  return {
    logicalPath,
    serializedPath,
    timestamp: observedAt.toISOString(),
    latencyMs,
    requestCount: 1,
    incrementalCostUsd: '0',
    ...extra,
  };
}

function safeEndpointError(value: unknown, status: number): { code: string; message: string } {
  const error = isJsonObject(value) && isJsonObject(value.error) ? value.error : {};
  return {
    code: safeTextScalar(error.code) ?? `HTTP_${status}`,
    message: safeTextScalar(error.message, 256) ?? `OpenRouter endpoint metadata returned HTTP ${status}.`,
  };
}

function invalidEndpointMetadata(): GraphKernelError {
  return new GraphKernelError('ENDPOINT_METADATA_SCHEMA_INVALID', 'OpenRouter endpoint metadata is invalid.');
}

function corruptedRouteObservation(): GraphKernelError {
  return new GraphKernelError('ROUTE_OBSERVATION_CORRUPTED', 'Persisted route observation is invalid.');
}

function safeStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(isString).slice(0, 128) : [];
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.map((value) => value.toLowerCase()))].sort();
}

function safePositiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function safeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

function safeNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function safeDecimalString(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : undefined;
  return text && /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text) ? text : undefined;
}

function safeTextScalar(value: unknown, maximum = 128): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maximum) || undefined;
}

function isString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function elapsed(started: number, completed: number): number {
  const value = completed - started;
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

function isExactProbeOutput(text: string): boolean {
  try {
    const value = JSON.parse(text) as unknown;
    return isJsonObject(value) && value.probe === 'ok' && Object.keys(value).length === 1;
  } catch {
    return false;
  }
}

function actualRouteProvider(diagnostics: RawModelResult['diagnostics']): string | undefined {
  return diagnostics?.upstreamProvider ??
    safeRoutingString(diagnostics?.routingMetadata, 'provider_slug') ??
    safeRoutingString(diagnostics?.routingMetadata, 'provider_name');
}

function safeRoutingString(metadata: JsonObject | undefined, key: string): string | undefined {
  const value = metadata?.[key];
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 192) : undefined;
}

function safeRoutingInteger(metadata: JsonObject | undefined, key: string): number | undefined {
  const value = metadata?.[key];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function routeIdentityMatches(
  actual: string | undefined,
  pin: OpenRouterPinnedRoute,
  route: EndpointRouteEvaluation,
): boolean {
  if (!actual) return false;
  const normalizedActual = normalizeRouteIdentity(actual);
  return [pin.providerTag, pin.providerName, pin.endpointName, route.providerTag, route.providerName, route.endpointName]
    .filter(isString)
    .map(normalizeRouteIdentity)
    .some((expected) => expected === normalizedActual || normalizedActual.includes(expected));
}

function normalizeRouteIdentity(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function authoritativeCostState(value: string | undefined): 'ZERO' | 'PAID' | 'UNKNOWN' {
  if (value === undefined) return 'UNKNOWN';
  const parsed = decimalToScaledInteger(value, 18);
  if (parsed === undefined) return 'UNKNOWN';
  return parsed === BigInt(0) ? 'ZERO' : 'PAID';
}

interface SafeProbeError {
  code: string;
  message: string;
  httpStatus?: number;
  responseContentType?: string;
  generationId?: string;
  routerAttempt?: number;
  routerMetadata?: JsonObject;
  providerError?: {
    code?: string;
    message?: string;
    errorType?: string;
    providerCode?: string;
    providerName?: string;
  };
}

function safeProbeError(error: unknown): SafeProbeError {
  if (!(error instanceof GraphKernelError)) {
    return { code: 'MODEL_PROVIDER_REQUEST_FAILED', message: 'The controlled provider request failed safely.' };
  }
  const httpStatus = typeof error.details.httpStatus === 'number' && Number.isSafeInteger(error.details.httpStatus)
    ? error.details.httpStatus : undefined;
  const providerErrorValue = isJsonObject(error.details.providerError) ? error.details.providerError : undefined;
  const providerError = providerErrorValue ? {
    code: safeTextScalar(providerErrorValue.code, 96),
    message: safeTextScalar(providerErrorValue.message, 512),
    errorType: safeTextScalar(providerErrorValue.error_type, 96),
    providerCode: safeTextScalar(providerErrorValue.provider_code, 96),
    providerName: safeTextScalar(providerErrorValue.provider_name, 128),
  } : undefined;
  const routerMetadata = isJsonObject(error.details.openRouterMetadata)
    ? error.details.openRouterMetadata : undefined;
  return {
    code: error.code,
    message: error.message.slice(0, 512),
    httpStatus,
    responseContentType: safeTextScalar(error.details.providerContentType, 128),
    generationId: safeTextScalar(error.details.generationId, 192),
    routerAttempt: safeRoutingInteger(routerMetadata, 'attempt'),
    routerMetadata,
    providerError,
  };
}

function classifyProbeFailure(
  error: SafeProbeError,
  pinnedProviderTag: string,
): {
  classification: NonNullable<OpenRouterPinnedCapabilityProbeObservation['failureClassification']>;
  darkbloomAttempted?: boolean;
  constraints: string[];
} {
  const constraints = routingConstraintEvidence(error);
  const attempted = routeAttemptEvidence(error.routerMetadata, pinnedProviderTag);
  if (error.routerAttempt === 0) {
    return { classification: 'ROUTER_FILTERED_BEFORE_PROVIDER', darkbloomAttempted: false, constraints };
  }
  const notFound = error.httpStatus === 404 || error.providerError?.errorType === 'not_found' ||
    error.providerError?.providerCode === '404';
  if (notFound && attempted === true) {
    return { classification: 'PINNED_PROVIDER_ATTEMPTED_AND_RETURNED_404', darkbloomAttempted: true, constraints };
  }
  if (error.httpStatus === 400 || error.httpStatus === 422 ||
    ['invalid_request', 'invalid_prompt', 'unprocessable'].includes(error.providerError?.errorType ?? '')) {
    return { classification: 'REQUEST_VALIDATION_ERROR', darkbloomAttempted: attempted, constraints };
  }
  if (notFound && error.providerError?.errorType === 'not_found') {
    return { classification: 'OPENROUTER_MODEL_OR_ROUTE_NOT_FOUND', darkbloomAttempted: attempted, constraints };
  }
  return { classification: 'OTHER', darkbloomAttempted: attempted, constraints };
}

function routeAttemptEvidence(metadata: JsonObject | undefined, providerTag: string): boolean | undefined {
  if (!metadata) return undefined;
  const expected = normalizeRouteIdentity(providerTag);
  if (Array.isArray(metadata.attempts)) {
    const providers = metadata.attempts.filter(isJsonObject)
      .map((attempt) => safeTextScalar(attempt.provider))
      .filter(isString)
      .map(normalizeRouteIdentity);
    if (providers.some((provider) => provider === expected || provider.includes(expected))) return true;
    if (providers.length > 0) return false;
  }
  if (safeRoutingInteger(metadata, 'attempt') === 0) return false;
  return undefined;
}

function routingConstraintEvidence(error: SafeProbeError): string[] {
  const serialized = JSON.stringify({
    message: error.providerError?.message,
    metadata: error.routerMetadata,
  }).toLowerCase();
  const evidence: string[] = [];
  const terms: Array<[string, RegExp]> = [
    ['ZDR', /\bzdr\b|zero[-_ ]data[-_ ]retention/],
    ['data_collection', /data[_ -]collection/],
    ['require_parameters', /require[_ -]parameters/],
    ['max_price', /max[_ -]price|price (?:limit|filter)/],
    ['provider.only', /provider\.only|provider[_ -]only|allowed provider/],
  ];
  for (const [name, pattern] of terms) if (pattern.test(serialized)) evidence.push(name);
  return evidence;
}
