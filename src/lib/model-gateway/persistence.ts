import { GraphKernelError, cloneJson, isJsonObject } from '../graph-kernel';
import type { PostgresTransactionProvider } from '../profile-anamnesis/postgresDocumentStore';
import {
  catalogSnapshotFromJson,
  cloneCatalogSnapshot,
  type ModelCatalogRepository,
  type OpenRouterCatalogSnapshot,
} from './catalog';
import {
  cloneRouteObservation,
  routeObservationFromJson,
  type RequestShapeEndpointObservation,
  type RequestShapeRouteObservationRepository,
} from './requestShapePricing';
import type {
  CapabilityProbeResult,
  CredentialRecord,
  CredentialRepository,
  CredentialScope,
  CredentialVerificationStatus,
  ExplicitFallbackPolicy,
  ModelConfiguration,
  ModelConfigurationRepository,
  ModelExecutionAuditRecord,
  ModelExecutionAuditRepository,
  ModelProviderId,
  ModelUsageRepository,
  ReasoningLevel,
} from './types';

export class InMemoryModelGatewayRepository implements
  CredentialRepository,
  ModelConfigurationRepository,
  ModelUsageRepository,
  ModelExecutionAuditRepository,
  ModelCatalogRepository,
  RequestShapeRouteObservationRepository {
  private readonly credentials = new Map<string, CredentialRecord>();
  private readonly configurations = new Map<string, ModelConfiguration>();
  private readonly runUsage = new Map<string, bigint>();
  private readonly nodeUsage = new Map<string, bigint>();
  private readonly audits = new Map<string, ModelExecutionAuditRecord>();
  private readonly catalogs = new Map<string, OpenRouterCatalogSnapshot>();
  private readonly routeObservations = new Map<string, RequestShapeEndpointObservation>();

  async save(value: CredentialRecord | ModelConfiguration): Promise<CredentialRecord & ModelConfiguration> {
    if ('id' in value) {
      this.credentials.set(credentialKey(value, value.id), cloneCredential(value));
      return cloneCredential(value) as CredentialRecord & ModelConfiguration;
    }
    this.configurations.set(scopeKey(value), cloneConfiguration(value));
    return cloneConfiguration(value) as CredentialRecord & ModelConfiguration;
  }

  async get(scope: CredentialScope, credentialId?: string): Promise<(CredentialRecord & ModelConfiguration) | undefined> {
    if (credentialId !== undefined) {
      const value = this.credentials.get(credentialKey(scope, credentialId));
      return value ? cloneCredential(value) as CredentialRecord & ModelConfiguration : undefined;
    }
    const value = this.configurations.get(scopeKey(scope));
    return value ? cloneConfiguration(value) as CredentialRecord & ModelConfiguration : undefined;
  }

  async list(scope: CredentialScope): Promise<CredentialRecord[]> {
    return [...this.credentials.values()]
      .filter((value) => value.tenantId === scope.tenantId && value.userId === scope.userId && !value.deletedAt)
      .map(cloneCredential);
  }

  async delete(scope: CredentialScope, credentialIdOrUndefined?: string, deletedAt?: string): Promise<void> {
    if (credentialIdOrUndefined === undefined) {
      this.configurations.delete(scopeKey(scope));
      return;
    }
    const key = credentialKey(scope, credentialIdOrUndefined);
    const value = this.credentials.get(key);
    if (!value) return;
    this.credentials.set(key, {
      ...value,
      ciphertext: undefined,
      encryption: undefined,
      verificationStatus: 'deleted',
      deletedAt,
      updatedAt: deletedAt ?? value.updatedAt,
    });
  }

  async updateVerification(
    scope: CredentialScope,
    credentialId: string,
    verificationStatus: CredentialVerificationStatus,
    updatedAt: string,
  ): Promise<void> {
    const key = credentialKey(scope, credentialId);
    const value = this.credentials.get(key);
    if (!value || value.deletedAt) throw new GraphKernelError('CREDENTIAL_NOT_FOUND', 'Credential was not found');
    this.credentials.set(key, { ...value, verificationStatus, updatedAt });
  }

  async reserve(input: {
    scope: CredentialScope;
    runId: string;
    nodeId: string;
    amountMicros: bigint;
    runLimitMicros: bigint;
    nodeLimitMicros: bigint;
    warningThresholdBps: number;
    now: string;
  }): Promise<{ spentMicros: bigint; warning: boolean; stopped: boolean }> {
    const runKey = usageKey(input.scope, input.runId);
    const nodeKey = `${runKey}:${input.nodeId}`;
    const runNext = (this.runUsage.get(runKey) ?? BigInt(0)) + input.amountMicros;
    const nodeNext = (this.nodeUsage.get(nodeKey) ?? BigInt(0)) + input.amountMicros;
    const stopped = runNext > input.runLimitMicros || nodeNext > input.nodeLimitMicros;
    this.runUsage.set(runKey, runNext);
    this.nodeUsage.set(nodeKey, nodeNext);
    return {
      spentMicros: runNext,
      warning: runNext * BigInt(10_000) >= input.runLimitMicros * BigInt(input.warningThresholdBps),
      stopped,
    };
  }

  async spent(scope: CredentialScope, runId: string): Promise<bigint> {
    return this.runUsage.get(usageKey(scope, runId)) ?? BigInt(0);
  }

  async recordExecution(record: ModelExecutionAuditRecord): Promise<void> {
    if (!this.audits.has(record.id)) this.audits.set(record.id, cloneAudit(record));
  }

  async listExecutions(input: {
    scope: CredentialScope;
    graphRunId?: string;
    profileId?: string;
    nodeId?: string;
    limit?: number;
  }): Promise<ModelExecutionAuditRecord[]> {
    return [...this.audits.values()]
      .filter((value) => value.tenantId === input.scope.tenantId && value.userId === input.scope.userId)
      .filter((value) => !input.graphRunId || value.graphRunId === input.graphRunId)
      .filter((value) => !input.profileId || value.profileId === input.profileId)
      .filter((value) => !input.nodeId || value.nodeId === input.nodeId)
      .sort((left, right) => left.requestStartedAt.localeCompare(right.requestStartedAt) || left.id.localeCompare(right.id))
      .slice(-(input.limit ?? 500))
      .map(cloneAudit);
  }

  async saveCatalogSnapshot(scope: CredentialScope, snapshot: OpenRouterCatalogSnapshot): Promise<void> {
    this.catalogs.set(`${scopeKey(scope)}:${snapshot.providerId}`, cloneCatalogSnapshot(snapshot));
  }

  async getCatalogSnapshot(
    scope: CredentialScope,
    providerId: 'openrouter',
  ): Promise<OpenRouterCatalogSnapshot | undefined> {
    const value = this.catalogs.get(`${scopeKey(scope)}:${providerId}`);
    return value ? cloneCatalogSnapshot(value) : undefined;
  }

  async saveRouteObservation(observation: RequestShapeEndpointObservation): Promise<void> {
    this.routeObservations.set(
      routeObservationKey(observation, observation.requestedModelId, observation.requestShape.id),
      cloneRouteObservation(observation),
    );
  }

  async getLatestRouteObservation(input: CredentialScope & {
    providerId: 'openrouter';
    modelId: string;
    requestShapeId: RequestShapeEndpointObservation['requestShape']['id'];
  }): Promise<RequestShapeEndpointObservation | undefined> {
    const value = this.routeObservations.get(routeObservationKey(input, input.modelId, input.requestShapeId));
    return value ? cloneRouteObservation(value) : undefined;
  }
}

interface CredentialRow {
  tenant_id: string;
  user_id: string;
  credential_id: string;
  provider_id: string;
  storage_mode: string;
  masked_key_suffix: string;
  ciphertext: string | null;
  encryption_metadata: unknown;
  verification_status: string;
  created_at: Date | string;
  updated_at: Date | string;
  deleted_at: Date | string | null;
}

interface ConfigurationRow {
  tenant_id: string;
  user_id: string;
  provider_id: string;
  credential_id: string;
  endpoint: string | null;
  model_id: string;
  reasoning_level: string;
  per_run_spending_limit_micros: string | number;
  warning_threshold_bps: number;
  pricing_json: unknown;
  enabled: boolean;
  fallback_json: unknown;
  latest_probe_json: unknown;
  last_successful_test_at: Date | string | null;
  unknown_pricing_acknowledged_at: Date | string | null;
  paid_execution_approval_json: unknown;
  last_successful_live_smoke_at: Date | string | null;
  live_smoke_fingerprint: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ModelExecutionAuditRow {
  execution_id: string;
  runtime_instance_id: string;
  tenant_id: string;
  user_id: string;
  profile_id: string;
  graph_run_id: string;
  node_id: string;
  provider_id: string;
  model_id: string;
  protocol: string;
  capability: string;
  requested_reasoning_level: string;
  effective_reasoning_level: string;
  reasoning_policy_json: unknown;
  context_selection_json: unknown;
  status: string;
  error_class: string | null;
  attempts: number;
  repair_attempts: number;
  schema_failures: number;
  unsupported_assertion_rejections: number;
  evidence_reference_validation_failures: number;
  schema_valid_first_response: boolean;
  output_schema_valid: boolean;
  accounting_input_tokens: number;
  accounting_output_tokens: number;
  accounting_total_tokens: number;
  provider_input_tokens: number | null;
  provider_output_tokens: number | null;
  provider_total_tokens: number | null;
  cached_input_tokens: number | null;
  reasoning_tokens: number | null;
  estimated_cost_micros: string | null;
  reported_cost_micros: string | null;
  reconciled_cost_micros: string | null;
  pricing_state: string;
  pricing_source: string | null;
  pricing_effective_at: Date | string | null;
  budget_warning: boolean;
  request_started_at: Date | string;
  provider_completed_at: Date | string | null;
  validation_completed_at: Date | string | null;
  completed_at: Date | string;
  latency_ms: number;
  provider_latency_ms: number;
  validation_latency_ms: number;
  provider_request_id: string | null;
  fallback_used: boolean;
  provider_calls: number;
  maximum_output_tokens: number | null;
  structured_output_failure_classes_json: unknown;
  diagnostic_source: string | null;
  provider_http_status: number | null;
  provider_model: string | null;
  upstream_provider: string | null;
  routing_metadata_json: unknown;
  candidate_count: number | null;
  output_part_types_json: unknown;
  provider_content_type: string | null;
  output_mime_type: string | null;
  finish_reason: string | null;
  response_character_length: number | null;
  truncated: boolean;
}

interface ModelCatalogSnapshotRow {
  catalog_json: unknown;
}

interface ModelRouteObservationRow {
  observation_json: unknown;
}

export class PostgresModelGatewayRepository implements
  CredentialRepository,
  ModelConfigurationRepository,
  ModelUsageRepository,
  ModelExecutionAuditRepository,
  ModelCatalogRepository,
  RequestShapeRouteObservationRepository {
  constructor(private readonly database: PostgresTransactionProvider) {}

  async save(value: CredentialRecord | ModelConfiguration): Promise<CredentialRecord & ModelConfiguration> {
    if ('id' in value) return this.saveCredential(value) as Promise<CredentialRecord & ModelConfiguration>;
    return this.saveConfiguration(value) as Promise<CredentialRecord & ModelConfiguration>;
  }

  async get(scope: CredentialScope, credentialId?: string): Promise<(CredentialRecord & ModelConfiguration) | undefined> {
    if (credentialId !== undefined) {
      const result = await this.database.query<CredentialRow>(
        `SELECT * FROM model_credentials WHERE tenant_id=$1 AND user_id=$2 AND credential_id=$3`,
        [scope.tenantId, scope.userId, credentialId],
      );
      return result.rows[0] ? credentialFromRow(result.rows[0]) as CredentialRecord & ModelConfiguration : undefined;
    }
    const result = await this.database.query<ConfigurationRow>(
      `SELECT * FROM model_configurations WHERE tenant_id=$1 AND user_id=$2`,
      [scope.tenantId, scope.userId],
    );
    return result.rows[0] ? configurationFromRow(result.rows[0]) as CredentialRecord & ModelConfiguration : undefined;
  }

  async list(scope: CredentialScope): Promise<CredentialRecord[]> {
    const result = await this.database.query<CredentialRow>(
      `SELECT * FROM model_credentials WHERE tenant_id=$1 AND user_id=$2 AND deleted_at IS NULL ORDER BY created_at, credential_id`,
      [scope.tenantId, scope.userId],
    );
    return result.rows.map(credentialFromRow);
  }

  async delete(scope: CredentialScope, credentialId?: string, deletedAt?: string): Promise<void> {
    if (credentialId === undefined) {
      await this.database.query(`DELETE FROM model_configurations WHERE tenant_id=$1 AND user_id=$2`, [scope.tenantId, scope.userId]);
      return;
    }
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `DELETE FROM model_configurations WHERE tenant_id=$1 AND user_id=$2 AND credential_id=$3`,
        [scope.tenantId, scope.userId, credentialId],
      );
      await transaction.query(
        `UPDATE model_credentials SET ciphertext=NULL, encryption_metadata=NULL, verification_status='deleted', deleted_at=$4::timestamptz, updated_at=$4::timestamptz
         WHERE tenant_id=$1 AND user_id=$2 AND credential_id=$3`,
        [scope.tenantId, scope.userId, credentialId, deletedAt],
      );
    });
  }

  async updateVerification(
    scope: CredentialScope,
    credentialId: string,
    verificationStatus: CredentialVerificationStatus,
    updatedAt: string,
  ): Promise<void> {
    const result = await this.database.query(
      `UPDATE model_credentials SET verification_status=$4, updated_at=$5::timestamptz
       WHERE tenant_id=$1 AND user_id=$2 AND credential_id=$3 AND deleted_at IS NULL`,
      [scope.tenantId, scope.userId, credentialId, verificationStatus, updatedAt],
    );
    if (result.rowCount !== 1) throw new GraphKernelError('CREDENTIAL_NOT_FOUND', 'Credential was not found');
  }

  async reserve(input: {
    scope: CredentialScope;
    runId: string;
    nodeId: string;
    amountMicros: bigint;
    runLimitMicros: bigint;
    nodeLimitMicros: bigint;
    warningThresholdBps: number;
    now: string;
  }): Promise<{ spentMicros: bigint; warning: boolean; stopped: boolean }> {
    return this.database.transaction(async (transaction) => {
      await transaction.query(
        `INSERT INTO model_run_usage (tenant_id,user_id,graph_run_id,spent_micros,updated_at)
         VALUES ($1,$2,$3,0,$4::timestamptz) ON CONFLICT DO NOTHING`,
        [input.scope.tenantId, input.scope.userId, input.runId, input.now],
      );
      await transaction.query(
        `INSERT INTO model_node_usage (tenant_id,user_id,graph_run_id,node_id,spent_micros,updated_at)
         VALUES ($1,$2,$3,$4,0,$5::timestamptz) ON CONFLICT DO NOTHING`,
        [input.scope.tenantId, input.scope.userId, input.runId, input.nodeId, input.now],
      );
      const run = await transaction.query<{ spent_micros: string }>(
        `SELECT spent_micros FROM model_run_usage WHERE tenant_id=$1 AND user_id=$2 AND graph_run_id=$3 FOR UPDATE`,
        [input.scope.tenantId, input.scope.userId, input.runId],
      );
      const node = await transaction.query<{ spent_micros: string }>(
        `SELECT spent_micros FROM model_node_usage WHERE tenant_id=$1 AND user_id=$2 AND graph_run_id=$3 AND node_id=$4 FOR UPDATE`,
        [input.scope.tenantId, input.scope.userId, input.runId, input.nodeId],
      );
      const runNext = BigInt(run.rows[0]?.spent_micros ?? '0') + input.amountMicros;
      const nodeNext = BigInt(node.rows[0]?.spent_micros ?? '0') + input.amountMicros;
      const stopped = runNext > input.runLimitMicros || nodeNext > input.nodeLimitMicros;
      await transaction.query(
        `UPDATE model_run_usage SET spent_micros=$4::numeric,updated_at=$5::timestamptz WHERE tenant_id=$1 AND user_id=$2 AND graph_run_id=$3`,
        [input.scope.tenantId, input.scope.userId, input.runId, runNext.toString(), input.now],
      );
      await transaction.query(
        `UPDATE model_node_usage SET spent_micros=$5::numeric,updated_at=$6::timestamptz WHERE tenant_id=$1 AND user_id=$2 AND graph_run_id=$3 AND node_id=$4`,
        [input.scope.tenantId, input.scope.userId, input.runId, input.nodeId, nodeNext.toString(), input.now],
      );
      return {
        spentMicros: runNext,
        warning: runNext * BigInt(10_000) >= input.runLimitMicros * BigInt(input.warningThresholdBps),
        stopped,
      };
    });
  }

  async spent(scope: CredentialScope, runId: string): Promise<bigint> {
    const result = await this.database.query<{ spent_micros: string }>(
      `SELECT spent_micros FROM model_run_usage WHERE tenant_id=$1 AND user_id=$2 AND graph_run_id=$3`,
      [scope.tenantId, scope.userId, runId],
    );
    return BigInt(result.rows[0]?.spent_micros ?? '0');
  }

  async recordExecution(value: ModelExecutionAuditRecord): Promise<void> {
    await this.database.query(
      `INSERT INTO model_execution_audits (
        execution_id,runtime_instance_id,tenant_id,user_id,profile_id,graph_run_id,node_id,
        provider_id,model_id,protocol,capability,requested_reasoning_level,effective_reasoning_level,
        reasoning_policy_json,context_selection_json,status,error_class,attempts,repair_attempts,
        schema_failures,unsupported_assertion_rejections,evidence_reference_validation_failures,
        schema_valid_first_response,output_schema_valid,accounting_input_tokens,accounting_output_tokens,
        accounting_total_tokens,provider_input_tokens,provider_output_tokens,provider_total_tokens,
        cached_input_tokens,reasoning_tokens,estimated_cost_micros,reported_cost_micros,reconciled_cost_micros,
        pricing_state,pricing_source,pricing_effective_at,budget_warning,request_started_at,provider_completed_at,
        validation_completed_at,completed_at,latency_ms,provider_latency_ms,validation_latency_ms,
        provider_request_id,fallback_used,provider_calls,maximum_output_tokens,
        structured_output_failure_classes_json,diagnostic_source,provider_http_status,provider_model,
        candidate_count,output_part_types_json,provider_content_type,output_mime_type,finish_reason,
        response_character_length,truncated,upstream_provider,routing_metadata_json
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16,$17,$18,$19,$20,$21,$22,
        $23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33::numeric,$34::numeric,$35::numeric,$36,$37,$38::timestamptz,
        $39,$40::timestamptz,$41::timestamptz,$42::timestamptz,$43::timestamptz,$44,$45,$46,$47,$48,
        $49,$50,$51::jsonb,$52,$53,$54,$55,$56::jsonb,$57,$58,$59,$60,$61,$62,$63::jsonb
      ) ON CONFLICT (execution_id) DO NOTHING`,
      [
        value.id, value.runtimeInstanceId, value.tenantId, value.userId, value.profileId,
        value.graphRunId, value.nodeId, value.providerId, value.modelId, value.protocol, value.capability,
        value.requestedReasoningLevel, value.effectiveReasoningLevel, JSON.stringify(value.reasoningPolicy),
        JSON.stringify(value.contextSelection), value.status, value.errorClass ?? null, value.attempts,
        value.repairAttempts, value.schemaFailures, value.unsupportedAssertionRejections,
        value.evidenceReferenceValidationFailures, value.schemaValidFirstResponse, value.outputSchemaValid,
        value.inputTokens, value.outputTokens, value.totalTokens, value.providerInputTokens ?? null,
        value.providerOutputTokens ?? null, value.providerTotalTokens ?? null, value.cachedInputTokens ?? null,
        value.reasoningTokens ?? null, value.estimatedCostMicros?.toString() ?? null,
        value.reportedCostMicros?.toString() ?? null, value.reconciledCostMicros?.toString() ?? null,
        value.pricingState, value.pricingSource ?? null, value.pricingEffectiveAt ?? null, value.budgetWarning,
        value.requestStartedAt, value.providerCompletedAt ?? null, value.validationCompletedAt ?? null,
        value.completedAt, value.latencyMs, value.providerLatencyMs, value.validationLatencyMs,
        value.providerRequestId ?? null, value.fallbackUsed, value.providerCalls ?? value.attempts,
        value.maximumOutputTokens ?? null, JSON.stringify(value.structuredOutputFailureClasses ?? []),
        value.diagnosticSource ?? null, value.providerHttpStatus ?? null, value.providerModel ?? null,
        value.candidateCount ?? null, JSON.stringify(value.outputPartTypes ?? []),
        value.providerContentType ?? null, value.outputMimeType ?? null, value.finishReason ?? null,
        value.responseCharacterLength ?? null, value.truncated ?? false, value.upstreamProvider ?? null,
        value.routingMetadata ? JSON.stringify(value.routingMetadata) : null,
      ],
    );
  }

  async listExecutions(input: {
    scope: CredentialScope;
    graphRunId?: string;
    profileId?: string;
    nodeId?: string;
    limit?: number;
  }): Promise<ModelExecutionAuditRecord[]> {
    const limit = input.limit ?? 500;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 2_000) {
      throw new GraphKernelError('INVALID_MODEL_AUDIT_QUERY', 'Execution audit query limit is invalid');
    }
    const result = await this.database.query<ModelExecutionAuditRow>(
      `SELECT * FROM model_execution_audits
       WHERE tenant_id=$1 AND user_id=$2
         AND ($3::text IS NULL OR graph_run_id=$3)
         AND ($4::text IS NULL OR profile_id=$4)
         AND ($5::text IS NULL OR node_id=$5)
       ORDER BY request_started_at, execution_id
       LIMIT $6`,
      [input.scope.tenantId, input.scope.userId, input.graphRunId ?? null, input.profileId ?? null, input.nodeId ?? null, limit],
    );
    return result.rows.map(auditFromRow);
  }

  async saveCatalogSnapshot(scope: CredentialScope, snapshot: OpenRouterCatalogSnapshot): Promise<void> {
    await this.database.query(
      `INSERT INTO model_catalog_snapshots (
        tenant_id,user_id,provider_id,source,fetched_at,expires_at,http_status,catalog_json,updated_at
      ) VALUES ($1,$2,$3,$4,$5::timestamptz,$6::timestamptz,$7,$8::jsonb,$9::timestamptz)
      ON CONFLICT (tenant_id,user_id,provider_id) DO UPDATE SET
        source=EXCLUDED.source,fetched_at=EXCLUDED.fetched_at,expires_at=EXCLUDED.expires_at,
        http_status=EXCLUDED.http_status,catalog_json=EXCLUDED.catalog_json,updated_at=EXCLUDED.updated_at`,
      [
        scope.tenantId, scope.userId, snapshot.providerId, snapshot.source, snapshot.fetchedAt,
        snapshot.expiresAt, snapshot.httpStatus, JSON.stringify(snapshot), snapshot.fetchedAt,
      ],
    );
  }

  async getCatalogSnapshot(
    scope: CredentialScope,
    providerId: 'openrouter',
  ): Promise<OpenRouterCatalogSnapshot | undefined> {
    const result = await this.database.query<ModelCatalogSnapshotRow>(
      `SELECT catalog_json FROM model_catalog_snapshots
       WHERE tenant_id=$1 AND user_id=$2 AND provider_id=$3`,
      [scope.tenantId, scope.userId, providerId],
    );
    return result.rows[0] ? catalogSnapshotFromJson(result.rows[0].catalog_json) : undefined;
  }

  async saveRouteObservation(observation: RequestShapeEndpointObservation): Promise<void> {
    const safeObservation = cloneRouteObservation(observation);
    await this.database.query(
      `INSERT INTO model_route_metadata_observations (
        tenant_id,user_id,provider_id,model_id,request_shape_id,observed_at,source,observation_json,created_at
      ) VALUES ($1,$2,$3,$4,$5,$6::timestamptz,$7,$8::jsonb,$6::timestamptz)
      ON CONFLICT (tenant_id,user_id,provider_id,model_id,request_shape_id,observed_at) DO UPDATE SET
        source=EXCLUDED.source,observation_json=EXCLUDED.observation_json`,
      [
        observation.tenantId, observation.userId, observation.providerId, observation.requestedModelId,
        observation.requestShape.id, observation.observedAt, observation.source, JSON.stringify(safeObservation),
      ],
    );
  }

  async getLatestRouteObservation(input: CredentialScope & {
    providerId: 'openrouter';
    modelId: string;
    requestShapeId: RequestShapeEndpointObservation['requestShape']['id'];
  }): Promise<RequestShapeEndpointObservation | undefined> {
    const result = await this.database.query<ModelRouteObservationRow>(
      `SELECT observation_json FROM model_route_metadata_observations
       WHERE tenant_id=$1 AND user_id=$2 AND provider_id=$3 AND model_id=$4 AND request_shape_id=$5
       ORDER BY observed_at DESC LIMIT 1`,
      [input.tenantId, input.userId, input.providerId, input.modelId, input.requestShapeId],
    );
    return result.rows[0] ? routeObservationFromJson(result.rows[0].observation_json) : undefined;
  }

  private async saveCredential(value: CredentialRecord): Promise<CredentialRecord> {
    await this.database.query(
      `INSERT INTO model_credentials (
        tenant_id,user_id,credential_id,provider_id,storage_mode,masked_key_suffix,ciphertext,encryption_metadata,
        verification_status,created_at,updated_at,deleted_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::timestamptz,$11::timestamptz,$12::timestamptz)
      ON CONFLICT (tenant_id,user_id,credential_id) DO UPDATE SET
        provider_id=EXCLUDED.provider_id,storage_mode=EXCLUDED.storage_mode,masked_key_suffix=EXCLUDED.masked_key_suffix,
        ciphertext=EXCLUDED.ciphertext,encryption_metadata=EXCLUDED.encryption_metadata,
        verification_status=EXCLUDED.verification_status,updated_at=EXCLUDED.updated_at,deleted_at=EXCLUDED.deleted_at`,
      [
        value.tenantId, value.userId, value.id, value.providerId, value.storageMode, value.maskedSuffix,
        value.ciphertext ?? null, value.encryption ? JSON.stringify(value.encryption) : null,
        value.verificationStatus, value.createdAt, value.updatedAt, value.deletedAt ?? null,
      ],
    );
    return cloneCredential(value);
  }

  private async saveConfiguration(value: ModelConfiguration): Promise<ModelConfiguration> {
    await this.database.query(
      `INSERT INTO model_configurations (
        tenant_id,user_id,provider_id,credential_id,endpoint,model_id,reasoning_level,per_run_spending_limit_micros,
        warning_threshold_bps,pricing_json,enabled,fallback_json,latest_probe_json,last_successful_test_at,
        unknown_pricing_acknowledged_at,paid_execution_approval_json,last_successful_live_smoke_at,
        live_smoke_fingerprint,created_at,updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9,$10::jsonb,$11,$12::jsonb,$13::jsonb,$14::timestamptz,
        $15::timestamptz,$16::jsonb,$17::timestamptz,$18,$19::timestamptz,$20::timestamptz)
      ON CONFLICT (tenant_id,user_id) DO UPDATE SET
        provider_id=EXCLUDED.provider_id,credential_id=EXCLUDED.credential_id,endpoint=EXCLUDED.endpoint,model_id=EXCLUDED.model_id,
        reasoning_level=EXCLUDED.reasoning_level,per_run_spending_limit_micros=EXCLUDED.per_run_spending_limit_micros,
        warning_threshold_bps=EXCLUDED.warning_threshold_bps,pricing_json=EXCLUDED.pricing_json,enabled=EXCLUDED.enabled,fallback_json=EXCLUDED.fallback_json,
        latest_probe_json=EXCLUDED.latest_probe_json,last_successful_test_at=EXCLUDED.last_successful_test_at,
        unknown_pricing_acknowledged_at=EXCLUDED.unknown_pricing_acknowledged_at,
        paid_execution_approval_json=EXCLUDED.paid_execution_approval_json,
        last_successful_live_smoke_at=EXCLUDED.last_successful_live_smoke_at,
        live_smoke_fingerprint=EXCLUDED.live_smoke_fingerprint,updated_at=EXCLUDED.updated_at`,
      [
        value.tenantId, value.userId, value.providerId, value.credentialId, value.endpoint ?? null, value.modelId,
        value.reasoningLevel, value.perRunSpendingLimitMicros.toString(), value.warningThresholdBps,
        JSON.stringify(pricingToJson(value.pricing)), value.enabled,
        JSON.stringify(fallbackToJson(value.fallback)), value.latestProbe ? JSON.stringify(value.latestProbe) : null,
        value.lastSuccessfulTestAt ?? null, value.unknownPricingAcknowledgedAt ?? null,
        value.paidExecutionApproval ? JSON.stringify(paidExecutionApprovalToJson(value.paidExecutionApproval)) : null,
        value.lastSuccessfulLiveSmokeAt ?? null, value.liveSmokeFingerprint ?? null,
        value.createdAt, value.updatedAt,
      ],
    );
    return cloneConfiguration(value);
  }
}

function credentialFromRow(row: CredentialRow): CredentialRecord {
  const encryption = isJsonObject(row.encryption_metadata) && row.encryption_metadata.algorithm === 'aes-256-gcm'
    ? row.encryption_metadata as unknown as CredentialRecord['encryption']
    : undefined;
  return {
    tenantId: row.tenant_id,
    userId: row.user_id,
    id: row.credential_id,
    providerId: row.provider_id as ModelProviderId,
    storageMode: row.storage_mode as CredentialRecord['storageMode'],
    maskedSuffix: row.masked_key_suffix,
    ciphertext: row.ciphertext ?? undefined,
    encryption,
    verificationStatus: row.verification_status as CredentialVerificationStatus,
    createdAt: timestamp(row.created_at),
    updatedAt: timestamp(row.updated_at),
    deletedAt: row.deleted_at ? timestamp(row.deleted_at) : undefined,
  };
}

function configurationFromRow(row: ConfigurationRow): ModelConfiguration {
  return {
    tenantId: row.tenant_id,
    userId: row.user_id,
    providerId: row.provider_id as ModelProviderId,
    credentialId: row.credential_id,
    endpoint: row.endpoint ?? undefined,
    modelId: row.model_id,
    reasoningLevel: row.reasoning_level as ReasoningLevel,
    perRunSpendingLimitMicros: BigInt(row.per_run_spending_limit_micros),
    warningThresholdBps: row.warning_threshold_bps,
    pricing: pricingFromJson(row.pricing_json),
    enabled: row.enabled,
    fallback: fallbackFromJson(row.fallback_json),
    latestProbe: row.latest_probe_json as CapabilityProbeResult | undefined,
    lastSuccessfulTestAt: row.last_successful_test_at ? timestamp(row.last_successful_test_at) : undefined,
    unknownPricingAcknowledgedAt: row.unknown_pricing_acknowledged_at ? timestamp(row.unknown_pricing_acknowledged_at) : undefined,
    paidExecutionApproval: paidExecutionApprovalFromJson(row.paid_execution_approval_json),
    lastSuccessfulLiveSmokeAt: row.last_successful_live_smoke_at ? timestamp(row.last_successful_live_smoke_at) : undefined,
    liveSmokeFingerprint: row.live_smoke_fingerprint ?? undefined,
    createdAt: timestamp(row.created_at),
    updatedAt: timestamp(row.updated_at),
  };
}

function auditFromRow(row: ModelExecutionAuditRow): ModelExecutionAuditRecord {
  return {
    id: row.execution_id,
    runtimeInstanceId: row.runtime_instance_id,
    tenantId: row.tenant_id,
    userId: row.user_id,
    profileId: row.profile_id,
    graphRunId: row.graph_run_id,
    nodeId: row.node_id,
    providerId: row.provider_id as ModelExecutionAuditRecord['providerId'],
    modelId: row.model_id,
    protocol: row.protocol as ModelExecutionAuditRecord['protocol'],
    capability: row.capability as ModelExecutionAuditRecord['capability'],
    requestedReasoningLevel: row.requested_reasoning_level as ModelExecutionAuditRecord['requestedReasoningLevel'],
    effectiveReasoningLevel: row.effective_reasoning_level as ModelExecutionAuditRecord['effectiveReasoningLevel'],
    reasoningPolicy: jsonObjectOf(row.reasoning_policy_json, 'reasoning policy'),
    contextSelection: jsonObjectOf(row.context_selection_json, 'context selection') as unknown as ModelExecutionAuditRecord['contextSelection'],
    status: row.status as ModelExecutionAuditRecord['status'],
    errorClass: row.error_class ? row.error_class as ModelExecutionAuditRecord['errorClass'] : undefined,
    attempts: Number(row.attempts),
    providerCalls: Number(row.provider_calls),
    repairAttempts: Number(row.repair_attempts),
    schemaFailures: Number(row.schema_failures),
    structuredOutputFailureClasses: stringArrayOf(
      row.structured_output_failure_classes_json,
      'structured output failure classes',
    ) as ModelExecutionAuditRecord['structuredOutputFailureClasses'],
    unsupportedAssertionRejections: Number(row.unsupported_assertion_rejections),
    evidenceReferenceValidationFailures: Number(row.evidence_reference_validation_failures),
    schemaValidFirstResponse: row.schema_valid_first_response,
    outputSchemaValid: row.output_schema_valid,
    inputTokens: Number(row.accounting_input_tokens),
    outputTokens: Number(row.accounting_output_tokens),
    totalTokens: Number(row.accounting_total_tokens),
    providerInputTokens: optionalNumber(row.provider_input_tokens),
    providerOutputTokens: optionalNumber(row.provider_output_tokens),
    providerTotalTokens: optionalNumber(row.provider_total_tokens),
    cachedInputTokens: optionalNumber(row.cached_input_tokens),
    reasoningTokens: optionalNumber(row.reasoning_tokens),
    estimatedCostMicros: optionalBigInt(row.estimated_cost_micros),
    reportedCostMicros: optionalBigInt(row.reported_cost_micros),
    reconciledCostMicros: optionalBigInt(row.reconciled_cost_micros),
    pricingState: row.pricing_state as ModelExecutionAuditRecord['pricingState'],
    pricingSource: row.pricing_source ?? undefined,
    pricingEffectiveAt: row.pricing_effective_at ? timestamp(row.pricing_effective_at) : undefined,
    budgetWarning: row.budget_warning,
    requestStartedAt: timestamp(row.request_started_at),
    providerCompletedAt: row.provider_completed_at ? timestamp(row.provider_completed_at) : undefined,
    validationCompletedAt: row.validation_completed_at ? timestamp(row.validation_completed_at) : undefined,
    completedAt: timestamp(row.completed_at),
    latencyMs: Number(row.latency_ms),
    providerLatencyMs: Number(row.provider_latency_ms),
    validationLatencyMs: Number(row.validation_latency_ms),
    providerRequestId: row.provider_request_id ?? undefined,
    maximumOutputTokens: optionalNumber(row.maximum_output_tokens),
    diagnosticSource: row.diagnostic_source ? row.diagnostic_source as ModelExecutionAuditRecord['diagnosticSource'] : undefined,
    providerHttpStatus: optionalNumber(row.provider_http_status),
    providerModel: row.provider_model ?? undefined,
    upstreamProvider: row.upstream_provider ?? undefined,
    routingMetadata: row.routing_metadata_json === null || row.routing_metadata_json === undefined
      ? undefined
      : jsonObjectOf(row.routing_metadata_json, 'routing metadata'),
    candidateCount: optionalNumber(row.candidate_count),
    outputPartTypes: stringArrayOf(row.output_part_types_json, 'output part types'),
    providerContentType: row.provider_content_type ?? undefined,
    outputMimeType: row.output_mime_type ?? undefined,
    finishReason: row.finish_reason ?? undefined,
    responseCharacterLength: optionalNumber(row.response_character_length),
    truncated: row.truncated,
    fallbackUsed: row.fallback_used,
  };
}

function fallbackToJson(value: ExplicitFallbackPolicy) {
  return { ...value, maximumAdditionalCostMicros: value.maximumAdditionalCostMicros.toString() };
}

function pricingToJson(value: ModelConfiguration['pricing']) {
  return {
    ...value,
    inputMicrosPerMillionTokens: value.inputMicrosPerMillionTokens?.toString(),
    outputMicrosPerMillionTokens: value.outputMicrosPerMillionTokens?.toString(),
    requestMicrosPerRequest: value.requestMicrosPerRequest?.toString(),
    reasoningMicrosPerMillionTokens: value.reasoningMicrosPerMillionTokens?.toString(),
    cachedInputReadMicrosPerMillionTokens: value.cachedInputReadMicrosPerMillionTokens?.toString(),
    cachedInputWriteMicrosPerMillionTokens: value.cachedInputWriteMicrosPerMillionTokens?.toString(),
  };
}

function pricingFromJson(value: unknown): ModelConfiguration['pricing'] {
  if (!isJsonObject(value) || value.currency !== 'USD' || !['configured', 'unknown', 'stale'].includes(String(value.state))) {
    throw new GraphKernelError('MODEL_CONFIGURATION_CORRUPTED', 'Stored pricing policy is invalid');
  }
  const input = optionalMicros(value.inputMicrosPerMillionTokens);
  const output = optionalMicros(value.outputMicrosPerMillionTokens);
  if (value.state === 'configured' && (input === undefined || output === undefined)) {
    throw new GraphKernelError('MODEL_CONFIGURATION_CORRUPTED', 'Configured pricing requires input and output rates');
  }
  return {
    state: value.state as ModelConfiguration['pricing']['state'],
    currency: 'USD',
    inputMicrosPerMillionTokens: input,
    outputMicrosPerMillionTokens: output,
    requestMicrosPerRequest: optionalMicros(value.requestMicrosPerRequest),
    reasoningMicrosPerMillionTokens: optionalMicros(value.reasoningMicrosPerMillionTokens),
    cachedInputReadMicrosPerMillionTokens: optionalMicros(value.cachedInputReadMicrosPerMillionTokens),
    cachedInputWriteMicrosPerMillionTokens: optionalMicros(value.cachedInputWriteMicrosPerMillionTokens),
    effectiveAt: typeof value.effectiveAt === 'string' ? value.effectiveAt : undefined,
    source: typeof value.source === 'string' ? value.source : undefined,
    verification: pricingVerificationFromJson(value.verification),
  };
}

function pricingVerificationFromJson(value: unknown): ModelPricingVerification | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isJsonObject(value) || typeof value.providerId !== 'string' || typeof value.modelId !== 'string' ||
    typeof value.source !== 'string' || typeof value.verifiedAt !== 'string' || typeof value.expiresAt !== 'string' ||
    !['VERIFIED_ZERO_COST', 'PAID', 'UNKNOWN', 'STALE'].includes(String(value.status)) ||
    typeof value.zeroCostEligible !== 'boolean' ||
    !['VERIFIED', 'UNAVAILABLE', 'UNKNOWN'].includes(String(value.existence)) ||
    !['REACHABLE', 'UNREACHABLE', 'UNKNOWN'].includes(String(value.reachability)) ||
    !Array.isArray(value.supportedParameters) || value.supportedParameters.some((item) => typeof item !== 'string') ||
    !['VERIFIED', 'INELIGIBLE', 'UNKNOWN'].includes(String(value.zdrEligibility))) {
    throw new GraphKernelError('MODEL_CONFIGURATION_CORRUPTED', 'Stored pricing verification is invalid');
  }
  const contextWindowTokens = value.contextWindowTokens;
  if (contextWindowTokens !== undefined &&
    (typeof contextWindowTokens !== 'number' || !Number.isSafeInteger(contextWindowTokens) || contextWindowTokens <= 0)) {
    throw new GraphKernelError('MODEL_CONFIGURATION_CORRUPTED', 'Stored pricing context metadata is invalid');
  }
  return {
    providerId: value.providerId as ModelProviderId,
    modelId: value.modelId,
    source: value.source,
    verifiedAt: value.verifiedAt,
    expiresAt: value.expiresAt,
    status: value.status as ModelPricingVerification['status'],
    zeroCostEligible: value.zeroCostEligible,
    existence: value.existence as ModelPricingVerification['existence'],
    reachability: value.reachability as ModelPricingVerification['reachability'],
    supportedParameters: [...value.supportedParameters] as string[],
    contextWindowTokens,
    zdrEligibility: value.zdrEligibility as ModelPricingVerification['zdrEligibility'],
  };
}

type ModelPricingVerification = NonNullable<ModelConfiguration['pricing']['verification']>;

function paidExecutionApprovalToJson(value: NonNullable<ModelConfiguration['paidExecutionApproval']>) {
  return { ...value, perRunSpendingLimitMicros: value.perRunSpendingLimitMicros.toString() };
}

function paidExecutionApprovalFromJson(value: unknown): ModelConfiguration['paidExecutionApproval'] {
  if (value === undefined || value === null) return undefined;
  const perRunSpendingLimitMicros = isJsonObject(value)
    ? optionalMicros(value.perRunSpendingLimitMicros)
    : undefined;
  if (!isJsonObject(value) || typeof value.providerId !== 'string' || typeof value.modelId !== 'string' ||
    typeof value.reasoningLevel !== 'string' || typeof value.pricingFingerprint !== 'string' ||
    typeof value.acknowledgedAt !== 'string' || perRunSpendingLimitMicros === undefined) {
    throw new GraphKernelError('MODEL_CONFIGURATION_CORRUPTED', 'Stored paid execution approval is invalid');
  }
  return {
    providerId: value.providerId as ModelProviderId,
    modelId: value.modelId,
    reasoningLevel: value.reasoningLevel as ReasoningLevel,
    pricingFingerprint: value.pricingFingerprint,
    perRunSpendingLimitMicros,
    acknowledgedAt: value.acknowledgedAt,
  };
}

function fallbackFromJson(value: unknown): ExplicitFallbackPolicy {
  if (!isJsonObject(value) || !Array.isArray(value.routes) || !Array.isArray(value.eligibleErrorClasses)) {
    throw new GraphKernelError('MODEL_CONFIGURATION_CORRUPTED', 'Stored fallback policy is invalid');
  }
  return {
    enabled: value.enabled === true,
    routes: value.routes as ExplicitFallbackPolicy['routes'],
    maximumAdditionalCostMicros: BigInt(typeof value.maximumAdditionalCostMicros === 'string' ? value.maximumAdditionalCostMicros : '0'),
    dataRoutingConsent: value.dataRoutingConsent === true,
    eligibleErrorClasses: value.eligibleErrorClasses as ExplicitFallbackPolicy['eligibleErrorClasses'],
    crossProviderTransmissionAllowed: value.crossProviderTransmissionAllowed === true,
  };
}

function cloneCredential(value: CredentialRecord): CredentialRecord {
  return { ...value, encryption: value.encryption ? { ...value.encryption } : undefined };
}

function cloneConfiguration(value: ModelConfiguration): ModelConfiguration {
  return {
    ...value,
    fallback: { ...value.fallback, routes: value.fallback.routes.map((route) => ({ ...route })), eligibleErrorClasses: [...value.fallback.eligibleErrorClasses] },
    pricing: {
      ...value.pricing,
      verification: value.pricing.verification ? {
        ...value.pricing.verification,
        supportedParameters: [...value.pricing.verification.supportedParameters],
      } : undefined,
    },
    paidExecutionApproval: value.paidExecutionApproval ? { ...value.paidExecutionApproval } : undefined,
    latestProbe: value.latestProbe ? cloneJson(value.latestProbe) : undefined,
  };
}

function cloneAudit(value: ModelExecutionAuditRecord): ModelExecutionAuditRecord {
  return {
    ...value,
    reasoningPolicy: cloneJson(value.reasoningPolicy),
    contextSelection: cloneJson(value.contextSelection) as unknown as ModelExecutionAuditRecord['contextSelection'],
    structuredOutputFailureClasses: value.structuredOutputFailureClasses
      ? [...value.structuredOutputFailureClasses]
      : undefined,
    outputPartTypes: value.outputPartTypes ? [...value.outputPartTypes] : undefined,
    routingMetadata: value.routingMetadata ? cloneJson(value.routingMetadata) : undefined,
  };
}

function jsonObjectOf(value: unknown, label: string) {
  if (!isJsonObject(value)) throw new GraphKernelError('MODEL_AUDIT_CORRUPTED', `Stored ${label} is invalid`);
  return cloneJson(value);
}

function stringArrayOf(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new GraphKernelError('MODEL_AUDIT_CORRUPTED', `Stored ${label} is invalid`);
  }
  return [...value];
}

function optionalNumber(value: number | null): number | undefined {
  return value === null ? undefined : Number(value);
}

function optionalBigInt(value: string | null): bigint | undefined {
  return value === null ? undefined : BigInt(value);
}

function optionalMicros(value: unknown): bigint | undefined {
  return typeof value === 'string' && /^\d{1,20}$/.test(value) ? BigInt(value) : undefined;
}

function scopeKey(scope: CredentialScope): string {
  return `${scope.tenantId}:${scope.userId}`;
}

function routeObservationKey(
  scope: CredentialScope,
  modelId: string,
  requestShapeId: RequestShapeEndpointObservation['requestShape']['id'],
): string {
  return `${scopeKey(scope)}:openrouter:${modelId}:${requestShapeId}`;
}

function credentialKey(scope: CredentialScope, credentialId: string): string {
  return `${scopeKey(scope)}:${credentialId}`;
}

function usageKey(scope: CredentialScope, runId: string): string {
  return `${scopeKey(scope)}:${runId}`;
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
