import type { JsonObject, JsonValue } from '../graph-kernel';

export const PROVIDER_IDS = [
  'openai',
  'anthropic',
  'google-gemini',
  'openrouter',
  'moonshot-kimi',
  'deepseek',
  'alibaba-qwen',
  'zhipu-glm',
  'minimax',
  'bytedance-doubao',
  'custom-openai-compatible',
] as const;

export type ModelProviderId = typeof PROVIDER_IDS[number];
export type ProviderProtocol = 'openai-responses' | 'anthropic-messages' | 'google-generate-content' | 'openai-compatible';
export type ProviderCompatibilityState = 'native' | 'requires_probe';
export type ReasoningLevel = 'economy' | 'balanced' | 'deep' | 'maximum';
export type CredentialStorageMode = 'session' | 'encrypted';
export type CredentialVerificationStatus = 'untested' | 'verified' | 'failed' | 'deleted';
export type PricingState = 'configured' | 'unknown' | 'stale';
export type PricingVerificationStatus = 'VERIFIED_ZERO_COST' | 'PAID' | 'UNKNOWN' | 'STALE';
export type ModelErrorClass =
  | 'authentication'
  | 'rate_limit'
  | 'timeout'
  | 'provider'
  | 'malformed_output'
  | 'schema_violation'
  | 'unsupported_parameter'
  | 'budget'
  | 'configuration'
  | 'capability'
  | 'security';

export type StructuredOutputFailureClass =
  | 'syntactically_invalid_json'
  | 'schema_violation'
  | 'wrong_response_part'
  | 'output_truncated'
  | 'unsupported_schema'
  | 'obsolete_request_parameter'
  | 'missing_structured_output'
  | 'other';

export type ProviderDiagnosticSource = 'provider_response' | 'historical_inference';

export type AnamnesisModelCapability =
  | 'adaptive_question'
  | 'answer_interpretation'
  | 'hypothesis_update'
  | 'gap_detection'
  | 'contradiction_detection'
  | 'identity_synthesis'
  | 'identity_revision';

export interface ModelCapabilities {
  structuredJson: boolean;
  schemaCompliance: boolean;
  reasoningControls: boolean;
  contextCompatibility: boolean;
  contextWindowTokens?: number;
  maxOutputTokens?: number;
  toolSupport: boolean;
  streaming: boolean;
  multimodality: Array<'text' | 'image' | 'audio' | 'video' | 'document'>;
  temperature: boolean;
  seed: boolean;
  tokenUsageReporting: boolean;
  costReporting: boolean;
  rateLimitHeaders: boolean;
  unsupportedParameters: string[];
}

export interface ModelPricing {
  state: PricingState;
  currency: 'USD';
  inputMicrosPerMillionTokens?: bigint;
  outputMicrosPerMillionTokens?: bigint;
  requestMicrosPerRequest?: bigint;
  reasoningMicrosPerMillionTokens?: bigint;
  cachedInputReadMicrosPerMillionTokens?: bigint;
  cachedInputWriteMicrosPerMillionTokens?: bigint;
  effectiveAt?: string;
  source?: string;
  verification?: {
    providerId: ModelProviderId;
    modelId: string;
    source: string;
    verifiedAt: string;
    expiresAt: string;
    status: PricingVerificationStatus;
    zeroCostEligible: boolean;
    existence: 'VERIFIED' | 'UNAVAILABLE' | 'UNKNOWN';
    reachability: 'REACHABLE' | 'UNREACHABLE' | 'UNKNOWN';
    supportedParameters: string[];
    contextWindowTokens?: number;
    zdrEligibility: 'VERIFIED' | 'INELIGIBLE' | 'UNKNOWN';
  };
}

export interface ProviderPreset {
  id: ModelProviderId;
  label: string;
  credentialOwner: string;
  protocol: ProviderProtocol;
  compatibility: ProviderCompatibilityState;
  baseUrl?: string;
  authentication: 'bearer' | 'x-api-key' | 'x-goog-api-key';
  apiPath: string;
  documentationUrl: string;
  defaultModels: string[];
  declaredCapabilities: ModelCapabilities;
  parameterNames: {
    reasoning?: string;
    temperature?: string;
    seed?: string;
    maxOutputTokens: string;
  };
  notes: string[];
}

export interface ModelRegistration {
  providerId: ModelProviderId;
  modelId: string;
  capabilities: ModelCapabilities;
  pricing: ModelPricing;
  registeredAt: string;
}

export interface CapabilityProbeResult {
  providerId: ModelProviderId;
  modelId: string;
  endpoint: string;
  passed: boolean;
  checkedAt: string;
  expiresAt: string;
  capabilities: ModelCapabilities;
  checks: Array<{
    name: keyof ModelCapabilities | 'authentication' | 'endpoint' | 'schema_round_trip';
    passed: boolean;
    detail: string;
  }>;
  latencyMs: number;
  errorClass?: ModelErrorClass;
}

export interface CredentialScope {
  tenantId: string;
  userId: string;
}

export interface CredentialRecord extends CredentialScope {
  id: string;
  providerId: ModelProviderId;
  storageMode: CredentialStorageMode;
  maskedSuffix: string;
  verificationStatus: CredentialVerificationStatus;
  ciphertext?: string;
  encryption?: {
    algorithm: 'aes-256-gcm';
    keyId: string;
    iv: string;
    authTag: string;
    version: 1;
  };
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type SafeCredentialRecord = Omit<CredentialRecord, 'ciphertext' | 'encryption'> & {
  available: boolean;
  encryption?: { algorithm: 'aes-256-gcm'; keyId: string; version: 1 };
};

export interface ExplicitFallbackPolicy {
  enabled: boolean;
  routes: Array<{
    providerId: ModelProviderId;
    modelId: string;
    credentialId: string;
    endpoint?: string;
  }>;
  maximumAdditionalCostMicros: bigint;
  dataRoutingConsent: boolean;
  eligibleErrorClasses: ModelErrorClass[];
  crossProviderTransmissionAllowed: boolean;
}

export interface ModelConfiguration extends CredentialScope {
  providerId: ModelProviderId;
  credentialId: string;
  endpoint?: string;
  modelId: string;
  reasoningLevel: ReasoningLevel;
  perRunSpendingLimitMicros: bigint;
  warningThresholdBps: number;
  pricing: ModelPricing;
  unknownPricingAcknowledgedAt?: string;
  paidExecutionApproval?: {
    providerId: ModelProviderId;
    modelId: string;
    reasoningLevel: ReasoningLevel;
    pricingFingerprint: string;
    perRunSpendingLimitMicros: bigint;
    acknowledgedAt: string;
  };
  enabled: boolean;
  fallback: ExplicitFallbackPolicy;
  latestProbe?: CapabilityProbeResult;
  lastSuccessfulTestAt?: string;
  lastSuccessfulLiveSmokeAt?: string;
  liveSmokeFingerprint?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafeModelConfiguration extends Omit<ModelConfiguration, 'perRunSpendingLimitMicros' | 'fallback' | 'pricing' | 'paidExecutionApproval'> {
  perRunSpendingLimitMicros: string;
  fallback: Omit<ExplicitFallbackPolicy, 'maximumAdditionalCostMicros'> & {
    maximumAdditionalCostMicros: string;
  };
  pricing: Omit<ModelPricing,
    'inputMicrosPerMillionTokens' | 'outputMicrosPerMillionTokens' | 'requestMicrosPerRequest' |
    'reasoningMicrosPerMillionTokens' | 'cachedInputReadMicrosPerMillionTokens' |
    'cachedInputWriteMicrosPerMillionTokens'> & {
    inputMicrosPerMillionTokens?: string;
    outputMicrosPerMillionTokens?: string;
    requestMicrosPerRequest?: string;
    reasoningMicrosPerMillionTokens?: string;
    cachedInputReadMicrosPerMillionTokens?: string;
    cachedInputWriteMicrosPerMillionTokens?: string;
  };
  paidExecutionApproval?: Omit<NonNullable<ModelConfiguration['paidExecutionApproval']>, 'perRunSpendingLimitMicros'> & {
    perRunSpendingLimitMicros: string;
  };
}

export interface NodeModelPolicy {
  capability: AnamnesisModelCapability;
  minimumCapabilities: Array<keyof ModelCapabilities>;
  minimumReasoningLevel: ReasoningLevel;
  maximumCallCostMicros?: bigint;
  maximumCostMicros: bigint;
  maximumOutputTokens: number;
  timeoutMs: number;
  schemaId: string;
  schema: JsonObject;
  maxRepairAttempts: number;
  fallbackAllowed: boolean;
}

export interface ModelContextSelection {
  policyId: 'p3-ai-002-minimum-relevant-context-v1' | 'p3-ai-002-synthetic-smoke-v1' | 'p3-ai-001-capability-probe-v1';
  includedRecordCounts: Record<string, number>;
  excludesOtherProfiles: true;
  excludesSecrets: true;
}

export interface ModelPrompt {
  system: string;
  untrustedData: JsonValue;
  contextSelection?: ModelContextSelection;
}

export interface ModelInvocationRequest<T> {
  providerId: ModelProviderId;
  modelId: string;
  endpoint: string;
  credential: string;
  prompt: ModelPrompt;
  policy: NodeModelPolicy;
  reasoningLevel: ReasoningLevel;
  reasoningParameters: JsonObject;
  validate(value: unknown): T;
  runId: string;
  nodeId: string;
  tenantId: string;
  profileId: string;
  openRouterRouting?: OpenRouterProviderRouting;
  openRouterDiagnosticCompatibility?: {
    outputTokenField?: 'max_tokens';
    omitZdr?: true;
  };
  signal?: AbortSignal;
}

export interface OpenRouterProviderRouting {
  only: [string];
  allow_fallbacks: false;
  require_parameters: true;
  data_collection: 'deny';
  zdr: true;
  max_price: {
    prompt: 0;
    completion: 0;
    request?: 0;
  };
}

export interface RawModelUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
  reportedCostMicros?: bigint;
  reportedCostUsd?: string;
  upstreamInferenceCostUsd?: string;
}

export interface RawModelResult {
  text: string;
  usage: RawModelUsage;
  providerRequestId?: string;
  providerModel?: string;
  finishReason?: string;
  diagnostics?: {
    source: Extract<ProviderDiagnosticSource, 'provider_response'>;
    httpStatus: number;
    candidateCount?: number;
    outputPartTypes: string[];
    providerContentType?: string;
    outputMimeType?: string;
    responseCharacterLength: number;
    truncated: boolean;
    upstreamProvider?: string;
    routingMetadata?: JsonObject;
    structuredOutputFailureClass?: StructuredOutputFailureClass;
  };
}

export interface ModelExecutionMetadata {
  providerId: ModelProviderId;
  modelId: string;
  protocol: ProviderProtocol | 'deterministic';
  capability: AnamnesisModelCapability;
  graphRunId: string;
  nodeId: string;
  attempts: number;
  providerCalls: number;
  repairAttempts: number;
  latencyMs: number;
  providerLatencyMs: number;
  validationLatencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  providerInputTokens?: number;
  providerOutputTokens?: number;
  providerTotalTokens?: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
  estimatedCostMicros?: bigint;
  reportedCostMicros?: bigint;
  reconciledCostMicros?: bigint;
  pricingState: PricingState;
  pricingSource?: string;
  pricingEffectiveAt?: string;
  budgetWarning: boolean;
  outputSchemaValid: boolean;
  schemaValidFirstResponse: boolean;
  schemaFailures: number;
  structuredOutputFailureClasses: StructuredOutputFailureClass[];
  unsupportedAssertionRejections: number;
  evidenceReferenceValidationFailures: number;
  requestedReasoningLevel: ReasoningLevel;
  effectiveReasoningLevel: ReasoningLevel;
  reasoningPolicy: JsonObject;
  contextSelection: ModelContextSelection;
  providerRequestId?: string;
  maximumOutputTokens: number;
  diagnosticSource?: ProviderDiagnosticSource;
  providerHttpStatus?: number;
  providerModel?: string;
  upstreamProvider?: string;
  routingMetadata?: JsonObject;
  candidateCount?: number;
  outputPartTypes: string[];
  providerContentType?: string;
  outputMimeType?: string;
  finishReason?: string;
  responseCharacterLength?: number;
  truncated: boolean;
  fallbackUsed: boolean;
}

export type ModelExecutionAuditStatus = 'succeeded' | 'failed' | 'budget_stopped';

export interface ModelExecutionAuditRecord extends CredentialScope {
  id: string;
  runtimeInstanceId: string;
  profileId: string;
  graphRunId: string;
  nodeId: string;
  providerId: ModelProviderId;
  modelId: string;
  protocol: ProviderProtocol;
  capability: AnamnesisModelCapability;
  requestedReasoningLevel: ReasoningLevel;
  effectiveReasoningLevel: ReasoningLevel;
  reasoningPolicy: JsonObject;
  contextSelection: ModelContextSelection;
  status: ModelExecutionAuditStatus;
  errorClass?: ModelErrorClass;
  attempts: number;
  providerCalls?: number;
  repairAttempts: number;
  schemaFailures: number;
  structuredOutputFailureClasses?: StructuredOutputFailureClass[];
  unsupportedAssertionRejections: number;
  evidenceReferenceValidationFailures: number;
  schemaValidFirstResponse: boolean;
  outputSchemaValid: boolean;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  providerInputTokens?: number;
  providerOutputTokens?: number;
  providerTotalTokens?: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
  estimatedCostMicros?: bigint;
  reportedCostMicros?: bigint;
  reconciledCostMicros?: bigint;
  pricingState: PricingState;
  pricingSource?: string;
  pricingEffectiveAt?: string;
  budgetWarning: boolean;
  requestStartedAt: string;
  providerCompletedAt?: string;
  validationCompletedAt?: string;
  completedAt: string;
  latencyMs: number;
  providerLatencyMs: number;
  validationLatencyMs: number;
  providerRequestId?: string;
  maximumOutputTokens?: number;
  diagnosticSource?: ProviderDiagnosticSource;
  providerHttpStatus?: number;
  providerModel?: string;
  upstreamProvider?: string;
  routingMetadata?: JsonObject;
  candidateCount?: number;
  outputPartTypes?: string[];
  providerContentType?: string;
  outputMimeType?: string;
  finishReason?: string;
  responseCharacterLength?: number;
  truncated?: boolean;
  fallbackUsed: boolean;
}

export interface ModelExecutionAuditRepository {
  recordExecution(record: ModelExecutionAuditRecord): Promise<void>;
  listExecutions(input: {
    scope: CredentialScope;
    graphRunId?: string;
    profileId?: string;
    nodeId?: string;
    limit?: number;
  }): Promise<ModelExecutionAuditRecord[]>;
}

export interface ModelExecutionResult<T> {
  output: T;
  metadata: ModelExecutionMetadata;
}

export interface ModelProviderAdapter {
  readonly protocol: ProviderProtocol;
  invoke<T>(request: ModelInvocationRequest<T>): Promise<RawModelResult>;
}

export interface ModelGateway {
  execute<T>(input: {
    configuration: ModelConfiguration;
    policy: NodeModelPolicy;
    prompt: ModelPrompt;
    validate(value: unknown): T;
    runId: string;
    nodeId: string;
    profileId: string;
    signal?: AbortSignal;
  }): Promise<ModelExecutionResult<T>>;
}

export interface ModelProviderRegistry {
  registerPreset(preset: ProviderPreset): void;
  getPreset(providerId: ModelProviderId): ProviderPreset;
  listPresets(): ProviderPreset[];
  adapterFor(providerId: ModelProviderId): ModelProviderAdapter;
}

export interface ModelCapabilityRegistry {
  registerModel(registration: ModelRegistration): void;
  getModel(providerId: ModelProviderId, modelId: string): ModelRegistration;
  recordProbe(scope: CredentialScope, result: CapabilityProbeResult): void;
  rehydratePersistedProbe(input: {
    scope: CredentialScope;
    configuration: ModelConfiguration;
    endpoint: string;
    now: string;
  }): CapabilityProbeResult;
  requireEligible(input: CredentialScope & {
    providerId: ModelProviderId;
    modelId: string;
    endpoint: string;
    requirements: Array<keyof ModelCapabilities>;
    now: string;
  }): CapabilityProbeResult;
}

export interface ModelCapabilityProbe {
  probe(input: {
    providerId: ModelProviderId;
    modelId: string;
    endpoint: string;
    credential: string;
    signal?: AbortSignal;
  }): Promise<CapabilityProbeResult>;
}

export interface ModelConfigurationRepository {
  get(scope: CredentialScope): Promise<ModelConfiguration | undefined>;
  save(configuration: ModelConfiguration): Promise<ModelConfiguration>;
  delete(scope: CredentialScope): Promise<void>;
}

export interface CredentialRepository {
  save(record: CredentialRecord): Promise<CredentialRecord>;
  get(scope: CredentialScope, credentialId: string): Promise<CredentialRecord | undefined>;
  list(scope: CredentialScope): Promise<CredentialRecord[]>;
  delete(scope: CredentialScope, credentialId: string, deletedAt: string): Promise<void>;
  updateVerification(
    scope: CredentialScope,
    credentialId: string,
    verificationStatus: CredentialVerificationStatus,
    updatedAt: string,
  ): Promise<void>;
}

export interface ModelUsageRepository {
  reserve(input: {
    scope: CredentialScope;
    runId: string;
    nodeId: string;
    amountMicros: bigint;
    runLimitMicros: bigint;
    nodeLimitMicros: bigint;
    warningThresholdBps: number;
    now: string;
  }): Promise<{ spentMicros: bigint; warning: boolean; stopped: boolean }>;
  spent(scope: CredentialScope, runId: string): Promise<bigint>;
}

export interface SecretVault {
  store(input: {
    scope: CredentialScope;
    providerId: ModelProviderId;
    credentialId: string;
    secret: string;
    storageMode: CredentialStorageMode;
    now: string;
  }): Promise<SafeCredentialRecord>;
  resolve(scope: CredentialScope, credentialId: string): Promise<string>;
  delete(scope: CredentialScope, credentialId: string, now: string): Promise<void>;
  list(scope: CredentialScope): Promise<SafeCredentialRecord[]>;
  updateVerification(
    scope: CredentialScope,
    credentialId: string,
    status: Extract<CredentialVerificationStatus, 'verified' | 'failed'>,
    now: string,
  ): Promise<void>;
}

export interface ModelEvaluationFixture {
  id: string;
  capability: AnamnesisModelCapability;
  locale: 'es';
  synthetic: boolean;
  authorized: boolean;
  explicitAction?: boolean;
  dataRoutingWarningAccepted?: boolean;
  prompt: ModelPrompt;
  schema: JsonObject;
  expectedEvidenceIds: string[];
}

export interface CapabilityEvaluationResult {
  fixtureId: string;
  capability: AnamnesisModelCapability;
  providerId: ModelProviderId;
  modelId: string;
  formula: Record<string, string>;
  metrics: {
    questionRelevance?: number;
    evidenceFidelity: number;
    contradictionDetection?: number;
    unsupportedAssertionRate: number;
    schemaCompliance: number;
    spanishWritingQuality: number;
    consistency: number;
    latencyMs: number;
    retries: number;
    totalTokens: number;
    estimatedCostMicros?: string;
    reportedCostMicros?: string;
  };
}

export interface ModelEvaluationHarness {
  evaluate(input: {
    fixture: ModelEvaluationFixture;
    configuration: ModelConfiguration;
    policy: NodeModelPolicy;
    runs: number;
  }): Promise<CapabilityEvaluationResult>;
}
