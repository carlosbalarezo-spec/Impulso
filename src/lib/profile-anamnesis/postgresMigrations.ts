import crypto from 'crypto';
import { readFile } from 'fs/promises';
import path from 'path';
import { GraphKernelError } from '../graph-kernel';
import type { PostgresTransaction, PostgresTransactionProvider } from './postgresDocumentStore';

const MIGRATION_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS impulso_schema_migrations (
  migration_id text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL
)
`;

export interface PostgresMigrationRecord {
  id: string;
  checksum: string;
  appliedAt: string;
}

export interface PostgresMigrationState {
  expected: Array<{ id: string; checksum: string }>;
  applied: PostgresMigrationRecord[];
}

export class ProfileAnamnesisPostgresMigrator {
  constructor(
    private readonly database: PostgresTransactionProvider,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async migrate(): Promise<PostgresMigrationState> {
    const migrations = await this.loadMigrations();
    await this.database.transaction(async (transaction) => {
      await transaction.query('SELECT pg_advisory_xact_lock($1)', [1_734_110_031]);
      await transaction.query(MIGRATION_TABLE_SQL);
      for (const migration of migrations) {
        await applyMigration(transaction, migration, this.now());
      }
    });
    return this.inspect();
  }

  async validate(): Promise<PostgresMigrationState> {
    const state = await this.inspect();
    if (state.applied.length !== state.expected.length) {
      throw migrationMismatch('The PostgreSQL migration count does not match the application manifest');
    }
    for (const expected of state.expected) {
      const applied = state.applied.find((record) => record.id === expected.id);
      if (!applied || applied.checksum !== expected.checksum) {
        throw migrationMismatch(`PostgreSQL migration state does not match ${expected.id}`);
      }
    }
    return state;
  }

  async inspect(): Promise<PostgresMigrationState> {
    const expected = await this.loadMigrations();
    let rows: Array<{ migration_id: string; checksum: string; applied_at: Date | string }>;
    try {
      rows = (await this.database.query<{
        migration_id: string;
        checksum: string;
        applied_at: Date | string;
      }>(
        'SELECT migration_id, checksum, applied_at FROM impulso_schema_migrations ORDER BY migration_id',
      )).rows;
    } catch (error) {
      if (error instanceof GraphKernelError && error.details.databaseCode === '42P01') {
        throw migrationMismatch('PostgreSQL migrations have not been applied');
      }
      throw error;
    }
    return {
      expected: expected.map(({ id, checksum }) => ({ id, checksum })),
      applied: rows.map((row) => ({
        id: row.migration_id,
        checksum: row.checksum,
        appliedAt: timestamp(row.applied_at),
      })),
    };
  }

  private async loadMigrations(): Promise<Array<{ id: string; checksum: string; sql: string }>> {
    const [
      phase2, phase3, operationalization, modelGateway, liveValidation, providerDiagnostics,
      zeroCostPolicy, dynamicCatalog, requestShapeRoutes, editorialVerticalSlice,
      productionPackageQa,
      productEntryAuthStorage,
      openMontageFileHandoff,
    ] = await Promise.all([
      readFile(path.join(process.cwd(), 'db', 'migrations', 'graph-kernel', '0001_phase2_persistence.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0002_phase3_profile_anamnesis.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0003_phase3_operationalization.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0004_p3_ai_001_model_gateway.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0005_p3_ai_002_live_validation.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0006_p3_ai_002_provider_diagnostics.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0007_p3_ai_002a_zero_cost_policy.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0008_p3_ai_002a_dynamic_model_catalog.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0009_p3_ai_002a_request_shape_routes.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0010_phase4_editorial_vertical_slice.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0011_phase5_production_package_qa.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0012_product_entry_auth_storage.sql'), 'utf8'),
      readFile(path.join(process.cwd(), 'db', 'migrations', 'profile-anamnesis', '0013_openmontage_file_handoff.sql'), 'utf8'),
    ]);
    return [
      migration('0001_phase2_persistence', phase2),
      migration('0002_phase3_profile_anamnesis', phase3),
      migration('0003_phase3_operationalization', operationalization),
      migration('0004_p3_ai_001_model_gateway', modelGateway),
      migration('0005_p3_ai_002_live_validation', liveValidation),
      migration('0006_p3_ai_002_provider_diagnostics', providerDiagnostics),
      migration('0007_p3_ai_002a_zero_cost_policy', zeroCostPolicy),
      migration('0008_p3_ai_002a_dynamic_model_catalog', dynamicCatalog),
      migration('0009_p3_ai_002a_request_shape_routes', requestShapeRoutes),
      migration('0010_phase4_editorial_vertical_slice', editorialVerticalSlice),
      migration('0011_phase5_production_package_qa', productionPackageQa),
      migration('0012_product_entry_auth_storage', productEntryAuthStorage),
      migration('0013_openmontage_file_handoff', openMontageFileHandoff),
    ];
  }
}

function migration(id: string, sql: string): { id: string; checksum: string; sql: string } {
  return {
    id,
    checksum: profileAnamnesisMigrationChecksum(sql),
    sql,
  };
}

export function profileAnamnesisMigrationChecksum(sql: string): string {
  const canonicalSql = sql.replace(/\r\n?/g, '\n');
  return `sha256:${crypto.createHash('sha256').update(canonicalSql).digest('hex')}`;
}

async function applyMigration(
  transaction: PostgresTransaction,
  migration: { id: string; checksum: string; sql: string },
  appliedAt: string,
): Promise<void> {
  const existing = await transaction.query<{ checksum: string }>(
    'SELECT checksum FROM impulso_schema_migrations WHERE migration_id = $1',
    [migration.id],
  );
  if (existing.rowCount === 1) {
    if (existing.rows[0]?.checksum !== migration.checksum) {
      throw migrationMismatch(`PostgreSQL migration checksum changed: ${migration.id}`);
    }
    return;
  }
  await transaction.query(migration.sql);
  await transaction.query(
    `INSERT INTO impulso_schema_migrations (migration_id, checksum, applied_at)
     VALUES ($1, $2, $3::timestamptz)`,
    [migration.id, migration.checksum, appliedAt],
  );
}

function migrationMismatch(message: string): GraphKernelError {
  return new GraphKernelError('PROFILE_ANAMNESIS_MIGRATION_MISMATCH', message);
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
