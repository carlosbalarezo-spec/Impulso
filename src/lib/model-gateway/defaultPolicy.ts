import type {
  ModelCapabilities,
  ModelConfiguration,
  ModelPricing,
  ModelProviderId,
  PricingVerificationStatus,
  ReasoningLevel,
} from './types';
import {
  effectivePricingVerificationStatus,
  OPENROUTER_DEFAULT_FREE_CANDIDATE_MODEL,
  OPENROUTER_PROVIDER_ID,
  OPENROUTER_REQUEST_POLICY,
} from './openRouter';

export interface DefaultModelCandidate {
  providerId: ModelProviderId;
  modelId: string;
  providerLabel: string;
  modelLabel: string;
  credentialOwner: string;
  recommendedReasoningLevel: ReasoningLevel;
  minimumCapabilities: Array<keyof ModelCapabilities>;
  minimumContextTokens: number;
  routing: {
    modelFallback: false;
    providerFallback: false;
    requireParameters: true;
  };
  privacy: {
    dataCollection: 'deny';
    zdrRequired: boolean;
  };
}

export const DEFAULT_ZERO_COST_MODEL_CANDIDATE: DefaultModelCandidate = {
  providerId: OPENROUTER_PROVIDER_ID,
  modelId: OPENROUTER_DEFAULT_FREE_CANDIDATE_MODEL,
  providerLabel: 'OpenRouter',
  modelLabel: 'Microsoft MAI-DS-R1 (Free)',
  credentialOwner: 'OpenRouter',
  recommendedReasoningLevel: 'economy',
  minimumCapabilities: ['structuredJson', 'schemaCompliance', 'reasoningControls', 'contextCompatibility'],
  minimumContextTokens: 16_384,
  routing: {
    modelFallback: false,
    providerFallback: OPENROUTER_REQUEST_POLICY.allow_fallbacks,
    requireParameters: OPENROUTER_REQUEST_POLICY.require_parameters,
  },
  privacy: {
    dataCollection: OPENROUTER_REQUEST_POLICY.data_collection,
    zdrRequired: false,
  },
};

export interface DefaultModelResolution {
  candidate: DefaultModelCandidate;
  selected: boolean;
  status: 'AVAILABLE' | 'UNAVAILABLE';
  message: string;
  pricingStatus: PricingVerificationStatus;
  zeroCostEligible: boolean;
  modelExists: boolean;
  providerReachable: boolean;
  structuredOutputCompatible: boolean;
  reasoningCompatible: boolean;
  contextCompatible: boolean;
  privacyEligible: boolean;
  routingEligible: boolean;
  evidence: {
    candidate: true;
    capabilityValidated: boolean;
    pricingVerified: boolean;
    liveValidatedForAnamnesis: boolean;
  };
  privacyStatement: string;
  unavailableReasons: string[];
}

export class DefaultZeroCostModelPolicy {
  constructor(private readonly candidate: DefaultModelCandidate = DEFAULT_ZERO_COST_MODEL_CANDIDATE) {}

  resolve(input: { configuration?: ModelConfiguration; now: string }): DefaultModelResolution {
    const configuration = input.configuration;
    const selected = configuration?.providerId === this.candidate.providerId &&
      configuration.modelId === this.candidate.modelId;
    const pricing = selected ? configuration.pricing : undefined;
    const verification = pricing?.verification;
    const pricingStatus = pricing
      ? effectivePricingVerificationStatus(pricing, this.candidate.providerId, this.candidate.modelId, input.now)
      : 'UNKNOWN';
    const currentProbe = selected && probeIsCurrent(configuration, input.now) ? configuration.latestProbe : undefined;
    const capabilityValidated = Boolean(currentProbe && this.candidate.minimumCapabilities.every(
      (capability) => capabilitySatisfied(currentProbe.capabilities[capability]),
    ));
    const supported = new Set(verification?.supportedParameters ?? []);
    const metadataCurrent = pricingStatus !== 'UNKNOWN' && pricingStatus !== 'STALE';
    const modelExists = metadataCurrent && verification?.existence === 'VERIFIED';
    const providerReachable = metadataCurrent && verification?.reachability === 'REACHABLE';
    const structuredOutputCompatible = capabilityValidated &&
      (supported.has('structured_outputs') || supported.has('response_format'));
    const reasoningCompatible = capabilityValidated &&
      (supported.has('reasoning') || supported.has('include_reasoning'));
    const contextCompatible = modelExists &&
      typeof verification?.contextWindowTokens === 'number' &&
      verification.contextWindowTokens >= this.candidate.minimumContextTokens;
    const privacyEligible = this.candidate.privacy.dataCollection === 'deny' &&
      (!this.candidate.privacy.zdrRequired || verification?.zdrEligibility === 'VERIFIED');
    const routingEligible = this.candidate.routing.modelFallback === false &&
      this.candidate.routing.providerFallback === false &&
      this.candidate.routing.requireParameters === true &&
      (!selected || configuration.fallback.enabled === false);
    const zeroCostEligible = pricingStatus === 'VERIFIED_ZERO_COST' &&
      verification?.zeroCostEligible === true;
    const unavailableReasons: string[] = [];
    if (!selected) unavailableReasons.push('candidate_not_configured');
    if (!providerReachable) unavailableReasons.push('provider_not_verified_reachable');
    if (!modelExists) unavailableReasons.push('model_not_verified_available');
    if (!zeroCostEligible) unavailableReasons.push(`pricing_${pricingStatus.toLowerCase()}`);
    if (!capabilityValidated) unavailableReasons.push('capabilities_not_validated');
    if (!structuredOutputCompatible) unavailableReasons.push('structured_output_not_validated');
    if (!reasoningCompatible) unavailableReasons.push('reasoning_not_validated');
    if (!contextCompatible) unavailableReasons.push('context_not_validated');
    if (!privacyEligible) unavailableReasons.push('privacy_requirement_not_met');
    if (!routingEligible) unavailableReasons.push('routing_policy_not_met');
    const available = unavailableReasons.length === 0;
    return {
      candidate: cloneCandidate(this.candidate),
      selected,
      status: available ? 'AVAILABLE' : 'UNAVAILABLE',
      message: available
        ? 'Modelo gratuito predeterminado disponible.'
        : 'Modelo gratuito predeterminado no disponible actualmente.',
      pricingStatus,
      zeroCostEligible,
      modelExists,
      providerReachable,
      structuredOutputCompatible,
      reasoningCompatible,
      contextCompatible,
      privacyEligible,
      routingEligible,
      evidence: {
        candidate: true,
        capabilityValidated,
        pricingVerified: pricingStatus === 'VERIFIED_ZERO_COST' || pricingStatus === 'PAID',
        liveValidatedForAnamnesis: selected && Boolean(
          configuration.lastSuccessfulLiveSmokeAt && configuration.liveSmokeFingerprint,
        ),
      },
      privacyStatement: this.candidate.privacy.zdrRequired
        ? verification?.zdrEligibility === 'VERIFIED'
          ? 'La ruta seleccionada verificó elegibilidad ZDR.'
          : 'La ruta gratuita no puede afirmar ZDR; no se debilitará este requisito.'
        : 'La ruta solicita denegar recolección de datos; no se afirma Zero Data Retention.',
      unavailableReasons,
    };
  }

  chooseVerifiedZeroCostAlternative(resolutions: DefaultModelResolution[]): DefaultModelResolution | undefined {
    return resolutions.find((resolution) => resolution.status === 'AVAILABLE' && resolution.zeroCostEligible);
  }
}

export function pricingApprovalFingerprint(pricing: ModelPricing): string {
  const verification = pricing.verification;
  return JSON.stringify({
    state: pricing.state,
    input: pricing.inputMicrosPerMillionTokens?.toString(),
    output: pricing.outputMicrosPerMillionTokens?.toString(),
    request: pricing.requestMicrosPerRequest?.toString(),
    reasoning: pricing.reasoningMicrosPerMillionTokens?.toString(),
    cacheRead: pricing.cachedInputReadMicrosPerMillionTokens?.toString(),
    cacheWrite: pricing.cachedInputWriteMicrosPerMillionTokens?.toString(),
    source: pricing.source,
    effectiveAt: pricing.effectiveAt,
    verification: verification ? {
      providerId: verification.providerId,
      modelId: verification.modelId,
      status: verification.status,
      verifiedAt: verification.verifiedAt,
      expiresAt: verification.expiresAt,
      zeroCostEligible: verification.zeroCostEligible,
    } : undefined,
  });
}

export function paidExecutionApprovalMatches(input: {
  configuration: ModelConfiguration;
  providerId: ModelProviderId;
  modelId: string;
  reasoningLevel: ReasoningLevel;
  pricing: ModelPricing;
}): boolean {
  const approval = input.configuration.paidExecutionApproval;
  return Boolean(approval &&
    approval.providerId === input.providerId &&
    approval.modelId === input.modelId &&
    approval.reasoningLevel === input.reasoningLevel &&
    approval.perRunSpendingLimitMicros === input.configuration.perRunSpendingLimitMicros &&
    approval.pricingFingerprint === pricingApprovalFingerprint(input.pricing));
}

function probeIsCurrent(configuration: ModelConfiguration, now: string): boolean {
  const probe = configuration.latestProbe;
  if (!probe?.passed || probe.providerId !== configuration.providerId || probe.modelId !== configuration.modelId) return false;
  const current = Date.parse(now);
  const checkedAt = Date.parse(probe.checkedAt);
  const expiresAt = Date.parse(probe.expiresAt);
  return Number.isFinite(current) && Number.isFinite(checkedAt) && Number.isFinite(expiresAt) &&
    checkedAt <= current && expiresAt > current && expiresAt > checkedAt;
}

function capabilitySatisfied(value: ModelCapabilities[keyof ModelCapabilities]): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  return Array.isArray(value) && value.length > 0;
}

function cloneCandidate(value: DefaultModelCandidate): DefaultModelCandidate {
  return {
    ...value,
    minimumCapabilities: [...value.minimumCapabilities],
    routing: { ...value.routing },
    privacy: { ...value.privacy },
  };
}
