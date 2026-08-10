import { GraphKernelError } from '../graph-kernel';

export type ProfileAnamnesisMode = 'development' | 'production' | 'test';
export type ProfileAnamnesisMigrationMode = 'apply' | 'validate';

export interface ProfileAnamnesisConfiguration {
  mode: ProfileAnamnesisMode;
  persistence: 'memory' | 'postgres';
  databaseUrl?: string;
  databasePoolMax: number;
  databaseStatementTimeoutMs: number;
  migrationMode: ProfileAnamnesisMigrationMode;
  developmentDemoActor: boolean;
  alphaLocalDemo: boolean;
  uatLocalDemo?: boolean;
  deterministicModelDemo: boolean;
  liveProviderValidation: boolean;
}

export type ProfileAnamnesisEnvironment = Readonly<Record<string, string | undefined>>;

export function readProfileAnamnesisConfiguration(
  environment: ProfileAnamnesisEnvironment = process.env,
): ProfileAnamnesisConfiguration {
  const mode = parseMode(environment.PROFILE_ANAMNESIS_MODE ?? environment.NODE_ENV);
  const developmentDemoActor = parseBoolean(
    environment.PROFILE_ANAMNESIS_DEVELOPMENT_DEMO,
    false,
    'PROFILE_ANAMNESIS_DEVELOPMENT_DEMO',
  );
  const alphaLocalDemo = parseBoolean(
    environment.PROFILE_ANAMNESIS_ALPHA_LOCAL_DEMO,
    false,
    'PROFILE_ANAMNESIS_ALPHA_LOCAL_DEMO',
  );
  const uatLocalDemo = parseBoolean(
    environment.PROFILE_ANAMNESIS_UAT_LOCAL_DEMO,
    false,
    'PROFILE_ANAMNESIS_UAT_LOCAL_DEMO',
  );
  const deterministicModelDemo = parseBoolean(
    environment.PROFILE_ANAMNESIS_DETERMINISTIC_MODEL_DEMO,
    mode !== 'production' && (mode === 'test' || developmentDemoActor || alphaLocalDemo),
    'PROFILE_ANAMNESIS_DETERMINISTIC_MODEL_DEMO',
  );
  const liveProviderValidation = parseBoolean(
    environment.PROFILE_ANAMNESIS_LIVE_PROVIDER_VALIDATION,
    false,
    'PROFILE_ANAMNESIS_LIVE_PROVIDER_VALIDATION',
  );
  const requestedPersistence = environment.PROFILE_ANAMNESIS_PERSISTENCE;
  const persistence = requestedPersistence === undefined
    ? mode === 'test' ? 'memory' : 'postgres'
    : parsePersistence(requestedPersistence);
  const databaseUrl = optionalNonBlank(environment.PROFILE_ANAMNESIS_DATABASE_URL);
  const migrationMode = parseMigrationMode(
    environment.PROFILE_ANAMNESIS_MIGRATION_MODE ?? (mode === 'production' ? 'validate' : 'apply'),
  );

  if (mode === 'production' && persistence !== 'postgres') {
    throw configurationError('Production Profile Anamnesis requires PostgreSQL persistence');
  }
  if (persistence === 'memory' && !(mode === 'test' || (mode === 'development' && developmentDemoActor))) {
    throw configurationError('In-memory persistence is restricted to test mode or the explicit development demo');
  }
  if (persistence === 'postgres' && !databaseUrl) {
    throw configurationError('PROFILE_ANAMNESIS_DATABASE_URL is required for PostgreSQL persistence');
  }
  if (databaseUrl) validateDatabaseUrl(databaseUrl);
  if (mode !== 'development' && developmentDemoActor) {
    throw configurationError('The demo actor adapter is available only in development mode');
  }
  if (alphaLocalDemo && mode !== 'development') {
    throw configurationError('Alpha 0.2 local demo is available only in development mode');
  }
  if (alphaLocalDemo && !developmentDemoActor) {
    throw configurationError('Alpha 0.2 local demo requires the server-owned development demo actor');
  }
  if (alphaLocalDemo && persistence !== 'postgres') {
    throw configurationError('Alpha 0.2 local demo requires PostgreSQL persistence and never falls back to memory');
  }
  if (uatLocalDemo && (!alphaLocalDemo || !developmentDemoActor || persistence !== 'postgres')) {
    throw configurationError('Local UAT requires the PostgreSQL Alpha demo with its server-owned actor');
  }
  if (mode === 'production' && deterministicModelDemo) {
    throw configurationError('Production cannot enable the deterministic model demo');
  }
  if (liveProviderValidation && (!alphaLocalDemo || persistence !== 'postgres')) {
    throw configurationError('Live-provider validation is restricted to the local PostgreSQL Alpha pilot');
  }

  return {
    mode,
    persistence,
    databaseUrl,
    databasePoolMax: parsePositiveInteger(
      environment.PROFILE_ANAMNESIS_DATABASE_POOL_MAX,
      10,
      'PROFILE_ANAMNESIS_DATABASE_POOL_MAX',
    ),
    databaseStatementTimeoutMs: parsePositiveInteger(
      environment.PROFILE_ANAMNESIS_DATABASE_STATEMENT_TIMEOUT_MS,
      15_000,
      'PROFILE_ANAMNESIS_DATABASE_STATEMENT_TIMEOUT_MS',
    ),
    migrationMode,
    developmentDemoActor,
    alphaLocalDemo,
    uatLocalDemo,
    deterministicModelDemo,
    liveProviderValidation,
  };
}

function parseMode(value: string | undefined): ProfileAnamnesisMode {
  if (value === undefined || value === 'development') return 'development';
  if (value === 'production' || value === 'test') return value;
  throw configurationError('PROFILE_ANAMNESIS_MODE must be development, test, or production');
}

function parsePersistence(value: string): ProfileAnamnesisConfiguration['persistence'] {
  if (value === 'memory' || value === 'postgres') return value;
  throw configurationError('PROFILE_ANAMNESIS_PERSISTENCE must be memory or postgres');
}

function parseMigrationMode(value: string): ProfileAnamnesisMigrationMode {
  if (value === 'apply' || value === 'validate') return value;
  throw configurationError('PROFILE_ANAMNESIS_MIGRATION_MODE must be apply or validate');
}

function parseBoolean(value: string | undefined, fallback: boolean, name: string): boolean {
  if (value === undefined) return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw configurationError(`${name} must be true or false`);
}

function parsePositiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw configurationError(`${name} must be a positive integer`);
  }
  return parsed;
}

function optionalNonBlank(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}

function validateDatabaseUrl(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw configurationError('PROFILE_ANAMNESIS_DATABASE_URL must be a valid PostgreSQL URL');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw configurationError('PROFILE_ANAMNESIS_DATABASE_URL must use postgres:// or postgresql://');
  }
  if (!url.hostname || !url.pathname || url.pathname === '/') {
    throw configurationError('PROFILE_ANAMNESIS_DATABASE_URL must identify a host and database');
  }
}

function configurationError(message: string): GraphKernelError {
  return new GraphKernelError('INVALID_PROFILE_ANAMNESIS_CONFIGURATION', message);
}
