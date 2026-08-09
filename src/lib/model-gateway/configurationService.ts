import { GraphKernelError } from '../graph-kernel';
import { paidExecutionApprovalMatches, pricingApprovalFingerprint } from './defaultPolicy';
import {
  effectivePricingVerificationStatus,
  OpenRouterModelMetadataVerifier,
} from './openRouter';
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
    private readonly openRouterMetadata?: OpenRouterModelMetadataVerifier,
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
    paidExecutionAcknowledged?: boolean;
  }): Promise<SafeModelConfiguration> {
    const preset = this.providers.getPreset(input.providerId);
    const endpoint = resolveProviderEndpoint(preset, input.endpoint);
    validateIdentifier(input.modelId, 'modelId');
    validateReasoning(input.reasoningLevel);
    validateMicros(input.perRunSpendingLimitMicros);
    const credentials = await this.vault.list(input.scope);
    const credential = credentials.find((value) => value.id === input.credentialId);
    if (!credential || credential.verificationStatus === 'deleted') {
      throw new GraphKernelError('CREDENTIAL_UNAVAILABLE', 'Selected credential is unavailable for this tenant and user');
    }
    if (credential.providerId !== input.providerId) {
      throw new GraphKernelError('CREDENTIAL_PROVIDER_MISMATCH', 'Selected credential belongs to another provider');
    }
    if (credential.storageMode === 'session' && !credential.available) {
      throw new GraphKernelError(
        'SESSION_CREDENTIAL_EXPIRED',
        'Session-only credential is no longer available and must be entered again',
      );
    }
    if (!credential.available) {
      throw new GraphKernelError('CREDENTIAL_UNAVAILABLE', 'Selected credential is unavailable for this tenant and user');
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
    const retainedPaidApproval = retainsLiveSmoke && existing?.paidExecutionApproval &&
      existing.paidExecutionApproval.pricingFingerprint === pricingApprovalFingerprint(pricing)
      ? existing.paidExecutionApproval
      : undefined;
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
      paidExecutionApproval: input.paidExecutionAcknowledged ? {
        providerId: input.providerId,
        modelId: input.modelId,
        reasoningLevel: input.reasoningLevel,
        pricingFingerprint: pricingApprovalFingerprint(pricing),
        perRunSpendingLimitMicros: input.perRunSpendingLimitMicros,
        acknowledgedAt: now,
      } : retainedPaidApproval,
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
    let configuration = await this.requireConfiguration(scope);
    const preset = this.providers.getPreset(configuration.providerId);
    const endpoint = resolveProviderEndpoint(preset, configuration.endpoint);
    const credential = await this.vault.resolve(scope, configuration.credentialId);
    if (configuration.providerId === 'openrouter') {
      if (!this.openRouterMetadata) {
        throw new GraphKernelError('MODEL_PRICING_METADATA_UNAVAILABLE', 'OpenRouter pricing verifier is unavailable');
      }
      const pricing = await this.openRouterMetadata.verify({
        endpoint,
        modelId: configuration.modelId,
        credential,
      });
      configuration = await this.configurations.save({
        ...configuration,
        pricing,
        latestProbe: undefined,
        lastSuccessfulTestAt: undefined,
        lastSuccessfulLiveSmokeAt: undefined,
        liveSmokeFingerprint: undefined,
        updatedAt: this.now(),
      });
      const pricingStatus = effectivePricingVerificationStatus(
        pricing,
        configuration.providerId,
        configuration.modelId,
        this.now(),
      );
      if (pricingStatus !== 'VERIFIED_ZERO_COST' && !paidExecutionApprovalMatches({
        configuration,
        providerId: configuration.providerId,
        modelId: configuration.modelId,
        reasoningLevel: configuration.reasoningLevel,
        pricing,
      })) {
        throw new GraphKernelError(
          'MODEL_PAID_EXECUTION_OPT_IN_REQUIRED',
          'Known or potentially paid pricing requires a fresh explicit activation before the capability probe',
          false,
          { pricingStatus },
        );
      }
    }
    const result = await this.probe.probe({
      providerId: configuration.providerId,
      modelId: configuration.modelId,
      endpoint,
      credential,
    });
    this.capabilities.recordProbe(scope, result);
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

  async inspectOpenRouterLiteralMetadata(scope: CredentialScope, modelId: string) {
    const configuration = await this.requireConfiguration(scope);
    if (configuration.providerId !== 'openrouter') {
      throw new GraphKernelError(
        'OPENROUTER_LITERAL_METADATA_TARGET_MISMATCH',
        'The literal metadata experiment requires the configured OpenRouter credential',
      );
    }
    validateIdentifier(modelId, 'modelId');
    if (!this.openRouterMetadata) {
      throw new GraphKernelError('MODEL_PRICING_METADATA_UNAVAILABLE', 'OpenRouter pricing verifier is unavailable');
    }
    const preset = this.providers.getPreset(configuration.providerId);
    const endpoint = resolveProviderEndpoint(preset, configuration.endpoint);
    if (endpoint !== preset.baseUrl) {
      throw new GraphKernelError(
        'OPENROUTER_LITERAL_METADATA_ENDPOINT_MISMATCH',
        'The literal metadata experiment requires the official OpenRouter endpoint',
      );
    }
    const credential = await this.vault.resolve(scope, configuration.credentialId);
    return this.openRouterMetadata.inspectLiteral({
      endpoint,
      modelId,
      credential,
    });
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
        credentialOwner: preset.credentialOwner,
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
    value.paidExecutionApproval ? JSON.stringify({
      ...value.paidExecutionApproval,
      perRunSpendingLimitMicros: value.paidExecutionApproval.perRunSpendingLimitMicros.toString(),
    }) : 'paid-execution-not-approved',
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
  return pricingApprovalFingerprint(value);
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
      requestMicrosPerRequest: value.pricing.requestMicrosPerRequest?.toString(),
      reasoningMicrosPerMillionTokens: value.pricing.reasoningMicrosPerMillionTokens?.toString(),
      cachedInputReadMicrosPerMillionTokens: value.pricing.cachedInputReadMicrosPerMillionTokens?.toString(),
      cachedInputWriteMicrosPerMillionTokens: value.pricing.cachedInputWriteMicrosPerMillionTokens?.toString(),
      verification: value.pricing.verification ? {
        ...value.pricing.verification,
        supportedParameters: [...value.pricing.verification.supportedParameters],
      } : undefined,
    },
    paidExecutionApproval: value.paidExecutionApproval ? {
      ...value.paidExecutionApproval,
      perRunSpendingLimitMicros: value.paidExecutionApproval.perRunSpendingLimitMicros.toString(),
    } : undefined,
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
  for (const amount of [
    value.requestMicrosPerRequest,
    value.reasoningMicrosPerMillionTokens,
    value.cachedInputReadMicrosPerMillionTokens,
    value.cachedInputWriteMicrosPerMillionTokens,
  ]) {
    if (amount !== undefined) validateMicros(amount);
  }
  if (value.verification) {
    if (value.verification.providerId === undefined || !value.verification.modelId ||
      !['VERIFIED_ZERO_COST', 'PAID', 'UNKNOWN', 'STALE'].includes(value.verification.status) ||
      !Number.isFinite(Date.parse(value.verification.verifiedAt)) ||
      !Number.isFinite(Date.parse(value.verification.expiresAt)) ||
      value.verification.supportedParameters.some((item) => typeof item !== 'string')) {
      throw new GraphKernelError('INVALID_MODEL_PRICING', 'Pricing verification metadata is invalid');
    }
  }
}
