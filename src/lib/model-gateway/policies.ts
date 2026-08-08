import { GraphKernelError, type JsonObject } from '../graph-kernel';
import type {
  CapabilityProbeResult,
  ModelCapabilities,
  ModelPricing,
  ModelProviderId,
  PricingState,
  ReasoningLevel,
} from './types';

const REASONING_ORDER: Record<ReasoningLevel, number> = {
  economy: 0,
  balanced: 1,
  deep: 2,
  maximum: 3,
};

export class ReasoningPolicy {
  enforceMinimum(preference: ReasoningLevel, minimum: ReasoningLevel): ReasoningLevel {
    return REASONING_ORDER[preference] >= REASONING_ORDER[minimum] ? preference : minimum;
  }

  translate(input: {
    providerId: ModelProviderId;
    level: ReasoningLevel;
    capabilities: ModelCapabilities;
  }): JsonObject {
    if (!input.capabilities.reasoningControls) return {};
    switch (input.providerId) {
      case 'openai':
      case 'openrouter':
      case 'bytedance-doubao':
        return { effort: openAiEffort(input.level) };
      case 'anthropic':
        return { budgetTokens: anthropicBudget(input.level) };
      case 'google-gemini':
        return { thinkingLevel: geminiThinkingLevel(input.level) };
      default:
        return { level: input.level };
    }
  }
}

export class ModelRoutingPolicy {
  routesFor(input: {
    primary: { providerId: ModelProviderId; modelId: string; credentialId: string; endpoint?: string };
    fallback: {
      enabled: boolean;
      routes: Array<{ providerId: ModelProviderId; modelId: string; credentialId: string; endpoint?: string }>;
      dataRoutingConsent: boolean;
      crossProviderTransmissionAllowed: boolean;
    };
  }) {
    if (!input.fallback.enabled) return [input.primary];
    if (!input.fallback.dataRoutingConsent) {
      throw new GraphKernelError('MODEL_FALLBACK_CONSENT_REQUIRED', 'Fallback requires explicit data-routing consent');
    }
    if (
      input.fallback.routes.some((route) => route.providerId !== input.primary.providerId) &&
      !input.fallback.crossProviderTransmissionAllowed
    ) {
      throw new GraphKernelError(
        'CROSS_PROVIDER_FALLBACK_CONSENT_REQUIRED',
        'Cross-provider fallback requires explicit transmission consent',
      );
    }
    return [input.primary, ...input.fallback.routes];
  }
}

export function estimateCostMicros(
  pricing: ModelPricing,
  inputTokens: number,
  outputTokens: number,
): bigint | undefined {
  if (
    pricing.state !== 'configured' ||
    pricing.inputMicrosPerMillionTokens === undefined ||
    pricing.outputMicrosPerMillionTokens === undefined
  ) return undefined;
  assertTokenCount(inputTokens);
  assertTokenCount(outputTokens);
  const input = roundedDivision(BigInt(inputTokens) * pricing.inputMicrosPerMillionTokens, BigInt(1_000_000));
  const output = roundedDivision(BigInt(outputTokens) * pricing.outputMicrosPerMillionTokens, BigInt(1_000_000));
  return input + output + (pricing.requestMicrosPerRequest ?? BigInt(0));
}

export function reconcileCost(
  estimated: bigint | undefined,
  reported: bigint | undefined,
): { costMicros?: bigint; source: 'reported' | 'estimated' | 'unknown' } {
  if (reported !== undefined) return { costMicros: reported, source: 'reported' };
  if (estimated !== undefined) return { costMicros: estimated, source: 'estimated' };
  return { source: 'unknown' };
}

export interface BudgetDecision {
  warning: boolean;
  stopped: boolean;
  spentMicros: bigint;
  remainingMicros: bigint;
  pricingState: PricingState;
}

export class ExactMicrosBudgetLedger {
  private readonly spending = new Map<string, bigint>();

  inspect(key: string): bigint {
    return this.spending.get(key) ?? BigInt(0);
  }

  reserve(input: {
    key: string;
    amountMicros: bigint | undefined;
    limitMicros: bigint;
    warningThresholdBps: number;
    pricingState: PricingState;
  }): BudgetDecision {
    if (input.amountMicros === undefined) {
      return {
        warning: true,
        stopped: false,
        spentMicros: this.inspect(input.key),
        remainingMicros: input.limitMicros - this.inspect(input.key),
        pricingState: input.pricingState,
      };
    }
    if (input.amountMicros < BigInt(0) || input.limitMicros < BigInt(0)) {
      throw new GraphKernelError('INVALID_MODEL_BUDGET', 'Model budget values must be non-negative integer micros');
    }
    if (!Number.isInteger(input.warningThresholdBps) || input.warningThresholdBps < 0 || input.warningThresholdBps > 10_000) {
      throw new GraphKernelError('INVALID_MODEL_BUDGET', 'Warning threshold must be expressed as 0..10000 basis points');
    }
    const current = this.inspect(input.key);
    const next = current + input.amountMicros;
    const stopped = next > input.limitMicros;
    if (!stopped) this.spending.set(input.key, next);
    const authoritative = stopped ? current : next;
    return {
      warning: authoritative * BigInt(10_000) >= input.limitMicros * BigInt(input.warningThresholdBps),
      stopped,
      spentMicros: authoritative,
      remainingMicros: input.limitMicros - authoritative,
      pricingState: input.pricingState,
    };
  }
}

export interface TenantUserBudgetLimitContract {
  limitFor(input: { tenantId: string; userId: string }): Promise<bigint | undefined>;
}

export function requireCapabilities(
  result: CapabilityProbeResult,
  requirements: Array<keyof ModelCapabilities>,
): void {
  const missing = requirements.filter((requirement) => !capabilitySatisfied(result.capabilities[requirement]));
  if (missing.length > 0) {
    throw new GraphKernelError(
      'MODEL_CAPABILITY_REQUIREMENTS_NOT_MET',
      `Model is missing required validated capabilities: ${missing.join(', ')}`,
    );
  }
}

function capabilitySatisfied(value: ModelCapabilities[keyof ModelCapabilities]): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  return Array.isArray(value) && value.length > 0;
}

function openAiEffort(level: ReasoningLevel): string {
  return { economy: 'low', balanced: 'medium', deep: 'high', maximum: 'high' }[level];
}

function anthropicBudget(level: ReasoningLevel): number {
  return { economy: 1_024, balanced: 4_096, deep: 8_192, maximum: 16_384 }[level];
}

function geminiThinkingLevel(level: ReasoningLevel): string {
  return { economy: 'MINIMAL', balanced: 'MEDIUM', deep: 'HIGH', maximum: 'HIGH' }[level];
}

function roundedDivision(value: bigint, divisor: bigint): bigint {
  return (value + divisor / BigInt(2)) / divisor;
}

function assertTokenCount(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new GraphKernelError('INVALID_MODEL_USAGE', 'Token usage must be a non-negative safe integer');
  }
}
