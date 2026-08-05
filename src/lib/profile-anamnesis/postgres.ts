import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { GraphKernelError } from '../graph-kernel';
import type { ProfileAnamnesisConfiguration } from './configuration';
import type {
  PostgresQueryResult,
  PostgresTransaction,
  PostgresTransactionProvider,
} from './postgresDocumentStore';

export class NodePostgresProvider implements PostgresTransactionProvider {
  constructor(readonly pool: Pool) {}

  async query<Row = Record<string, unknown>>(
    sql: string,
    parameters: readonly unknown[] = [],
  ): Promise<PostgresQueryResult<Row>> {
    try {
      return normalizeResult<Row>(await this.pool.query(sql, [...parameters]));
    } catch (error) {
      throw postgresError(error);
    }
  }

  async transaction<T>(operation: (transaction: PostgresTransaction) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined;
    try {
      client = await this.pool.connect();
      await client.query('BEGIN');
      const result = await operation(new NodePostgresTransaction(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined);
      throw postgresError(error);
    } finally {
      client?.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

class NodePostgresTransaction implements PostgresTransaction {
  constructor(private readonly client: PoolClient) {}

  async query<Row = Record<string, unknown>>(
    sql: string,
    parameters: readonly unknown[] = [],
  ): Promise<PostgresQueryResult<Row>> {
    return normalizeResult<Row>(await this.client.query(sql, [...parameters]));
  }
}

export function createPostgresProvider(configuration: ProfileAnamnesisConfiguration): NodePostgresProvider {
  if (!configuration.databaseUrl) {
    throw new GraphKernelError(
      'INVALID_PROFILE_ANAMNESIS_CONFIGURATION',
      'PostgreSQL configuration is unavailable',
    );
  }
  const poolConfiguration: PoolConfig = {
    connectionString: configuration.databaseUrl,
    max: configuration.databasePoolMax,
    connectionTimeoutMillis: configuration.databaseStatementTimeoutMs,
    statement_timeout: configuration.databaseStatementTimeoutMs,
    application_name: 'impulso-profile-anamnesis',
  };
  return new NodePostgresProvider(new Pool(poolConfiguration));
}

function normalizeResult<Row>(
  result: { rows?: unknown[]; rowCount?: number | null } | Array<{ rows?: unknown[]; rowCount?: number | null }>,
): PostgresQueryResult<Row> {
  const normalized = Array.isArray(result) ? result.at(-1) : result;
  const rows = normalized?.rows ?? [];
  return {
    rows: rows as Row[],
    rowCount: normalized?.rowCount ?? rows.length,
  };
}

function postgresError(error: unknown): GraphKernelError {
  if (error instanceof GraphKernelError) return error;
  const code = isPostgresError(error) ? error.code : undefined;
  const wrapped = new GraphKernelError(
    'PROFILE_ANAMNESIS_DATABASE_UNAVAILABLE',
    'Profile Anamnesis PostgreSQL operation failed',
    true,
    code ? { databaseCode: code } : {},
  );
  wrapped.cause = error;
  return wrapped;
}

function isPostgresError(error: unknown): error is { code: string } {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string';
}
