import { GraphKernelError } from '../graph-kernel';
import { resolveProviderEndpoint } from './registry';
import type {
  CredentialScope,
  CredentialStorageMode,
  ExplicitFallbackPolicy,
  ModelCapabilityProbe,
  ModelCapabilityRegistry,
  ModelConfiguration,
  ModelConfigurationRepository,
  ModelPricing,
  ModelProviderId,
  ModelProviderRegistry,
  ReasoningLevel,
  SafeModelConfiguration,
  SecretVault,
} from './types';

export class ModelConfigurationService {
  constructor(
    private readonly configurations: ModelConfigurationRepository,
    private readonly vault: SecretVault,
    private readonly providers: ModelProviderRegistry,
    private readonly capabilities: ModelCapabilityRegistry,
    private readonly probe: ModelCapabilityProbe,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async saveCredential(input: {
    scope: CredentialScope;
    providerId: ModelProviderId;
    credentialId: string;
    apiKey: string;
    storageMode: CredentialStorageMode;
  }) {
    this.providers.getPreset(input.providerId);
    validateIdentifier(input.credentialId, 'credentialId');
    return this.vault.store({
      scope: input.scope,
      providerId: input.providerId,
      credentialId: input.credentialId,
      secret: input.apiKey,
      storageMode: input.storageMode,
      now: this.now(),
    });
  }

  async saveConfiguration(input: {
    scope: CredentialScope;
    providerId: ModelProviderId;
    credentialId: string;
    endpoint?: string;
    modelId: string;
    reasoningLevel: ReasoningLevel;
    perRunSpendingLimitMicros: bigint;
    warningThresholdBps?: number;
    enabled?: boolean;
    fallback?: ExplicitFallbackPolicy;
    pricing?: ModelPricing;
    unknownPricingAcknowledged?: boolean;
  }): Promise<SafeModelConfiguration> {
    const preset = this.providers.getPreset(input.providerId);
    const endpoint = resolveProviderEndpoint(preset, input.endpoint);
    validateIdentifier(input.modelId, 'modelId');
    validateReasoning(input.reasoningLevel);
    validateMicros(input.perRunSpendingLimitMicros);
    const credentials = await this.vault.list(input.scope);
    const credential = credentials.find((value) => value.id === input.credentialId);
    if (!credential || credential.providerId !== input.providerId || credential.verificationStatus === 'deleted') {
      throw new GraphKernelError('CREDENTIAL_PROVIDER_MISMATCH', 'Selected credential is unavailable for this provider');
    }
    const existing = await this.configurations.get(input.scope);
    const fallback = input.fallback ?? disabledFallback();
    const pricing = input.pricing ?? existing?.pricing ?? { state: 'unknown' as const, currency: 'USD' as const };
    validateFallback(input.providerId, fallback);
    validatePricing(pricing);
    try {
      this.capabilities.getModel(input.providerId, input.modelId);
    } catch (error) {
      if (!(error instanceof GraphKernelError) || error.code !== 'UNSUPPORTED_MODEL') throw error;
      this.capabilities.registerModel({
        providerId: input.providerId,
        modelId: input.modelId,
        capabilities: preset.declaredCapabilities,
        pricing,
        registeredAt: this.now(),
      });
    }
    const now = this.now();
    const retainsLiveSmoke = existing !== undefined &&
      existing.providerId === input.providerId &&
      existing.modelId === input.modelId &&
      existing.reasoningLevel === input.reasoningLevel &&
      existing.credentialId === input.credentialId &&
      resolveProviderEndpoint(preset, existing.endpoint) === endpoint &&
      existing.perRunSpendingLimitMicros === input.perRunSpendingLimitMicros &&
      JSON.stringify(pricingForFingerprint(existing.pricing)) === JSON.stringify(pricingForFingerprint(pricing));
    const configuration: ModelConfiguration = {
      ...input.scope,
      providerId: input.providerId,
      credentialId: input.credentialId,
      endpoint: preset.baseUrl === endpoint && input.providerId !== 'custom-openai-compatible' ? undefined : endpoint,
      modelId: input.modelId,
      reasoningLevel: input.reasoningLevel,
      perRunSpendingLimitMicros: input.perRunSpendingLimitMicros,
      warningThresholdBps: input.warningThresholdBps ?? 8_000,
      pricing,
      unknownPricingAcknowledgedAt: pricing.state === 'configured'
        ? undefined
        : input.unknownPricingAcknowledged ? now : retainsLiveSmoke ? existing?.unknownPricingAcknowledgedAt : undefined,
      enabled: input.enabled ?? true,
      fallback,
      latestProbe: existing?.providerId === input.providerId && existing.modelId === input.modelId &&
        resolveProviderEndpoint(preset, existing.endpoint) === endpoint ? existing.latestProbe : undefined,
      lastSuccessfulTestAt: existing?.lastSuccessfulTestAt,
      lastSuccessfulLiveSmokeAt: retainsLiveSmoke ? existing?.lastSuccessfulLiveSmokeAt : undefined,
      liveSmokeFingerprint: retainsLiveSmoke ? existing?.liveSmokeFingerprint : undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    return safeConfiguration(await this.configurations.save(configuration));
  }

  async testConnection(scope: CredentialScope) {
    const configuration = await this.requireConfiguration(scope);
    const preset = this.providers.getPreset(configuration.providerId);
    const endpoint = resolveProviderEndpoint(preset, configuration.endpoint);
    const credential = await this.vault.resolve(scope, configuration.credentialId);
    const result = await this.probe.probe({
      providerId: configuration.providerId,
      modelId: configuration.modelId,
      endpoint,
      credential,
    });
    this.capabilities.recordProbe(result);
    const now = this.now();
    await this.vault.updateVerification(scope, configuration.credentialId, result.passed ? 'verified' : 'failed', now);
    const updated = await this.configurations.save({
      ...configuration,
      latestProbe: result,
      lastSuccessfulTestAt: result.passed ? now : configuration.lastSuccessfulTestAt,
      lastSuccessfulLiveSmokeAt: undefined,
      liveSmokeFingerprint: undefined,
      updatedAt: now,
    });
    return { configuration: safeConfiguration(updated), probe: result };
  }

  async get(scope: CredentialScope): Promise<SafeModelConfiguration | undefined> {
    const value = await this.configurations.get(scope);
    return value ? safeConfiguration(value) : undefined;
  }

  async getInternal(scope: CredentialScope): Promise<ModelConfiguration | undefined> {
    return this.configurations.get(scope);
  }

  async status(scope: CredentialScope) {
    return {
      configuration: await this.get(scope),
      credentials: await this.vault.list(scope),
      providers: this.providers.listPresets().map((preset) => ({
        id: preset.id,
        label: preset.label,
        protocol: preset.protocol,
        compatibility: preset.compatibility,
        baseUrl: preset.baseUrl,
        defaultModels: preset.defaultModels,
        notes: preset.notes,
      })),
    };
  }

  async disable(scope: CredentialScope): Promise<SafeModelConfiguration> {
    const configuration = await this.requireConfiguration(scope);
    return safeConfiguration(await this.configurations.save({ ...configuration, enabled: false, updatedAt: this.now() }));
  }

  async markLiveSmokePassed(scope: CredentialScope, fingerprint: string): Promise<SafeModelConfiguration> {
    const configuration = await this.requireConfiguration(scope);
    if (!configuration.latestProbe?.passed) {
      throw new GraphKernelError('MODEL_CAPABILITY_PROBE_REQUIRED', 'A current capability probe is required before live smoke completion');
    }
    const expected = modelConfigurationFingerprint(configuration);
    if (fingerprint !== expected) {
      throw new GraphKernelError('MODEL_LIVE_SMOKE_CONFIGURATION_CHANGED', 'Model configuration changed during the live smoke');
    }
    const now = this.now();
    return safeConfiguration(await this.configurations.save({
      ...configuration,
      lastSuccessfulLiveSmokeAt: now,
      liveSmokeFingerprint: fingerprint,
      updatedAt: now,
    }));
  }

  async deleteCredential(scope: CredentialScope, credentialId: string): Promise<void> {
    const configuration = await this.configurations.get(scope);
    await this.vault.delete(scope, credentialId, this.now());
    if (configuration?.credentialId === credentialId) await this.configurations.delete(scope);
  }

  private async requireConfiguration(scope: CredentialScope): Promise<ModelConfiguration> {
    const value = await this.configurations.get(scope);
    if (!value) throw new GraphKernelError('MODEL_CONFIGURATION_REQUIRED', 'Select and save a provider/model first');
    return value;
  }

}

export function modelConfigurationFingerprint(value: ModelConfiguration): string {
  const endpoint = (value.latestProbe?.endpoint ?? value.endpoint ?? '').replace(/\/$/, '').toLowerCase();
  return [
    value.providerId,
    value.modelId,
    endpoint,
    value.reasoningLevel,
    value.credentialId,
    value.enabled ? 'enabled' : 'disabled',
    value.perRunSpendingLimitMicros.toString(),
    value.warningThresholdBps.toString(),
    JSON.stringify(pricingForFingerprint(value.pricing)),
    value.unknownPricingAcknowledgedAt ?? 'pricing-not-acknowledged',
    JSON.stringify({
      enabled: value.fallback.enabled,
      routes: value.fallback.routes,
      maximumAdditionalCostMicros: value.fallback.maximumAdditionalCostMicros.toString(),
      dataRoutingConsent: value.fallback.dataRoutingConsent,
      eligibleErrorClasses: value.fallback.eligibleErrorClasses,
      crossProviderTransmissionAllowed: value.fallback.crossProviderTransmissionAllowed,
    }),
    value.latestProbe?.checkedAt ?? 'no-probe',
  ].join('|');
}

function pricingForFingerprint(value: ModelPricing) {
  return {
    state: value.state,
    input: value.inputMicrosPerMillionTokens?.toString(),
    output: value.outputMicrosPerMillionTokens?.toString(),
    effectiveAt: value.effectiveAt,
    source: value.source,
  };
}

export function safeConfiguration(value: ModelConfiguration): SafeModelConfiguration {
  return {
    ...value,
    perRunSpendingLimitMicros: value.perRunSpendingLimitMicros.toString(),
    fallback: {
      ...value.fallback,
      routes: value.fallback.routes.map((route) => ({ ...route })),
      eligibleErrorClasses: [...value.fallback.eligibleErrorClasses],
      maximumAdditionalCostMicros: value.fallback.maximumAdditionalCostMicros.toString(),
    },
    pricing: {
      ...value.pricing,
      inputMicrosPerMillionTokens: value.pricing.inputMicrosPerMillionTokens?.toString(),
      outputMicrosPerMillionTokens: value.pricing.outputMicrosPerMillionTokens?.toString(),
    },
  };
}

export function disabledFallback(): ExplicitFallbackPolicy {
  return {
    enabled: false,
    routes: [],
    maximumAdditionalCostMicros: BigInt(0),
    dataRoutingConsent: false,
    eligibleErrorClasses: [],
    crossProviderTransmissionAllowed: false,
  };
}

function validateFallback(primary: ModelProviderId, value: ExplicitFallbackPolicy): void {
  validateMicros(value.maximumAdditionalCostMicros);
  if (!value.enabled && (value.routes.length > 0 || value.dataRoutingConsent || value.crossProviderTransmissionAllowed)) {
    throw new GraphKernelError('INVALID_MODEL_FALLBACK', 'Disabled fallback cannot contain active routing consent or routes');
  }
  if (value.enabled && (!value.dataRoutingConsent || value.routes.length === 0)) {
    throw new GraphKernelError('MODEL_FALLBACK_CONSENT_REQUIRED', 'Enabled fallback requires routes and data-routing consent');
  }
  if (value.routes.some((route) => route.providerId !== primary) && !value.crossProviderTransmissionAllowed) {
    throw new GraphKernelError('CROSS_PROVIDER_FALLBACK_CONSENT_REQUIRED', 'Cross-provider fallback requires explicit consent');
  }
}

function validateIdentifier(value: string, name: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,191}$/.test(value)) {
    throw new GraphKernelError('INVALID_MODEL_CONFIGURATION', `${name} is invalid`);
  }
}

function validateReasoning(value: string): asserts value is ReasoningLevel {
  if (!['economy', 'balanced', 'deep', 'maximum'].includes(value)) {
    throw new GraphKernelError('INVALID_MODEL_CONFIGURATION', 'Reasoning level is invalid');
  }
}

function validateMicros(value: bigint): void {
  if (value < BigInt(0) || value > BigInt('99999999999999999999')) {
    throw new GraphKernelError('INVALID_MODEL_BUDGET', 'Budget must be a non-negative integer-micros value');
  }
}

function validatePricing(value: ModelPricing): void {
  if (value.currency !== 'USD' || !['configured', 'unknown', 'stale'].includes(value.state)) {
    throw new GraphKernelError('INVALID_MODEL_PRICING', 'Pricing state or currency is invalid');
  }
  if (value.state === 'configured') {
    if (value.inputMicrosPerMillionTokens === undefined || value.outputMicrosPerMillionTokens === undefined) {
      throw new GraphKernelError('INVALID_MODEL_PRICING', 'Configured pricing requires input and output rates');
    }
    validateMicros(value.inputMicrosPerMillionTokens);
    validateMicros(value.outputMicrosPerMillionTokens);
  }
}
