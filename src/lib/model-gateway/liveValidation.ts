import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GraphKernelError } from '../graph-kernel';
import { modelConfigurationFingerprint, type ModelConfigurationService } from './configurationService';
import { syntheticLiveSmokePrompt } from './contextSelection';
import { paidExecutionApprovalMatches } from './defaultPolicy';
import { effectivePricingVerificationStatus } from './openRouter';
import type {
  CredentialScope,
  ModelCapabilityRegistry,
  ModelExecutionAuditRecord,
  ModelExecutionAuditRepository,
  ModelExecutionMetadata,
  ModelGateway,
  ModelProviderRegistry,
  NodeModelPolicy,
} from './types';

const smokeOutputSchema = z.object({ status: z.literal('ok') }).strict();

const LIVE_SMOKE_POLICY: NodeModelPolicy = {
  capability: 'answer_interpretation',
  minimumCapabilities: ['structuredJson', 'schemaCompliance', 'reasoningControls', 'contextCompatibility', 'tokenUsageReporting'],
  minimumReasoningLevel: 'economy',
  maximumCallCostMicros: BigInt(10_000),
  maximumCostMicros: BigInt(10_000),
  maximumOutputTokens: 512,
  timeoutMs: 15_000,
  schemaId: 'impulso_p3_ai_002_live_smoke_v1',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['status'],
    properties: { status: { type: 'string', enum: ['ok'] } },
  },
  maxRepairAttempts: 0,
  fallbackAllowed: false,
};

export class LiveProviderValidationService {
  constructor(
    private readonly configurations: ModelConfigurationService,
    private readonly gateway: ModelGateway,
    private readonly providers: ModelProviderRegistry,
    private readonly capabilities: ModelCapabilityRegistry,
    private readonly audits: ModelExecutionAuditRepository,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async status(scope: CredentialScope) {
    const status = await this.configurations.status(scope);
    const configuration = await this.configurations.getInternal(scope);
    const credential = configuration
      ? status.credentials.find((value) => value.id === configuration.credentialId)
      : undefined;
    const fingerprint = configuration ? modelConfigurationFingerprint(configuration) : undefined;
    const smokeCurrent = Boolean(
      configuration?.lastSuccessfulLiveSmokeAt &&
      configuration.liveSmokeFingerprint &&
      configuration.liveSmokeFingerprint === fingerprint,
    );
    const probeCurrent = configuration ? this.persistedProbeIsEligible(scope, configuration) : false;
    const missingCapabilities = !probeCurrent
      ? [...LIVE_SMOKE_POLICY.minimumCapabilities]
      : LIVE_SMOKE_POLICY.minimumCapabilities.filter((key) => (
        !configuration?.latestProbe || !capabilitySatisfied(configuration.latestProbe.capabilities[key])
      ));
    const pricingAcknowledged = configuration?.pricing.state === 'configured' || Boolean(configuration?.unknownPricingAcknowledgedAt);
    const pricingVerificationStatus = configuration
      ? effectivePricingVerificationStatus(configuration.pricing, configuration.providerId, configuration.modelId, this.now())
      : 'UNKNOWN';
    const paidExecutionActivated = Boolean(configuration && (
      pricingVerificationStatus === 'VERIFIED_ZERO_COST' || paidExecutionApprovalMatches({
        configuration,
        providerId: configuration.providerId,
        modelId: configuration.modelId,
        reasoningLevel: configuration.reasoningLevel,
        pricing: configuration.pricing,
      })
    ));
    const readyForSmoke = Boolean(
      configuration?.enabled && credential?.available && credential.verificationStatus === 'verified' &&
      probeCurrent && missingCapabilities.length === 0 && pricingAcknowledged && paidExecutionActivated &&
      !configuration.fallback.enabled,
    );
    return {
      provider: configuration?.providerId,
      model: configuration?.modelId,
      normalizedReasoningLevel: configuration?.reasoningLevel,
      credential: credential ? {
        storageMode: credential.storageMode,
        maskedSuffix: credential.maskedSuffix,
        verificationStatus: credential.verificationStatus,
        available: credential.available,
      } : undefined,
      configurationEnabled: configuration?.enabled ?? false,
      capabilityProbe: configuration?.latestProbe,
      probeCurrent,
      missingCapabilities,
      pricing: configuration ? {
        state: configuration.pricing.state,
        source: configuration.pricing.source,
        effectiveAt: configuration.pricing.effectiveAt,
        acknowledgedAt: configuration.unknownPricingAcknowledgedAt,
        verificationStatus: pricingVerificationStatus,
        zeroCostEligible: pricingVerificationStatus === 'VERIFIED_ZERO_COST',
        paidExecutionActivated,
      } : undefined,
      budgets: configuration ? {
        perCallMicros: (LIVE_SMOKE_POLICY.maximumCallCostMicros ?? LIVE_SMOKE_POLICY.maximumCostMicros).toString(),
        smokeNodeMicros: LIVE_SMOKE_POLICY.maximumCostMicros.toString(),
        perRunMicros: configuration.perRunSpendingLimitMicros.toString(),
      } : undefined,
      fallbackEnabled: configuration?.fallback.enabled ?? false,
      lastSuccessfulLiveSmokeAt: configuration?.lastSuccessfulLiveSmokeAt,
      smokeCurrent,
      readyForSmoke,
      readyForHumanAnamnesis: readyForSmoke && smokeCurrent,
      provenanceMode: configuration?.enabled ? 'real_provider' as const : 'deterministic_demo' as const,
    };
  }

  async runSyntheticSmoke(scope: CredentialScope, costAcknowledged: boolean) {
    if (!costAcknowledged) {
      throw new GraphKernelError('MODEL_LIVE_COST_ACKNOWLEDGEMENT_REQUIRED', 'Live smoke may incur provider cost and requires explicit acknowledgement');
    }
    const configuration = await this.configurations.getInternal(scope);
    if (!configuration?.enabled) {
      throw new GraphKernelError('MODEL_CONFIGURATION_REQUIRED', 'Select and enable a provider/model before live smoke');
    }
    const status = await this.status(scope);
    if (!status.credential?.available || status.credential.verificationStatus !== 'verified') {
      throw new GraphKernelError('CREDENTIAL_UNAVAILABLE', 'A verified available credential is required for live smoke');
    }
    if (!status.probeCurrent || status.missingCapabilities.length > 0) {
      throw new GraphKernelError('MODEL_CAPABILITY_REQUIREMENTS_NOT_MET', 'The current provider/model probe is not eligible for live smoke');
    }
    if (configuration.pricing.state !== 'configured' && !configuration.unknownPricingAcknowledgedAt) {
      throw new GraphKernelError('MODEL_PRICING_ACKNOWLEDGEMENT_REQUIRED', 'Unknown or stale pricing requires explicit acknowledgement');
    }
    const pricingVerificationStatus = effectivePricingVerificationStatus(
      configuration.pricing,
      configuration.providerId,
      configuration.modelId,
      this.now(),
    );
    if (pricingVerificationStatus !== 'VERIFIED_ZERO_COST' && !paidExecutionApprovalMatches({
      configuration,
      providerId: configuration.providerId,
      modelId: configuration.modelId,
      reasoningLevel: configuration.reasoningLevel,
      pricing: configuration.pricing,
    })) {
      throw new GraphKernelError(
        'MODEL_PAID_EXECUTION_OPT_IN_REQUIRED',
        'Live execution requires an exact paid-model activation unless current provider metadata verifies zero cost',
      );
    }
    if (configuration.fallback.enabled) {
      throw new GraphKernelError('MODEL_LIVE_FALLBACK_DISABLED', 'Fallback must remain disabled for the live validation smoke');
    }
    const endpoint = configuration.latestProbe?.endpoint;
    if (!endpoint) throw new GraphKernelError('MODEL_CAPABILITY_PROBE_REQUIRED', 'The current endpoint is ambiguous');
    this.providers.getPreset(configuration.providerId);
    this.capabilities.rehydratePersistedProbe({ scope, configuration, endpoint, now: this.now() });
    this.capabilities.requireEligible({
      ...scope,
      providerId: configuration.providerId,
      modelId: configuration.modelId,
      endpoint,
      requirements: LIVE_SMOKE_POLICY.minimumCapabilities,
      now: this.now(),
    });
    const fingerprint = modelConfigurationFingerprint(configuration);
    const runId = `live-smoke-${randomUUID()}`;
    const execution = await this.gateway.execute({
      configuration,
      policy: LIVE_SMOKE_POLICY,
      prompt: syntheticLiveSmokePrompt(),
      validate: (value) => smokeOutputSchema.parse(value),
      runId,
      nodeId: 'synthetic_live_smoke',
      profileId: 'synthetic-live-smoke',
    });
    await this.configurations.markLiveSmokePassed(scope, fingerprint);
    return {
      runId,
      provider: execution.metadata.providerId,
      model: execution.metadata.modelId,
      normalizedReasoningLevel: execution.metadata.requestedReasoningLevel,
      effectiveReasoningLevel: execution.metadata.effectiveReasoningLevel,
      reasoningPolicy: execution.metadata.reasoningPolicy,
      structuredOutputValid: execution.metadata.outputSchemaValid,
      tokenUsage: reportedUsage(execution.metadata),
      estimatedCostMicros: execution.metadata.estimatedCostMicros?.toString() ?? 'not_reported',
      providerReportedCostMicros: execution.metadata.reportedCostMicros?.toString() ?? 'not_reported',
      reconciledCostMicros: execution.metadata.reconciledCostMicros?.toString() ?? 'not_reported',
      latencyMs: execution.metadata.latencyMs,
      providerCalls: execution.metadata.providerCalls,
      retries: execution.metadata.repairAttempts,
      diagnostics: {
        source: execution.metadata.diagnosticSource ?? 'not_reported',
        httpStatus: execution.metadata.providerHttpStatus ?? 'not_reported',
        providerModel: execution.metadata.providerModel ?? 'not_reported',
        upstreamProvider: execution.metadata.upstreamProvider ?? 'not_reported',
        routingMetadata: execution.metadata.routingMetadata ?? {},
        candidateCount: execution.metadata.candidateCount ?? 'not_reported',
        outputPartTypes: execution.metadata.outputPartTypes,
        providerContentType: execution.metadata.providerContentType ?? 'not_reported',
        outputMimeType: execution.metadata.outputMimeType ?? 'not_reported',
        finishReason: execution.metadata.finishReason ?? 'not_reported',
        responseCharacterLength: execution.metadata.responseCharacterLength ?? 'not_reported',
        truncated: execution.metadata.truncated,
        maximumOutputTokens: execution.metadata.maximumOutputTokens,
        structuredOutputFailureClasses: execution.metadata.structuredOutputFailureClasses,
      },
      fallbackUsed: execution.metadata.fallbackUsed,
      persisted: true,
    };
  }

  async report(scope: CredentialScope, input: { graphRunId?: string; profileId?: string; nodeId?: string } = {}) {
    const calls = await this.audits.listExecutions({ scope, ...input, limit: 2_000 });
    return summarize(calls);
  }

  private persistedProbeIsEligible(scope: CredentialScope, configuration: import('./types').ModelConfiguration): boolean {
    try {
      const preset = this.providers.getPreset(configuration.providerId);
      const endpoint = configuration.latestProbe?.endpoint ?? configuration.endpoint ?? preset.baseUrl;
      if (!endpoint) return false;
      this.capabilities.rehydratePersistedProbe({ scope, configuration, endpoint, now: this.now() });
      this.capabilities.requireEligible({
        ...scope,
        providerId: configuration.providerId,
        modelId: configuration.modelId,
        endpoint,
        requirements: LIVE_SMOKE_POLICY.minimumCapabilities,
        now: this.now(),
      });
      return true;
    } catch {
      return false;
    }
  }
}

function summarize(calls: ModelExecutionAuditRecord[]) {
  const successful = calls.filter((value) => value.status === 'succeeded');
  const failed = calls.filter((value) => value.status !== 'succeeded');
  const latencies = calls.map((value) => value.latencyMs).sort((a, b) => a - b);
  const providers = [...new Set(calls.map((value) => value.providerId))];
  const models = [...new Set(calls.map((value) => value.modelId))];
  const reasoningLevels = [...new Set(calls.map((value) => value.requestedReasoningLevel))];
  const providerCalls = calls.reduce((total, value) => total + (value.providerCalls ?? value.attempts), 0);
  const structuredOutputFailures = calls.flatMap((value) => value.structuredOutputFailureClasses ?? []);
  return {
    provider: providers.length === 1 ? providers[0] : providers,
    model: models.length === 1 ? models[0] : models,
    normalizedReasoningLevel: reasoningLevels.length === 1 ? reasoningLevels[0] : reasoningLevels,
    successfulGatewayExecutions: successful.length,
    failedGatewayExecutions: failed.length,
    providerCalls,
    retries: sum(calls, 'repairAttempts'),
    schemaValidFirstResponses: calls.filter((value) => value.schemaValidFirstResponse).length,
    repairAttempts: sum(calls, 'repairAttempts'),
    schemaFailures: sum(calls, 'schemaFailures'),
    structuredOutputFailures: Object.fromEntries(
      [...new Set(structuredOutputFailures)].map((failureClass) => [
        failureClass,
        structuredOutputFailures.filter((value) => value === failureClass).length,
      ]),
    ),
    truncatedExecutions: calls.filter((value) => value.truncated).length,
    safeProviderDiagnostics: calls.map((value) => ({
      graphRunId: value.graphRunId,
      status: value.status,
      source: value.diagnosticSource ?? 'not_reported',
      httpStatus: value.providerHttpStatus ?? 'not_reported',
      configuredModel: value.modelId,
      providerModel: value.providerModel ?? 'not_reported',
      upstreamProvider: value.upstreamProvider ?? 'not_reported',
      routingMetadata: value.routingMetadata ?? {},
      candidateCount: value.candidateCount ?? 'not_reported',
      outputPartTypes: value.outputPartTypes ?? [],
      providerContentType: value.providerContentType ?? 'not_reported',
      outputMimeType: value.outputMimeType ?? 'not_reported',
      finishReason: value.finishReason ?? 'not_reported',
      responseCharacterLength: value.responseCharacterLength ?? 'not_reported',
      maximumOutputTokens: value.maximumOutputTokens ?? 'not_reported',
      truncated: value.truncated ?? false,
      structuredOutputFailureClasses: value.structuredOutputFailureClasses ?? [],
      providerCalls: value.providerCalls ?? value.attempts,
      repairAttempts: value.repairAttempts,
    })),
    unsupportedAssertionRejections: sum(calls, 'unsupportedAssertionRejections'),
    evidenceReferenceValidationFailures: sum(calls, 'evidenceReferenceValidationFailures'),
    fallbackCalls: calls.filter((value) => value.fallbackUsed).length,
    tokenUsage: {
      input: reportedTotal(calls, 'providerInputTokens'),
      output: reportedTotal(calls, 'providerOutputTokens'),
      total: reportedTotal(calls, 'providerTotalTokens'),
      cachedInput: reportedTotal(calls, 'cachedInputTokens'),
      reasoning: reportedTotal(calls, 'reasoningTokens'),
      localAccountingTotal: calls.reduce((total, value) => total + value.totalTokens, 0),
    },
    costMicros: {
      estimated: bigintTotal(calls, 'estimatedCostMicros'),
      providerReported: bigintTotal(calls, 'reportedCostMicros'),
      reconciled: bigintTotal(calls, 'reconciledCostMicros'),
    },
    latencyMs: {
      total: latencies.reduce((total, value) => total + value, 0),
      minimum: latencies[0] ?? 0,
      median: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      maximum: latencies.at(-1) ?? 0,
      providerTotal: calls.reduce((total, value) => total + value.providerLatencyMs, 0),
      validationTotal: calls.reduce((total, value) => total + value.validationLatencyMs, 0),
    },
    runtimeInstances: [...new Set(calls.map((value) => value.runtimeInstanceId))].length,
    restartObserved: new Set(calls.map((value) => value.runtimeInstanceId)).size > 1,
    realProviderProvenance: providerCalls > 0,
    pricingStates: [...new Set(calls.map((value) => value.pricingState))],
  };
}

function reportedUsage(value: ModelExecutionMetadata) {
  return {
    input: value.providerInputTokens ?? 'not_reported',
    output: value.providerOutputTokens ?? 'not_reported',
    total: value.providerTotalTokens ?? 'not_reported',
    cachedInput: value.cachedInputTokens ?? 'not_reported',
    reasoning: value.reasoningTokens ?? 'not_reported',
  };
}

function reportedTotal(
  values: ModelExecutionAuditRecord[],
  key: 'providerInputTokens' | 'providerOutputTokens' | 'providerTotalTokens' | 'cachedInputTokens' | 'reasoningTokens',
) {
  const reported = values.filter((value) => value[key] !== undefined);
  return {
    value: reported.reduce((total, value) => total + (value[key] ?? 0), 0),
    reporting: reported.length === 0 ? 'not_reported' : reported.length === values.length ? 'complete' : 'partial',
    missingExecutions: values.length - reported.length,
  };
}

function bigintTotal(
  values: ModelExecutionAuditRecord[],
  key: 'estimatedCostMicros' | 'reportedCostMicros' | 'reconciledCostMicros',
) {
  const reported = values.filter((value) => value[key] !== undefined);
  return {
    value: reported.reduce((total, value) => total + (value[key] ?? BigInt(0)), BigInt(0)).toString(),
    reporting: reported.length === 0 ? 'not_reported' : reported.length === values.length ? 'complete' : 'partial',
    missingExecutions: values.length - reported.length,
  };
}

function sum(values: ModelExecutionAuditRecord[], key: 'attempts' | 'repairAttempts' | 'schemaFailures' | 'unsupportedAssertionRejections' | 'evidenceReferenceValidationFailures') {
  return values.reduce((total, value) => total + value[key], 0);
}

function percentile(values: number[], percentileValue: number): number {
  if (values.length === 0) return 0;
  return values[Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * percentileValue) - 1))] ?? 0;
}

function capabilitySatisfied(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  return Array.isArray(value) && value.length > 0;
}

export { LIVE_SMOKE_POLICY };
