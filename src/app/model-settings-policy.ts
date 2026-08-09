export const SESSION_CREDENTIAL_REENTRY_MESSAGE =
  'La credencial de sesión expiró. Vuelve a introducir la API key para continuar.';

export const MODEL_SETTINGS_UPDATED_EVENT = 'impulso:model-settings-updated';

export interface CredentialAvailabilityProjection {
  id: string;
  providerId: string;
  storageMode: 'session' | 'encrypted';
  available: boolean;
}

export interface ConfigurationCredentialProjection {
  configuration?: { credentialId: string };
  credentials: CredentialAvailabilityProjection[];
}

export type CredentialReuseDecision =
  | { kind: 'reuse'; credentialId: string }
  | { kind: 'require_reentry'; message: typeof SESSION_CREDENTIAL_REENTRY_MESSAGE }
  | { kind: 'none' };

export function credentialReuseDecision(input: {
  apiKey: string;
  activeCredentialId?: string;
  credentials: CredentialAvailabilityProjection[];
}): CredentialReuseDecision {
  if (input.apiKey.length > 0 || !input.activeCredentialId) return { kind: 'none' };
  const credential = input.credentials.find((item) => item.id === input.activeCredentialId);
  if (!credential) return { kind: 'none' };
  if (!credential.available) {
    return credential.storageMode === 'session'
      ? { kind: 'require_reentry', message: SESSION_CREDENTIAL_REENTRY_MESSAGE }
      : { kind: 'none' };
  }
  return { kind: 'reuse', credentialId: credential.id };
}

export function assertUsableSavedConfiguration(status: ConfigurationCredentialProjection): void {
  const credentialId = status.configuration?.credentialId;
  const credential = credentialId
    ? status.credentials.find((item) => item.id === credentialId)
    : undefined;
  if (credential?.available) return;
  if (credential?.storageMode === 'session') throw new Error(SESSION_CREDENTIAL_REENTRY_MESSAGE);
  throw new Error('La configuración no tiene una credencial disponible.');
}
