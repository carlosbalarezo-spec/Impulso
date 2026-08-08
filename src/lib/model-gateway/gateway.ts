import { randomUUID } from 'node:crypto';
import { GraphKernelError, isJsonObject } from '../graph-kernel';
import { modelError } from './adapters';
import { paidExecutionApprovalMatches } from './defaultPolicy';
import { effectivePricingVerificationStatus } from './openRouter';
import { estimateCostMicros, ReasoningPolicy, reconcileCost } from './policies';
import { resolveProviderEndpoint } from './registry';
import type {
  CapabilityProbeResult,
  ModelCapabilityProbe,
  ModelCapabilityRegistry,
  ModelConfiguration,
  ModelExecutionResult,
  ModelExecutionAuditRepository,
  ModelGateway,
  ModelInvocationRequest,
  ModelPricing,
  ModelProviderId,
  ModelProviderRegistry,
  ModelUsageRepository,
  NodeModelPolicy,
  RawModelResult,
  SecretVault,
  StructuredOutputFailureClass,
} from './types';

export class DefaultModelGateway implements ModelGateway {
  constructor(
    private readonly providers: ModelProviderRegistry,
    private readonly capabilities: ModelCapabilityRegistry,
    private readonly vault: SecretVault,
    private readonly usage: ModelUsageRepository,
    private readonly reasoning = new ReasoningPolicy(),
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly audits?: ModelExecutionAuditRepository,
    private readonly runtimeInstanceId: string = randomUUID(),
  ) {}

  async execute<T>(input: {
    configuration: ModelConfiguration;
    policy: NodeModelPolicy;
    prompt: import('./types').ModelPrompt;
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
    prompt: import('./types').ModelPrompt;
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
      tenantId: input.configuration.tenantId,
      userId: input.configuration.userId,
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
    const adapter = this.providers.adapterFor(input.route.providerId);
    const auditId = `model-execution-${randomUUID()}`;
    const requestStartedAt = this.now();
    const started = Date.now();
    let lastError: unknown;
    let attempts = 0;
    let providerCalls = 0;
    let repairAttempts = 0;
    let schemaFailures = 0;
    const structuredOutputFailureClasses: StructuredOutputFailureClass[] = [];
    let unsupportedAssertionRejections = 0;
    let evidenceReferenceValidationFailures = 0;
    let providerLatencyMs = 0;
    let validationLatencyMs = 0;
    let providerCompletedAt: string | undefined;
    let validationCompletedAt: string | undefined;
    let providerRequestId: string | undefined;
    let diagnosticSource: import('./types').ProviderDiagnosticSource | undefined;
    let providerHttpStatus: number | undefined;
    let providerModel: string | undefined;
    let upstreamProvider: string | undefined;
    let routingMetadata: import('../graph-kernel').JsonObject | undefined;
    let candidateCount: number | undefined;
    let outputPartTypes: string[] = [];
    let providerContentType: string | undefined;
    let outputMimeType: string | undefined;
    let finishReason: string | undefined;
    let responseCharacterLength: number | undefined;
    let truncated = false;
    let providerResponses = 0;
    let inputTokensTotal = 0;
    let outputTokensTotal = 0;
    let totalTokens = 0;
    let providerInputTokensTotal = 0;
    let providerOutputTokensTotal = 0;
    let providerTotalTokensTotal = 0;
    let cachedInputTokensTotal = 0;
    let reasoningTokensTotal = 0;
    let providerInputTokensComplete = true;
    let providerOutputTokensComplete = true;
    let providerTotalTokensComplete = true;
    let cachedInputTokensComplete = true;
    let reasoningTokensComplete = true;
    let estimatedCostTotal = BigInt(0);
    let estimatedCostComplete = true;
    let reportedCostTotal = BigInt(0);
    let reportedCostComplete = true;
    let reconciledCostTotal = BigInt(0);
    let reconciledCostComplete = true;
    let budgetWarning = pricing.state !== 'configured';
    try {
      const pricingVerificationStatus = effectivePricingVerificationStatus(
        pricing,
        input.route.providerId,
        input.route.modelId,
        this.now(),
      );
      if (pricingVerificationStatus !== 'VERIFIED_ZERO_COST' && !paidExecutionApprovalMatches({
        configuration: input.configuration,
        providerId: input.route.providerId,
        modelId: input.route.modelId,
        reasoningLevel: input.configuration.reasoningLevel,
        pricing,
      })) {
        throw modelError(
          'configuration',
          'This model may incur a non-zero cost and requires explicit paid execution activation',
          false,
          { pricingVerificationStatus },
        );
      }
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
      for (let attempt = 0; attempt <= input.policy.maxRepairAttempts; attempt += 1) {
        attempts = attempt + 1;
        repairAttempts = attempt;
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
        const providerStarted = Date.now();
        providerCalls += 1;
        try {
          raw = await adapter.invoke(request);
        } catch (error) {
          providerLatencyMs += Date.now() - providerStarted;
          const safe = sanitizeModelError(error);
          if (safe.details.providerCallMade === false) providerCalls -= 1;
          providerHttpStatus = safeInteger(safe.details.httpStatus) ?? providerHttpStatus;
          if (providerHttpStatus !== undefined) diagnosticSource = 'provider_response';
          if (typeof safe.details.providerModel === 'string') providerModel = safe.details.providerModel;
          if (typeof safe.details.upstreamProvider === 'string') upstreamProvider = safe.details.upstreamProvider;
          if (isJsonObject(safe.details.routingMetadata)) routingMetadata = safe.details.routingMetadata;
          candidateCount = safeInteger(safe.details.candidateCount) ?? candidateCount;
          if (Array.isArray(safe.details.outputPartTypes)) {
            outputPartTypes = safe.details.outputPartTypes.filter((value): value is string => typeof value === 'string');
          }
          if (typeof safe.details.providerContentType === 'string') providerContentType = safe.details.providerContentType;
          if (typeof safe.details.outputMimeType === 'string') outputMimeType = safe.details.outputMimeType;
          if (typeof safe.details.finishReason === 'string') finishReason = safe.details.finishReason;
          responseCharacterLength = safeInteger(safe.details.responseCharacterLength) ?? responseCharacterLength;
          if (safe.details.truncated === true) truncated = true;
          const failureClass = structuredOutputFailureClassOf(safe);
          if (failureClass) structuredOutputFailureClasses.push(failureClass);
          throw new GraphKernelError(safe.code, safe.message, safe.recoverable, {
            ...safe.details,
            ...(reconciledCostComplete && reconciledCostTotal > BigInt(0)
              ? { reconciledCostMicros: reconciledCostTotal.toString() }
              : {}),
          });
        }
        providerLatencyMs += Date.now() - providerStarted;
        providerCompletedAt = this.now();
        providerResponses += 1;
        providerRequestId = raw.providerRequestId ?? providerRequestId;
          providerModel = raw.providerModel ?? providerModel;
        finishReason = raw.finishReason ?? finishReason;
        if (raw.diagnostics) {
          diagnosticSource = raw.diagnostics.source;
          providerHttpStatus = raw.diagnostics.httpStatus;
          candidateCount = raw.diagnostics.candidateCount;
          outputPartTypes = [...raw.diagnostics.outputPartTypes];
          providerContentType = raw.diagnostics.providerContentType;
          outputMimeType = raw.diagnostics.outputMimeType;
          responseCharacterLength = raw.diagnostics.responseCharacterLength;
          truncated = raw.diagnostics.truncated;
          upstreamProvider = raw.diagnostics.upstreamProvider ?? upstreamProvider;
          routingMetadata = raw.diagnostics.routingMetadata ?? routingMetadata;
        }
        const providerInput = tokenCount(raw.usage.inputTokens);
        const providerOutput = tokenCount(raw.usage.outputTokens);
        const providerTotal = tokenCount(raw.usage.totalTokens);
        const cachedInput = tokenCount(raw.usage.cachedInputTokens);
        const reasoningTokens = tokenCount(raw.usage.reasoningTokens);
        const inputTokens = providerInput ?? approximatePromptTokens(attemptPrompt);
        const outputTokens = providerOutput ?? approximateTokens(raw.text);
        const attemptTotalTokens = providerTotal ?? inputTokens + outputTokens;
        providerInputTokensComplete = accumulateReported(providerInput, (value) => { providerInputTokensTotal += value; }, providerInputTokensComplete);
        providerOutputTokensComplete = accumulateReported(providerOutput, (value) => { providerOutputTokensTotal += value; }, providerOutputTokensComplete);
        providerTotalTokensComplete = accumulateReported(providerTotal, (value) => { providerTotalTokensTotal += value; }, providerTotalTokensComplete);
        cachedInputTokensComplete = accumulateReported(cachedInput, (value) => { cachedInputTokensTotal += value; }, cachedInputTokensComplete);
        reasoningTokensComplete = accumulateReported(reasoningTokens, (value) => { reasoningTokensTotal += value; }, reasoningTokensComplete);
        const reportedCost = reportedMicros(raw.usage.reportedCostMicros);
        const estimatedCost = estimateCostMicros(pricing, inputTokens, outputTokens);
        if (estimatedCost !== undefined && estimatedCost > callCostLimit(input.policy)) {
          throw modelError('budget', 'Estimated provider call exceeded the configured per-call limit');
        }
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
          if (input.additionalCostLimitMicros !== undefined && reconciledCostTotal > input.additionalCostLimitMicros) {
            throw modelError('budget', 'Explicit fallback additional-cost limit was exceeded and the provider cost was recorded', false, {
              reconciledCostMicros: reconciledCostTotal.toString(),
            });
          }
        }
        const validationStarted = Date.now();
        try {
          if (raw.diagnostics?.truncated) {
            throw structuredOutputError(
              'output_truncated',
              'Model structured output was truncated at the configured output-token limit',
            );
          }
          if (raw.diagnostics?.structuredOutputFailureClass) {
            throw structuredOutputError(
              raw.diagnostics.structuredOutputFailureClass,
              raw.diagnostics.structuredOutputFailureClass === 'wrong_response_part'
                ? 'Provider returned text only in a non-output response part'
                : 'Provider response did not contain a structured output text part',
            );
          }
          const parsed = JSON.parse(raw.text) as unknown;
          const output = input.validate(parsed);
          validationLatencyMs += Date.now() - validationStarted;
          validationCompletedAt = this.now();
          const metadata: import('./types').ModelExecutionMetadata = {
            providerId: input.route.providerId,
            modelId: input.route.modelId,
            protocol: adapter.protocol,
            capability: input.policy.capability,
            graphRunId: input.runId,
            nodeId: input.nodeId,
            attempts,
            providerCalls,
            repairAttempts,
            latencyMs: Date.now() - started,
            providerLatencyMs,
            validationLatencyMs,
            inputTokens: inputTokensTotal,
            outputTokens: outputTokensTotal,
            totalTokens,
            providerInputTokens: providerInputTokensComplete ? providerInputTokensTotal : undefined,
            providerOutputTokens: providerOutputTokensComplete ? providerOutputTokensTotal : undefined,
            providerTotalTokens: providerTotalTokensComplete ? providerTotalTokensTotal : undefined,
            cachedInputTokens: cachedInputTokensComplete ? cachedInputTokensTotal : undefined,
            reasoningTokens: reasoningTokensComplete ? reasoningTokensTotal : undefined,
            estimatedCostMicros: estimatedCostComplete ? estimatedCostTotal : undefined,
            reportedCostMicros: reportedCostComplete ? reportedCostTotal : undefined,
            reconciledCostMicros: reconciledCostComplete ? reconciledCostTotal : undefined,
            pricingState: pricing.state,
            pricingSource: pricing.source,
            pricingEffectiveAt: pricing.effectiveAt,
            budgetWarning,
            outputSchemaValid: true,
            schemaValidFirstResponse: attempt === 0,
            schemaFailures,
            structuredOutputFailureClasses: [...structuredOutputFailureClasses],
            unsupportedAssertionRejections,
            evidenceReferenceValidationFailures,
            requestedReasoningLevel: input.configuration.reasoningLevel,
            effectiveReasoningLevel: level,
            reasoningPolicy: reasoningParameters,
            contextSelection: contextSelectionOf(input.prompt),
            providerRequestId,
            maximumOutputTokens: input.policy.maximumOutputTokens,
            diagnosticSource,
            providerHttpStatus,
            providerModel,
            upstreamProvider,
            routingMetadata,
            candidateCount,
            outputPartTypes: [...outputPartTypes],
            providerContentType,
            outputMimeType,
            finishReason,
            responseCharacterLength,
            truncated,
            fallbackUsed: input.fallbackUsed,
          };
          await this.recordAudit({
            id: auditId,
            runtimeInstanceId: this.runtimeInstanceId,
            tenantId: input.configuration.tenantId,
            userId: input.configuration.userId,
            profileId: input.profileId,
            graphRunId: input.runId,
            nodeId: input.nodeId,
            providerId: input.route.providerId,
            modelId: input.route.modelId,
            protocol: adapter.protocol,
            capability: input.policy.capability,
            status: 'succeeded',
            requestStartedAt,
            providerCompletedAt,
            validationCompletedAt,
            completedAt: this.now(),
            ...auditFields(metadata),
          });
          return { output, metadata };
        } catch (error) {
          validationLatencyMs += Date.now() - validationStarted;
          validationCompletedAt = this.now();
          schemaFailures += 1;
          if (error instanceof GraphKernelError && error.code === 'MODEL_UNSUPPORTED_ASSERTION') unsupportedAssertionRejections += 1;
          if (error instanceof GraphKernelError && error.code === 'MODEL_EVIDENCE_REFERENCE_REJECTED') evidenceReferenceValidationFailures += 1;
          const failureClass = structuredOutputFailureClassOf(error) ?? (error instanceof SyntaxError
            ? 'syntactically_invalid_json'
            : 'schema_violation');
          structuredOutputFailureClasses.push(failureClass);
          lastError = error instanceof GraphKernelError && structuredOutputFailureClassOf(error)
            ? error
            : failureClass === 'syntactically_invalid_json'
              ? structuredOutputError(failureClass, 'Model returned syntactically invalid JSON', true)
              : structuredOutputError(failureClass, 'Model returned JSON that violated the IMPULSO node schema', true);
        }
      }
      const failure = lastError instanceof GraphKernelError
        ? lastError
        : modelError('schema_violation', 'Model output failed after bounded repair attempts');
      throw new GraphKernelError(failure.code, failure.message, failure.recoverable, {
        ...failure.details,
        attempts,
        providerCalls,
        latencyMs: Date.now() - started,
        inputTokens: inputTokensTotal,
        outputTokens: outputTokensTotal,
        totalTokens,
        ...(estimatedCostComplete ? { estimatedCostMicros: estimatedCostTotal.toString() } : {}),
        ...(reportedCostComplete ? { reportedCostMicros: reportedCostTotal.toString() } : {}),
        ...(reconciledCostComplete ? { reconciledCostMicros: reconciledCostTotal.toString() } : {}),
        pricingState: pricing.state,
        budgetWarning,
        structuredOutputFailureClasses,
      });
    } catch (error) {
      const errorClass = auditErrorClass(error);
      await this.recordAudit({
        id: auditId,
        runtimeInstanceId: this.runtimeInstanceId,
        tenantId: input.configuration.tenantId,
        userId: input.configuration.userId,
        profileId: input.profileId,
        graphRunId: input.runId,
        nodeId: input.nodeId,
        providerId: input.route.providerId,
        modelId: input.route.modelId,
        protocol: adapter.protocol,
        capability: input.policy.capability,
        requestedReasoningLevel: input.configuration.reasoningLevel,
        effectiveReasoningLevel: level,
        reasoningPolicy: reasoningParameters,
        contextSelection: contextSelectionOf(input.prompt),
        status: errorClass === 'budget' ? 'budget_stopped' : 'failed',
        errorClass,
        attempts,
        providerCalls,
        repairAttempts,
        schemaFailures,
        structuredOutputFailureClasses: [...structuredOutputFailureClasses],
        unsupportedAssertionRejections,
        evidenceReferenceValidationFailures,
        schemaValidFirstResponse: false,
        outputSchemaValid: false,
        inputTokens: inputTokensTotal,
        outputTokens: outputTokensTotal,
        totalTokens,
        providerInputTokens: providerInputTokensComplete && providerResponses > 0 ? providerInputTokensTotal : undefined,
        providerOutputTokens: providerOutputTokensComplete && providerResponses > 0 ? providerOutputTokensTotal : undefined,
        providerTotalTokens: providerTotalTokensComplete && providerResponses > 0 ? providerTotalTokensTotal : undefined,
        cachedInputTokens: cachedInputTokensComplete && providerResponses > 0 ? cachedInputTokensTotal : undefined,
        reasoningTokens: reasoningTokensComplete && providerResponses > 0 ? reasoningTokensTotal : undefined,
        estimatedCostMicros: estimatedCostComplete && providerResponses > 0 ? estimatedCostTotal : undefined,
        reportedCostMicros: reportedCostComplete && providerResponses > 0 ? reportedCostTotal : undefined,
        reconciledCostMicros: reconciledCostComplete && providerResponses > 0 ? reconciledCostTotal : undefined,
        pricingState: pricing.state,
        pricingSource: pricing.source,
        pricingEffectiveAt: pricing.effectiveAt,
        budgetWarning,
        requestStartedAt,
        providerCompletedAt,
        validationCompletedAt,
        completedAt: this.now(),
        latencyMs: Date.now() - started,
        providerLatencyMs,
        validationLatencyMs,
        providerRequestId,
        maximumOutputTokens: input.policy.maximumOutputTokens,
        diagnosticSource,
        providerHttpStatus,
        providerModel,
        upstreamProvider,
        routingMetadata,
        candidateCount,
        outputPartTypes: [...outputPartTypes],
        providerContentType,
        outputMimeType,
        finishReason,
        responseCharacterLength,
        truncated,
        fallbackUsed: input.fallbackUsed,
      });
      throw error;
    }
  }

  private async recordAudit(record: import('./types').ModelExecutionAuditRecord): Promise<void> {
    await this.audits?.recordExecution(record);
  }

  private ensureRegistryState(configuration: ModelConfiguration): void {
    const endpoint = resolveProviderEndpoint(this.providers.getPreset(configuration.providerId), configuration.endpoint);
    this.capabilities.rehydratePersistedProbe({
      scope: configuration,
      configuration,
      endpoint,
      now: this.now(),
    });
  }

  private async preflightBudget(
    configuration: ModelConfiguration,
    policy: NodeModelPolicy,
    pricing: ModelPricing,
    prompt: import('./types').ModelPrompt,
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
    if (maximumAttemptEstimate > callCostLimit(policy)) {
      throw modelError('budget', 'Estimated provider call would exceed the configured per-call limit');
    }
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
      maximumCallCostMicros: BigInt(50_000),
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
          contextSelection: {
            policyId: 'p3-ai-001-capability-probe-v1',
            includedRecordCounts: { syntheticRecords: 1 },
            excludesOtherProfiles: true,
            excludesSecrets: true,
          },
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
        contextCompatibility: true,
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
          { name: 'contextCompatibility', passed: true, detail: 'The provider accepted the bounded synthetic context and output limit.' },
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
          contextCompatibility: false,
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
    const safeDetails: import('../graph-kernel').JsonObject = {
      errorClass: typeof error.details.errorClass === 'string' ? error.details.errorClass : 'provider',
    };
    for (const key of [
      'httpStatus', 'providerCallMade', 'structuredOutputFailureClass', 'schemaKeyword', 'schemaPath',
      'providerModel', 'candidateCount', 'outputPartTypes', 'providerContentType', 'outputMimeType',
      'finishReason', 'responseCharacterLength', 'truncated', 'upstreamProvider', 'routingMetadata',
    ]) {
      const value = error.details[key];
      if (value !== undefined) safeDetails[key] = value;
    }
    return new GraphKernelError(error.code, error.message, error.recoverable, {
      ...safeDetails,
    });
  }
  return modelError('provider', 'Model execution failed safely');
}

function structuredOutputError(
  failureClass: import('./types').StructuredOutputFailureClass,
  message: string,
  recoverable = false,
): GraphKernelError {
  const errorClass = failureClass === 'schema_violation' ? 'schema_violation' :
    failureClass === 'unsupported_schema' || failureClass === 'obsolete_request_parameter'
      ? 'unsupported_parameter'
      : 'malformed_output';
  const code = {
    syntactically_invalid_json: 'MODEL_STRUCTURED_OUTPUT_INVALID_JSON',
    schema_violation: 'MODEL_STRUCTURED_OUTPUT_SCHEMA_VIOLATION',
    wrong_response_part: 'MODEL_STRUCTURED_OUTPUT_WRONG_PART',
    output_truncated: 'MODEL_STRUCTURED_OUTPUT_TRUNCATED',
    unsupported_schema: 'MODEL_GEMINI_SCHEMA_UNSUPPORTED',
    obsolete_request_parameter: 'MODEL_GEMINI_OBSOLETE_PARAMETER',
    missing_structured_output: 'MODEL_STRUCTURED_OUTPUT_MISSING',
    other: 'MODEL_STRUCTURED_OUTPUT_OTHER',
  }[failureClass];
  return new GraphKernelError(code, message, recoverable, { errorClass, structuredOutputFailureClass: failureClass });
}

function structuredOutputFailureClassOf(error: unknown): import('./types').StructuredOutputFailureClass | undefined {
  if (!(error instanceof GraphKernelError)) return undefined;
  const value = error.details.structuredOutputFailureClass;
  if (typeof value !== 'string') return undefined;
  return [
    'syntactically_invalid_json', 'schema_violation', 'wrong_response_part', 'output_truncated',
    'unsupported_schema', 'obsolete_request_parameter', 'missing_structured_output', 'other',
  ].includes(value) ? value as import('./types').StructuredOutputFailureClass : undefined;
}

function safeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function repairPrompt(prompt: import('./types').ModelPrompt): import('./types').ModelPrompt {
  return {
    system: `${prompt.system}\nA previous output failed validation. Return one corrected JSON value matching the schema exactly.`,
    untrustedData: prompt.untrustedData,
    contextSelection: prompt.contextSelection,
  };
}

function approximateTokens(value: string): number {
  return Math.max(1, Math.ceil(value.length / 4));
}

function approximatePromptTokens(prompt: import('./types').ModelPrompt): number {
  return approximateTokens(`${prompt.system}\n${JSON.stringify(prompt.untrustedData)}`);
}

function callCostLimit(policy: NodeModelPolicy): bigint {
  return policy.maximumCallCostMicros ?? policy.maximumCostMicros;
}

function contextSelectionOf(prompt: import('./types').ModelPrompt): import('./types').ModelContextSelection {
  return prompt.contextSelection ?? {
    policyId: 'p3-ai-001-capability-probe-v1',
    includedRecordCounts: {},
    excludesOtherProfiles: true,
    excludesSecrets: true,
  };
}

function accumulateReported(
  value: number | undefined,
  accumulate: (value: number) => void,
  complete: boolean,
): boolean {
  if (value === undefined) return false;
  accumulate(value);
  return complete;
}

function auditFields(value: import('./types').ModelExecutionMetadata) {
  return {
    requestedReasoningLevel: value.requestedReasoningLevel,
    effectiveReasoningLevel: value.effectiveReasoningLevel,
    reasoningPolicy: value.reasoningPolicy,
    contextSelection: value.contextSelection,
    attempts: value.attempts,
    providerCalls: value.providerCalls,
    repairAttempts: value.repairAttempts,
    schemaFailures: value.schemaFailures,
    structuredOutputFailureClasses: [...value.structuredOutputFailureClasses],
    unsupportedAssertionRejections: value.unsupportedAssertionRejections,
    evidenceReferenceValidationFailures: value.evidenceReferenceValidationFailures,
    schemaValidFirstResponse: value.schemaValidFirstResponse,
    outputSchemaValid: value.outputSchemaValid,
    inputTokens: value.inputTokens,
    outputTokens: value.outputTokens,
    totalTokens: value.totalTokens,
    providerInputTokens: value.providerInputTokens,
    providerOutputTokens: value.providerOutputTokens,
    providerTotalTokens: value.providerTotalTokens,
    cachedInputTokens: value.cachedInputTokens,
    reasoningTokens: value.reasoningTokens,
    estimatedCostMicros: value.estimatedCostMicros,
    reportedCostMicros: value.reportedCostMicros,
    reconciledCostMicros: value.reconciledCostMicros,
    pricingState: value.pricingState,
    pricingSource: value.pricingSource,
    pricingEffectiveAt: value.pricingEffectiveAt,
    budgetWarning: value.budgetWarning,
    latencyMs: value.latencyMs,
    providerLatencyMs: value.providerLatencyMs,
    validationLatencyMs: value.validationLatencyMs,
    providerRequestId: value.providerRequestId,
    maximumOutputTokens: value.maximumOutputTokens,
    diagnosticSource: value.diagnosticSource,
    providerHttpStatus: value.providerHttpStatus,
    providerModel: value.providerModel,
    upstreamProvider: value.upstreamProvider,
    routingMetadata: value.routingMetadata,
    candidateCount: value.candidateCount,
    outputPartTypes: [...value.outputPartTypes],
    providerContentType: value.providerContentType,
    outputMimeType: value.outputMimeType,
    finishReason: value.finishReason,
    responseCharacterLength: value.responseCharacterLength,
    truncated: value.truncated,
    fallbackUsed: value.fallbackUsed,
  };
}

function auditErrorClass(error: unknown): import('./types').ModelErrorClass {
  if (error instanceof GraphKernelError) {
    if (typeof error.details.errorClass === 'string') {
      const value = error.details.errorClass;
      if ([
        'authentication', 'rate_limit', 'timeout', 'provider', 'malformed_output', 'schema_violation',
        'unsupported_parameter', 'budget', 'configuration', 'capability', 'security',
      ].includes(value)) return value as import('./types').ModelErrorClass;
    }
    if (error.code === 'SESSION_CREDENTIAL_EXPIRED' || error.code.includes('CREDENTIAL')) return 'configuration';
    if (error.code.includes('BUDGET') || error.code.includes('COST')) return 'budget';
    if (error.code.includes('CAPABILITY')) return 'capability';
    if (error.code.includes('EVIDENCE') || error.code.includes('UNSUPPORTED_ASSERTION')) return 'security';
  }
  return 'provider';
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
