import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { GraphKernelError } from '../graph-kernel';
import type {
  CredentialRecord,
  CredentialRepository,
  CredentialScope,
  ModelProviderId,
  SafeCredentialRecord,
  SecretVault,
} from './types';

export interface SecretMasterKey {
  id: string;
  key: Uint8Array;
}

export interface SecretKeyring {
  current: SecretMasterKey;
  previous: SecretMasterKey[];
}

export type SecretEnvironment = Readonly<Record<string, string | undefined>>;

const SESSION_SECRET_STORE = Symbol.for('impulso.model-gateway.session-secrets');
const processStore = process as typeof process & Record<symbol, unknown>;
const legacyRouteStore = globalThis as typeof globalThis & Record<symbol, unknown>;
const existingProcessSecrets = processStore[SESSION_SECRET_STORE];
const existingRouteSecrets = legacyRouteStore[SESSION_SECRET_STORE];
const SESSION_SECRETS = existingProcessSecrets instanceof Map
  ? existingProcessSecrets as Map<string, string>
  : existingRouteSecrets instanceof Map
    ? existingRouteSecrets as Map<string, string>
  : new Map<string, string>();
if (existingRouteSecrets instanceof Map && existingRouteSecrets !== SESSION_SECRETS) {
  for (const [key, value] of existingRouteSecrets as Map<string, string>) {
    if (!SESSION_SECRETS.has(key)) SESSION_SECRETS.set(key, value);
  }
}
processStore[SESSION_SECRET_STORE] = SESSION_SECRETS;
legacyRouteStore[SESSION_SECRET_STORE] = SESSION_SECRETS;

export class Aes256GcmCipher {
  private readonly keys: Map<string, Uint8Array>;

  constructor(private readonly keyring: SecretKeyring) {
    validateMasterKey(keyring.current);
    for (const key of keyring.previous) validateMasterKey(key);
    this.keys = new Map([keyring.current, ...keyring.previous].map((value) => [value.id, value.key]));
  }

  encrypt(input: {
    plaintext: string;
    scope: CredentialScope;
    credentialId: string;
    providerId: ModelProviderId;
  }): Pick<CredentialRecord, 'ciphertext' | 'encryption'> {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.keyring.current.key, iv);
    cipher.setAAD(aad(input.scope, input.credentialId, input.providerId));
    const ciphertext = Buffer.concat([cipher.update(input.plaintext, 'utf8'), cipher.final()]);
    return {
      ciphertext: ciphertext.toString('base64'),
      encryption: {
        algorithm: 'aes-256-gcm',
        keyId: this.keyring.current.id,
        iv: iv.toString('base64'),
        authTag: cipher.getAuthTag().toString('base64'),
        version: 1,
      },
    };
  }

  decrypt(record: CredentialRecord): string {
    if (!record.ciphertext || !record.encryption) throw credentialUnavailable();
    const key = this.keys.get(record.encryption.keyId);
    if (!key) throw credentialUnavailable();
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.encryption.iv, 'base64'));
      decipher.setAAD(aad(record, record.id, record.providerId));
      decipher.setAuthTag(Buffer.from(record.encryption.authTag, 'base64'));
      return Buffer.concat([
        decipher.update(Buffer.from(record.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw credentialUnavailable();
    }
  }

  rotate(record: CredentialRecord): CredentialRecord {
    if (record.storageMode !== 'encrypted') return { ...record };
    const plaintext = this.decrypt(record);
    const encrypted = this.encrypt({
      plaintext,
      scope: record,
      credentialId: record.id,
      providerId: record.providerId,
    });
    return { ...record, ...encrypted };
  }
}

export class ServerSecretVault implements SecretVault {
  constructor(
    private readonly repository: CredentialRepository,
    private readonly cipher?: Aes256GcmCipher,
  ) {}

  async store(input: {
    scope: CredentialScope;
    providerId: ModelProviderId;
    credentialId: string;
    secret: string;
    storageMode: 'session' | 'encrypted';
    now: string;
  }): Promise<SafeCredentialRecord> {
    const secret = validateSecret(input.secret);
    const existing = await this.repository.get(input.scope, input.credentialId);
    if (existing && !existing.deletedAt && existing.providerId !== input.providerId) {
      throw new GraphKernelError('CREDENTIAL_PROVIDER_MISMATCH', 'Credential identifier belongs to another provider');
    }
    const base: CredentialRecord = {
      ...input.scope,
      id: input.credentialId,
      providerId: input.providerId,
      storageMode: input.storageMode,
      maskedSuffix: maskSuffix(secret),
      verificationStatus: 'untested',
      createdAt: existing?.createdAt ?? input.now,
      updatedAt: input.now,
    };
    let record = base;
    if (input.storageMode === 'session') {
      SESSION_SECRETS.set(secretKey(input.scope, input.credentialId), secret);
    } else {
      if (!this.cipher) {
        throw new GraphKernelError(
          'MODEL_ENCRYPTION_NOT_CONFIGURED',
          'Encrypted credential storage is unavailable until a server master key is configured',
        );
      }
      SESSION_SECRETS.delete(secretKey(input.scope, input.credentialId));
      record = {
        ...base,
        ...this.cipher.encrypt({
          plaintext: secret,
          scope: input.scope,
          credentialId: input.credentialId,
          providerId: input.providerId,
        }),
      };
    }
    return this.toSafeCredential(await this.repository.save(record));
  }

  async resolve(scope: CredentialScope, credentialId: string): Promise<string> {
    const record = await this.repository.get(scope, credentialId);
    if (!record || record.deletedAt || record.verificationStatus === 'deleted') throw credentialUnavailable();
    if (record.tenantId !== scope.tenantId || record.userId !== scope.userId) throw credentialUnavailable();
    if (record.storageMode === 'session') {
      const value = SESSION_SECRETS.get(secretKey(scope, credentialId));
      if (!value) {
        throw new GraphKernelError(
          'SESSION_CREDENTIAL_EXPIRED',
          'Session-only credential is no longer available and must be entered again',
        );
      }
      return value;
    }
    if (!this.cipher) throw credentialUnavailable();
    return this.cipher.decrypt(record);
  }

  async delete(scope: CredentialScope, credentialId: string, now: string): Promise<void> {
    SESSION_SECRETS.delete(secretKey(scope, credentialId));
    await this.repository.delete(scope, credentialId, now);
  }

  async list(scope: CredentialScope): Promise<SafeCredentialRecord[]> {
    return (await this.repository.list(scope)).map((record) => this.toSafeCredential(record));
  }

  async updateVerification(
    scope: CredentialScope,
    credentialId: string,
    status: 'verified' | 'failed',
    now: string,
  ): Promise<void> {
    await this.repository.updateVerification(scope, credentialId, status, now);
  }

  private toSafeCredential(record: CredentialRecord): SafeCredentialRecord {
    return {
      ...safeCredential(record),
      available: record.storageMode === 'session'
        ? SESSION_SECRETS.has(secretKey(record, record.id))
        : Boolean(this.cipher && record.ciphertext && record.encryption),
    };
  }
}

export function readSecretKeyring(
  environment: SecretEnvironment = process.env,
  mode: 'development' | 'production' | 'test' = 'development',
): SecretKeyring | undefined {
  const encoded = environment.MODEL_GATEWAY_MASTER_KEY_BASE64?.trim();
  const id = environment.MODEL_GATEWAY_MASTER_KEY_ID?.trim();
  if (!encoded || !id) {
    if (mode === 'production') {
      throw new GraphKernelError(
        'MODEL_ENCRYPTION_NOT_CONFIGURED',
        'Production requires MODEL_GATEWAY_MASTER_KEY_BASE64 and MODEL_GATEWAY_MASTER_KEY_ID',
      );
    }
    return undefined;
  }
  const previous = parsePreviousKeys(environment.MODEL_GATEWAY_PREVIOUS_MASTER_KEYS_JSON);
  return {
    current: { id, key: decodeKey(encoded) },
    previous,
  };
}

export function safeCredential(record: CredentialRecord): SafeCredentialRecord {
  return {
    tenantId: record.tenantId,
    userId: record.userId,
    id: record.id,
    providerId: record.providerId,
    storageMode: record.storageMode,
    maskedSuffix: record.maskedSuffix,
    verificationStatus: record.verificationStatus,
    available: record.storageMode === 'session'
      ? SESSION_SECRETS.has(secretKey(record, record.id))
      : Boolean(record.ciphertext && record.encryption),
    encryption: record.encryption
      ? { algorithm: record.encryption.algorithm, keyId: record.encryption.keyId, version: record.encryption.version }
      : undefined,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    deletedAt: record.deletedAt,
  };
}

export function clearSessionSecretsForTests(): void {
  SESSION_SECRETS.clear();
}

function parsePreviousKeys(value: string | undefined): SecretMasterKey[] {
  if (!value?.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw invalidMasterKey();
  }
  if (!Array.isArray(parsed)) throw invalidMasterKey();
  return parsed.map((item) => {
    if (
      typeof item !== 'object' || item === null ||
      !('id' in item) || typeof item.id !== 'string' ||
      !('keyBase64' in item) || typeof item.keyBase64 !== 'string'
    ) throw invalidMasterKey();
    return { id: item.id, key: decodeKey(item.keyBase64) };
  });
}

function decodeKey(value: string): Uint8Array {
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length !== 32 || decoded.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) {
    throw invalidMasterKey();
  }
  return decoded;
}

function validateMasterKey(value: SecretMasterKey): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,127}$/.test(value.id) || value.key.byteLength !== 32) throw invalidMasterKey();
}

function validateSecret(value: string): string {
  if (typeof value !== 'string' || value.length < 8 || value.length > 8192 || value.includes('\0')) {
    throw new GraphKernelError('INVALID_MODEL_CREDENTIAL', 'Credential value is invalid');
  }
  return value;
}

function maskSuffix(value: string): string {
  return `••••${value.slice(-4)}`;
}

function secretKey(scope: CredentialScope, credentialId: string): string {
  return `${scope.tenantId}\0${scope.userId}\0${credentialId}`;
}

function aad(scope: CredentialScope, credentialId: string, providerId: ModelProviderId): Buffer {
  return Buffer.from(`${scope.tenantId}\0${scope.userId}\0${credentialId}\0${providerId}`, 'utf8');
}

function credentialUnavailable(): GraphKernelError {
  return new GraphKernelError('CREDENTIAL_UNAVAILABLE', 'Credential is unavailable for this tenant and user');
}

function invalidMasterKey(): GraphKernelError {
  return new GraphKernelError('INVALID_MODEL_MASTER_KEY', 'Model gateway master-key configuration is invalid');
}
