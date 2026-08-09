import type {
  ModelConfiguration,
  ModelPricing,
  ModelProviderId,
  ReasoningLevel,
} from './types';
import {
  resolveDefaultFreeCatalog,
  type CatalogNodeRequirement,
  type DefaultFreeCatalogResolution,
  type OpenRouterCatalogSnapshot,
} from './catalog';

/**
 * Catalog-driven RESOLVE stage only. A shortlist entry is never a validated
 * route and this policy never selects or pins a model automatically.
 */
export class DefaultZeroCostModelPolicy {
  constructor(private readonly maximumShortlistSize = 5) {}

  resolve(input: {
    snapshot?: OpenRouterCatalogSnapshot;
    requirements: CatalogNodeRequirement[];
    now: string;
  }): DefaultFreeCatalogResolution {
    return resolveDefaultFreeCatalog({ ...input, maximumShortlistSize: this.maximumShortlistSize });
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
