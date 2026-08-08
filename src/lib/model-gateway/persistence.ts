import { GraphKernelError, cloneJson, isJsonObject } from '../graph-kernel';
import type { PostgresTransactionProvider } from '../profile-anamnesis/postgresDocumentStore';
import type {
  CapabilityProbeResult,
  CredentialRecord,
  CredentialRepository,
  CredentialScope,
  CredentialVerificationStatus,
  ExplicitFallbackPolicy,
  ModelConfiguration,
  ModelConfigurationRepository,
  ModelProviderId,
  ModelUsageRepository,
  ReasoningLevel,
} from './types';

export class InMemoryModelGatewayRepository implements
  CredentialRepository,
  ModelConfigurationRepository,
  ModelUsageRepository {
  private readonly credentials = new Map<string, CredentialRecord>();
  private readonly configurations = new Map<string, ModelConfiguration>();
  private readonly runUsage = new Map<string, bigint>();
  private readonly nodeUsage = new Map<string, bigint>();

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
  created_at: Date | string;
  updated_at: Date | string;
}

export class PostgresModelGatewayRepository implements
  CredentialRepository,
  ModelConfigurationRepository,
  ModelUsageRepository {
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
        warning_threshold_bps,pricing_json,enabled,fallback_json,latest_probe_json,last_successful_test_at,created_at,updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9,$10::jsonb,$11,$12::jsonb,$13::jsonb,$14::timestamptz,$15::timestamptz,$16::timestamptz)
      ON CONFLICT (tenant_id,user_id) DO UPDATE SET
        provider_id=EXCLUDED.provider_id,credential_id=EXCLUDED.credential_id,endpoint=EXCLUDED.endpoint,model_id=EXCLUDED.model_id,
        reasoning_level=EXCLUDED.reasoning_level,per_run_spending_limit_micros=EXCLUDED.per_run_spending_limit_micros,
        warning_threshold_bps=EXCLUDED.warning_threshold_bps,pricing_json=EXCLUDED.pricing_json,enabled=EXCLUDED.enabled,fallback_json=EXCLUDED.fallback_json,
        latest_probe_json=EXCLUDED.latest_probe_json,last_successful_test_at=EXCLUDED.last_successful_test_at,updated_at=EXCLUDED.updated_at`,
      [
        value.tenantId, value.userId, value.providerId, value.credentialId, value.endpoint ?? null, value.modelId,
        value.reasoningLevel, value.perRunSpendingLimitMicros.toString(), value.warningThresholdBps,
        JSON.stringify(pricingToJson(value.pricing)), value.enabled,
        JSON.stringify(fallbackToJson(value.fallback)), value.latestProbe ? JSON.stringify(value.latestProbe) : null,
        value.lastSuccessfulTestAt ?? null, value.createdAt, value.updatedAt,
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
    createdAt: timestamp(row.created_at),
    updatedAt: timestamp(row.updated_at),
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
    effectiveAt: typeof value.effectiveAt === 'string' ? value.effectiveAt : undefined,
    source: typeof value.source === 'string' ? value.source : undefined,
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
    pricing: { ...value.pricing },
    latestProbe: value.latestProbe ? cloneJson(value.latestProbe) : undefined,
  };
}

function optionalMicros(value: unknown): bigint | undefined {
  return typeof value === 'string' && /^\d{1,20}$/.test(value) ? BigInt(value) : undefined;
}

function scopeKey(scope: CredentialScope): string {
  return `${scope.tenantId}:${scope.userId}`;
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
