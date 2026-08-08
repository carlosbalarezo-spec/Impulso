import { GraphKernelError, isJsonObject } from '../graph-kernel';
import { modelError } from './adapters';
import { estimateCostMicros, ReasoningPolicy, reconcileCost } from './policies';
import { resolveProviderEndpoint } from './registry';
import type {
  CapabilityProbeResult,
  ModelCapabilityProbe,
  ModelCapabilityRegistry,
  ModelConfiguration,
  ModelExecutionResult,
  ModelGateway,
  ModelInvocationRequest,
  ModelPricing,
  ModelProviderId,
  ModelProviderRegistry,
  ModelUsageRepository,
  NodeModelPolicy,
  RawModelResult,
  SecretVault,
} from './types';

export class DefaultModelGateway implements ModelGateway {
  constructor(
    private readonly providers: ModelProviderRegistry,
    private readonly capabilities: ModelCapabilityRegistry,
    private readonly vault: SecretVault,
    private readonly usage: ModelUsageRepository,
    private readonly reasoning = new ReasoningPolicy(),
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async execute<T>(input: {
    configuration: ModelConfiguration;
    policy: NodeModelPolicy;
    prompt: { system: string; untrustedData: import('../graph-kernel').JsonValue };
    validate(value: unknown): T;
    runId: string;
    nodeId: string;
    profileId: string;
    signal?: AbortSignal;
  }): Promise<ModelExecutionResult<T>> {
    const configuration = input.configuration;
    if (!configuration.enabled) throw modelError('configuration', 'Selected model configuration is disabled');
    if (!configuration.latestProbe?.passed) {
      throw modelError('capability', 'Selected provider/model has not passed a capability probe');
    }
    this.ensureRegistryState(configuration);
    const fallbackRoutes = input.policy.fallbackAllowed
      ? validatedFallbackRoutes(configuration)
      : [];
    const routes = [
      {
        providerId: configuration.providerId,
        modelId: configuration.modelId,
        credentialId: configuration.credentialId,
        endpoint: configuration.endpoint,
      },
      ...fallbackRoutes,
    ];
    let primaryError: unknown;
    let additionalCost = BigInt(0);
    for (let index = 0; index < routes.length; index += 1) {
      const route = routes[index];
      try {
        const result = await this.executeRoute({
          ...input,
          configuration,
          route,
          fallbackUsed: index > 0,
          additionalCostLimitMicros: index > 0
            ? configuration.fallback.maximumAdditionalCostMicros - additionalCost
            : undefined,
        });
        if (index > 0) {
          additionalCost += result.metadata.reconciledCostMicros ?? BigInt(0);
          if (additionalCost > configuration.fallback.maximumAdditionalCostMicros) {
            throw modelError('budget', 'Explicit fallback additional-cost limit was exceeded');
          }
        }
        return result;
      } catch (error) {
        if (index === 0) primaryError = error;
        if (index > 0) {
          additionalCost += accountedCost(error);
          if (additionalCost > configuration.fallback.maximumAdditionalCostMicros) {
            throw modelError('budget', 'Explicit fallback additional-cost limit was exceeded');
          }
        }
        if (index === routes.length - 1 || !fallbackEligible(configuration, error)) throw error;
      }
    }
    throw primaryError;
  }

  private async executeRoute<T>(input: {
    configuration: ModelConfiguration;
    policy: NodeModelPolicy;
    prompt: { system: string; untrustedData: import('../graph-kernel').JsonValue };
    validate(value: unknown): T;
    runId: string;
    nodeId: string;
    profileId: string;
    signal?: AbortSignal;
    route: { providerId: ModelProviderId; modelId: string; credentialId: string; endpoint?: string };
    fallbackUsed: boolean;
    additionalCostLimitMicros?: bigint;
  }): Promise<ModelExecutionResult<T>> {
    const preset = this.providers.getPreset(input.route.providerId);
    const endpoint = resolveProviderEndpoint(preset, input.route.endpoint);
    const registered = this.capabilities.getModel(input.route.providerId, input.route.modelId);
    const pricing = input.fallbackUsed ? registered.pricing : input.configuration.pricing;
    const probe = this.capabilities.requireEligible({
      providerId: input.route.providerId,
      modelId: input.route.modelId,
      endpoint,
      requirements: input.policy.minimumCapabilities,
      now: this.now(),
    });
    const level = this.reasoning.enforceMinimum(input.configuration.reasoningLevel, input.policy.minimumReasoningLevel);
    const reasoningParameters = this.reasoning.translate({
      providerId: input.route.providerId,
      level,
      capabilities: probe.capabilities,
    });
    const credential = await this.vault.resolve(input.configuration, input.route.credentialId);
    await this.preflightBudget(
      input.configuration,
      input.policy,
      pricing,
      input.prompt,
      input.runId,
      input.policy.maxRepairAttempts + 1,
      input.additionalCostLimitMicros,
    );
    const adapter = this.providers.adapterFor(input.route.providerId);
    let lastError: unknown;
    const started = Date.now();
    let inputTokensTotal = 0;
    let outputTokensTotal = 0;
    let totalTokens = 0;
    let estimatedCostTotal = BigInt(0);
    let estimatedCostComplete = true;
    let reportedCostTotal = BigInt(0);
    let reportedCostComplete = true;
    let reconciledCostTotal = BigInt(0);
    let reconciledCostComplete = true;
    let budgetWarning = pricing.state !== 'configured';
    for (let attempt = 0; attempt <= input.policy.maxRepairAttempts; attempt += 1) {
      const attemptPrompt = attempt === 0 ? input.prompt : repairPrompt(input.prompt);
      const request: ModelInvocationRequest<T> = {
        providerId: input.route.providerId,
        modelId: input.route.modelId,
        endpoint,
        credential,
        prompt: attemptPrompt,
        policy: input.policy,
        reasoningLevel: level,
        reasoningParameters,
        validate: input.validate,
        runId: input.runId,
        nodeId: input.nodeId,
        tenantId: input.configuration.tenantId,
        profileId: input.profileId,
        signal: input.signal,
      };
      let raw: RawModelResult;
      try {
        raw = await adapter.invoke(request);
      } catch (error) {
        const safe = sanitizeModelError(error);
        throw new GraphKernelError(safe.code, safe.message, safe.recoverable, {
          ...safe.details,
          ...(reconciledCostComplete && reconciledCostTotal > BigInt(0)
            ? { reconciledCostMicros: reconciledCostTotal.toString() }
            : {}),
        });
      }
      const inputTokens = tokenCount(raw.usage.inputTokens) ?? approximatePromptTokens(attemptPrompt);
      const outputTokens = tokenCount(raw.usage.outputTokens) ?? approximateTokens(raw.text);
      const attemptTotalTokens = tokenCount(raw.usage.totalTokens) ?? inputTokens + outputTokens;
      const reportedCost = reportedMicros(raw.usage.reportedCostMicros);
      const estimatedCost = estimateCostMicros(pricing, inputTokens, outputTokens);
      const reconciled = reconcileCost(estimatedCost, reportedCost);
      inputTokensTotal += inputTokens;
      outputTokensTotal += outputTokens;
      totalTokens += attemptTotalTokens;
      if (estimatedCost === undefined) estimatedCostComplete = false;
      else estimatedCostTotal += estimatedCost;
      if (reportedCost === undefined) reportedCostComplete = false;
      else reportedCostTotal += reportedCost;
      if (reconciled.costMicros === undefined) {
        reconciledCostComplete = false;
        budgetWarning = true;
      } else {
        reconciledCostTotal += reconciled.costMicros;
        const reservation = await this.usage.reserve({
          scope: input.configuration,
          runId: input.runId,
          nodeId: input.nodeId,
          amountMicros: reconciled.costMicros,
          runLimitMicros: input.configuration.perRunSpendingLimitMicros,
          nodeLimitMicros: input.policy.maximumCostMicros,
          warningThresholdBps: input.configuration.warningThresholdBps,
          now: this.now(),
        });
        budgetWarning ||= reservation.warning;
        if (reservation.stopped) {
          throw modelError('budget', 'Provider-reported model cost exceeded a hard limit and was recorded');
        }
        if (
          input.additionalCostLimitMicros !== undefined &&
          reconciledCostTotal > input.additionalCostLimitMicros
        ) {
          throw modelError(
            'budget',
            'Explicit fallback additional-cost limit was exceeded and the provider cost was recorded',
            false,
            { reconciledCostMicros: reconciledCostTotal.toString() },
          );
        }
      }
      try {
        const parsed = JSON.parse(raw.text) as unknown;
        const output = input.validate(parsed);
        return {
          output,
          metadata: {
            providerId: input.route.providerId,
            modelId: input.route.modelId,
            protocol: adapter.protocol,
            capability: input.policy.capability,
            graphRunId: input.runId,
            nodeId: input.nodeId,
            attempts: attempt + 1,
            latencyMs: Date.now() - started,
            inputTokens: inputTokensTotal,
            outputTokens: outputTokensTotal,
            totalTokens,
            estimatedCostMicros: estimatedCostComplete ? estimatedCostTotal : undefined,
            reportedCostMicros: reportedCostComplete ? reportedCostTotal : undefined,
            reconciledCostMicros: reconciledCostComplete ? reconciledCostTotal : undefined,
            pricingState: pricing.state,
            budgetWarning,
            outputSchemaValid: true,
            providerRequestId: raw.providerRequestId,
            fallbackUsed: input.fallbackUsed,
          },
        };
      } catch (error) {
        lastError = error instanceof SyntaxError
          ? modelError('malformed_output', 'Model returned malformed JSON', true)
          : modelError('schema_violation', 'Model output failed the node schema', true);
      }
    }
    const failure = lastError instanceof GraphKernelError
      ? lastError
      : modelError('schema_violation', 'Model output failed after bounded repair attempts');
    throw new GraphKernelError(failure.code, failure.message, failure.recoverable, {
      ...failure.details,
      attempts: input.policy.maxRepairAttempts + 1,
      latencyMs: Date.now() - started,
      inputTokens: inputTokensTotal,
      outputTokens: outputTokensTotal,
      totalTokens,
      ...(estimatedCostComplete ? { estimatedCostMicros: estimatedCostTotal.toString() } : {}),
      ...(reportedCostComplete ? { reportedCostMicros: reportedCostTotal.toString() } : {}),
      ...(reconciledCostComplete ? { reconciledCostMicros: reconciledCostTotal.toString() } : {}),
      pricingState: pricing.state,
      budgetWarning,
    });
  }

  private ensureRegistryState(configuration: ModelConfiguration): void {
    try {
      this.capabilities.getModel(configuration.providerId, configuration.modelId);
    } catch (error) {
      if (!(error instanceof GraphKernelError) || error.code !== 'UNSUPPORTED_MODEL') throw error;
      this.capabilities.registerModel({
        providerId: configuration.providerId,
        modelId: configuration.modelId,
        capabilities: configuration.latestProbe?.capabilities ?? this.providers.getPreset(configuration.providerId).declaredCapabilities,
        pricing: configuration.pricing,
        registeredAt: configuration.createdAt,
      });
    }
    if (configuration.latestProbe) this.capabilities.recordProbe(configuration.latestProbe);
  }

  private async preflightBudget(
    configuration: ModelConfiguration,
    policy: NodeModelPolicy,
    pricing: ModelPricing,
    prompt: { system: string; untrustedData: import('../graph-kernel').JsonValue },
    runId: string,
    maximumAttempts: number,
    additionalCostLimitMicros?: bigint,
  ): Promise<void> {
    const maximumAttemptEstimate = estimateCostMicros(
      pricing,
      Math.max(approximatePromptTokens(prompt), approximatePromptTokens(repairPrompt(prompt))),
      policy.maximumOutputTokens,
    );
    if (maximumAttemptEstimate === undefined) return;
    const maximumEstimate = maximumAttemptEstimate * BigInt(maximumAttempts);
    if (additionalCostLimitMicros !== undefined && maximumEstimate > additionalCostLimitMicros) {
      throw modelError('budget', 'Estimated fallback call would exceed the explicit additional-cost limit');
    }
    const spent = await this.usage.spent(configuration, runId);
    if (maximumEstimate > policy.maximumCostMicros || spent + maximumEstimate > configuration.perRunSpendingLimitMicros) {
      throw modelError('budget', 'Estimated model call would exceed a configured hard limit');
    }
  }
}

export class DefaultModelCapabilityProbe implements ModelCapabilityProbe {
  constructor(
    private readonly providers: ModelProviderRegistry,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async probe(input: {
    providerId: ModelProviderId;
    modelId: string;
    endpoint: string;
    credential: string;
    signal?: AbortSignal;
  }): Promise<CapabilityProbeResult> {
    const preset = this.providers.getPreset(input.providerId);
    const endpoint = resolveProviderEndpoint(preset, input.endpoint);
    const started = Date.now();
    const checkedAt = this.now();
    const policy: NodeModelPolicy = {
      capability: 'answer_interpretation',
      minimumCapabilities: ['structuredJson', 'schemaCompliance'],
      minimumReasoningLevel: 'economy',
      maximumCostMicros: BigInt(100_000),
      maximumOutputTokens: 1_200,
      timeoutMs: 15_000,
      schemaId: 'impulso_capability_probe_v1',
      schema: {
        type: 'object', additionalProperties: false, required: ['probe'],
        properties: { probe: { type: 'string', enum: ['ok'] } },
      },
      maxRepairAttempts: 0,
      fallbackAllowed: false,
    };
    const reasoningParameters = new ReasoningPolicy().translate({
      providerId: input.providerId,
      level: 'economy',
      capabilities: preset.declaredCapabilities,
    });
    try {
      const result = await this.providers.adapterFor(input.providerId).invoke({
        providerId: input.providerId,
        modelId: input.modelId,
        endpoint,
        credential: input.credential,
        prompt: {
          system: 'Return the exact schema value. Do not call tools.',
          untrustedData: { syntheticProbe: true, expected: 'ok' },
        },
        policy,
        reasoningLevel: 'economy',
        reasoningParameters,
        validate: (value) => value,
        runId: 'capability-probe',
        nodeId: 'capability-probe',
        tenantId: 'capability-probe',
        profileId: 'capability-probe',
        signal: input.signal,
      });
      const value = JSON.parse(result.text) as unknown;
      if (!isJsonObject(value) || value.probe !== 'ok' || Object.keys(value).length !== 1) {
        throw modelError('schema_violation', 'Capability probe schema round trip failed');
      }
      const capabilities: import('./types').ModelCapabilities = {
        structuredJson: true,
        schemaCompliance: true,
        reasoningControls: Object.keys(reasoningParameters).length > 0,
        maxOutputTokens: policy.maximumOutputTokens,
        toolSupport: false,
        streaming: false,
        multimodality: ['text'],
        temperature: false,
        seed: false,
        tokenUsageReporting: result.usage.totalTokens !== undefined ||
          (result.usage.inputTokens !== undefined && result.usage.outputTokens !== undefined),
        costReporting: result.usage.reportedCostMicros !== undefined,
        rateLimitHeaders: false,
        unsupportedParameters: [...preset.declaredCapabilities.unsupportedParameters],
      };
      return {
        providerId: input.providerId,
        modelId: input.modelId,
        endpoint,
        passed: true,
        checkedAt: checkedAt.toISOString(),
        expiresAt: new Date(checkedAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        capabilities,
        checks: [
          { name: 'endpoint', passed: true, detail: 'Endpoint returned a successful response.' },
          { name: 'authentication', passed: true, detail: 'Credential was accepted for the synthetic probe.' },
          { name: 'schema_round_trip', passed: true, detail: 'Exact synthetic JSON schema was satisfied.' },
          {
            name: 'reasoningControls',
            passed: capabilities.reasoningControls,
            detail: capabilities.reasoningControls
              ? 'The provider accepted the native Economy reasoning control during the structured probe.'
              : 'No provider-specific reasoning parameter was asserted for this compatible protocol.',
          },
          { name: 'tokenUsageReporting', passed: capabilities.tokenUsageReporting, detail: capabilities.tokenUsageReporting ? 'Usage was reported.' : 'Usage was not reported.' },
        ],
        latencyMs: Date.now() - started,
      };
    } catch (error) {
      const safe = sanitizeModelError(error);
      return {
        providerId: input.providerId,
        modelId: input.modelId,
        endpoint,
        passed: false,
        checkedAt: checkedAt.toISOString(),
        expiresAt: checkedAt.toISOString(),
        capabilities: {
          structuredJson: false,
          schemaCompliance: false,
          reasoningControls: false,
          toolSupport: false,
          streaming: false,
          multimodality: [],
          temperature: false,
          seed: false,
          tokenUsageReporting: false,
          costReporting: false,
          rateLimitHeaders: false,
          unsupportedParameters: [...preset.declaredCapabilities.unsupportedParameters],
        },
        checks: [{ name: 'schema_round_trip', passed: false, detail: safe.message }],
        latencyMs: Date.now() - started,
        errorClass: errorClassOf(safe),
      };
    }
  }
}

function validatedFallbackRoutes(configuration: ModelConfiguration) {
  const fallback = configuration.fallback;
  if (!fallback.enabled) return [];
  if (!fallback.dataRoutingConsent) throw modelError('security', 'Fallback requires explicit data-routing consent');
  if (fallback.routes.some((route) => route.providerId !== configuration.providerId) && !fallback.crossProviderTransmissionAllowed) {
    throw modelError('security', 'Cross-provider fallback requires explicit transmission consent');
  }
  return fallback.routes;
}

function fallbackEligible(configuration: ModelConfiguration, error: unknown): boolean {
  if (!configuration.fallback.enabled) return false;
  return configuration.fallback.eligibleErrorClasses.includes(errorClassOf(error));
}

function errorClassOf(error: unknown): import('./types').ModelErrorClass {
  if (error instanceof GraphKernelError && typeof error.details.errorClass === 'string') {
    return error.details.errorClass as import('./types').ModelErrorClass;
  }
  return 'provider';
}

function sanitizeModelError(error: unknown): GraphKernelError {
  if (error instanceof GraphKernelError && error.code.startsWith('MODEL_')) {
    return new GraphKernelError(error.code, error.message, error.recoverable, {
      errorClass: typeof error.details.errorClass === 'string' ? error.details.errorClass : 'provider',
    });
  }
  return modelError('provider', 'Model execution failed safely');
}

function repairPrompt(prompt: { system: string; untrustedData: import('../graph-kernel').JsonValue }) {
  return {
    system: `${prompt.system}\nA previous output failed validation. Return one corrected JSON value matching the schema exactly.`,
    untrustedData: prompt.untrustedData,
  };
}

function approximateTokens(value: string): number {
  return Math.max(1, Math.ceil(value.length / 4));
}

function approximatePromptTokens(prompt: {
  system: string;
  untrustedData: import('../graph-kernel').JsonValue;
}): number {
  return approximateTokens(`${prompt.system}\n${JSON.stringify(prompt.untrustedData)}`);
}

function tokenCount(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || value < 0) throw modelError('invalid_usage', 'Provider token usage was invalid');
  return value;
}

function reportedMicros(value: bigint | undefined): bigint | undefined {
  if (value !== undefined && value < BigInt(0)) throw modelError('invalid_usage', 'Provider cost usage was invalid');
  return value;
}

function accountedCost(error: unknown): bigint {
  if (!(error instanceof GraphKernelError)) return BigInt(0);
  const value = error.details.reconciledCostMicros;
  return typeof value === 'string' && /^\d{1,20}$/.test(value) ? BigInt(value) : BigInt(0);
}
