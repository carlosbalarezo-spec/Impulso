import { GraphKernelError } from '../types';
import type { GraphPersistenceRepository } from './repository';

export interface HealthCheckResult {
  ok: boolean;
  status: 'healthy' | 'not_ready' | 'unhealthy';
  checks: Array<{
    name: string;
    ok: boolean;
    message: string;
  }>;
}

export function checkPersistenceHealth(repository: GraphPersistenceRepository): HealthCheckResult {
  try {
    const schema = repository.schemaInfo();
    return {
      ok: schema.schemaVersion > 0,
      status: schema.schemaVersion > 0 ? 'healthy' : 'not_ready',
      checks: [
        {
          name: 'schema_version',
          ok: schema.schemaVersion > 0,
          message: `schemaVersion=${schema.schemaVersion}`,
        },
      ],
    };
  } catch (error) {
    return {
      ok: false,
      status: 'unhealthy',
      checks: [
        {
          name: 'persistence_read',
          ok: false,
          message: error instanceof GraphKernelError ? error.code : String(error),
        },
      ],
    };
  }
}

export function checkReadiness(repository: GraphPersistenceRepository): HealthCheckResult {
  const health = checkPersistenceHealth(repository);
  if (!health.ok) return health;
  return {
    ok: true,
    status: 'healthy',
    checks: [
      ...health.checks,
      {
        name: 'migrations_applied',
        ok: repository.schemaInfo().migrations.length > 0,
        message: `${repository.schemaInfo().migrations.length} migrations applied`,
      },
    ],
  };
}
