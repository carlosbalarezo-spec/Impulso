import { GraphKernelError } from '../graph-kernel';
import type { PostgresTransactionProvider } from './postgresDocumentStore';
import { ProfileAnamnesisPostgresMigrator } from './postgresMigrations';

export interface ProfileAnamnesisHealthResult {
  ok: boolean;
  status: 'healthy' | 'unhealthy';
  postgresVersion?: string;
  checks: Array<{ name: string; ok: boolean; message: string }>;
}

export async function checkProfileAnamnesisPostgresHealth(
  database: PostgresTransactionProvider,
): Promise<ProfileAnamnesisHealthResult> {
  const checks: ProfileAnamnesisHealthResult['checks'] = [];
  let postgresVersion: string | undefined;
  try {
    const readiness = await database.query<{ version: string }>('SELECT version() AS version');
    postgresVersion = readiness.rows[0]?.version;
    checks.push({ name: 'database_readiness', ok: true, message: 'PostgreSQL accepted a query' });
  } catch (error) {
    return unhealthy('database_readiness', error);
  }

  try {
    const state = await new ProfileAnamnesisPostgresMigrator(database).validate();
    checks.push({ name: 'migration_state', ok: true, message: `${state.applied.length} migrations match` });
  } catch (error) {
    checks.push({ name: 'migration_state', ok: false, message: errorCode(error) });
  }

  try {
    await database.query('SELECT tenant_id FROM profile_anamnesis_documents LIMIT 1');
    await database.query('SELECT graph_run_id FROM graph_runs LIMIT 1');
    checks.push({ name: 'persistent_stores', ok: true, message: 'Domain and graph stores are readable' });
  } catch (error) {
    checks.push({ name: 'persistent_stores', ok: false, message: errorCode(error) });
  }

  const ok = checks.every((check) => check.ok);
  return { ok, status: ok ? 'healthy' : 'unhealthy', postgresVersion, checks };
}

function unhealthy(name: string, error: unknown): ProfileAnamnesisHealthResult {
  return {
    ok: false,
    status: 'unhealthy',
    checks: [{ name, ok: false, message: errorCode(error) }],
  };
}

function errorCode(error: unknown): string {
  return error instanceof GraphKernelError ? error.code : 'UNEXPECTED_HEALTH_CHECK_FAILURE';
}
