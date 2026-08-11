import { GraphKernelError } from '../graph-kernel';

export interface ProductEntryConfiguration {
  enabled: boolean;
  mode: 'development' | 'production' | 'test';
  localUatAuth: boolean;
  sessionTtlSeconds: number;
  firebase: {
    configured: boolean;
    projectId?: string;
    apiKey?: string;
    authDomain?: string;
    appId?: string;
    clientEmail?: string;
    privateKey?: string;
    useApplicationDefaultCredentials: boolean;
  };
  drive: {
    configured: boolean;
    clientId?: string;
    scope: 'https://www.googleapis.com/auth/drive.file';
  };
}
export function readProductEntryConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ProductEntryConfiguration {
  const rawMode = environment.PROFILE_ANAMNESIS_MODE ?? environment.NODE_ENV ?? 'development';
  if (!['development', 'production', 'test'].includes(rawMode)) fail('Invalid product entry mode');
  const mode = rawMode as ProductEntryConfiguration['mode'];
  const enabled = boolean(environment.IMPULSO_PRODUCT_ENTRY_GATE, false, 'IMPULSO_PRODUCT_ENTRY_GATE');
  const localUatAuth = boolean(environment.IMPULSO_AUTH_LOCAL_UAT, false, 'IMPULSO_AUTH_LOCAL_UAT');
  if (localUatAuth && mode !== 'development') {
    fail('The local UAT authentication adapter is impossible to enable outside development');
  }
  if (localUatAuth && environment.PROFILE_ANAMNESIS_UAT_LOCAL_DEMO !== 'true') {
    fail('Local UAT authentication requires the isolated UAT Profile context');
  }
  const projectId = nonBlank(environment.FIREBASE_PROJECT_ID ?? environment.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  const apiKey = nonBlank(environment.NEXT_PUBLIC_FIREBASE_API_KEY);
  const authDomain = nonBlank(environment.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN);
  const appId = nonBlank(environment.NEXT_PUBLIC_FIREBASE_APP_ID);
  const clientEmail = nonBlank(environment.FIREBASE_CLIENT_EMAIL);
  const privateKey = nonBlank(environment.FIREBASE_PRIVATE_KEY)?.replace(/\\n/g, '\n');
  const useApplicationDefaultCredentials = boolean(
    environment.FIREBASE_USE_APPLICATION_DEFAULT_CREDENTIALS,
    false,
    'FIREBASE_USE_APPLICATION_DEFAULT_CREDENTIALS',
  );
  const adminConfigured = Boolean(projectId && (useApplicationDefaultCredentials || (clientEmail && privateKey)));
  const driveClientId = nonBlank(environment.NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID);
  return {
    enabled,
    mode,
    localUatAuth,
    sessionTtlSeconds: positiveInteger(environment.IMPULSO_SESSION_TTL_SECONDS, 28_800),
    firebase: {
      configured: Boolean(apiKey && authDomain && projectId && appId && adminConfigured),
      projectId,
      apiKey,
      authDomain,
      appId,
      clientEmail,
      privateKey,
      useApplicationDefaultCredentials,
    },
    drive: {
      configured: Boolean(driveClientId),
      clientId: driveClientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
    },
  };
}

function boolean(value: string | undefined, fallback: boolean, name: string): boolean {
  if (value === undefined) return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  fail(`${name} must be true or false`);
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 300) fail('IMPULSO_SESSION_TTL_SECONDS must be at least 300');
  return parsed;
}

function nonBlank(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

function fail(message: string): never {
  throw new GraphKernelError('INVALID_PRODUCT_ENTRY_CONFIGURATION', message);
}
