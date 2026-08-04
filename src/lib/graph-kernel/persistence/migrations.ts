import { GraphKernelError } from '../types';
import type { LocalJsonDatabase } from './localJsonDatabase';
import { PHASE2_SCHEMA_VERSION, type MigrationRecord, type PersistentDatabaseDocument, type SchemaInfo } from './types';

export interface LocalMigration {
  id: string;
  version: number;
  checksum: string;
  apply: (document: PersistentDatabaseDocument) => void;
}

export const PHASE2_LOCAL_MIGRATIONS: readonly LocalMigration[] = [
  {
    id: '0001_phase2_graph_kernel_persistence',
    version: 1,
    checksum: 'sha256:phase2-graph-kernel-persistence-v1',
    apply: (document) => {
      document.schemaVersion = PHASE2_SCHEMA_VERSION;
    },
  },
];

export function applyMigrations(database: LocalJsonDatabase): SchemaInfo {
  return database.transaction((document) => {
    for (const migration of PHASE2_LOCAL_MIGRATIONS) {
      const existing = document.migrations.find((record) => record.id === migration.id);
      if (existing) {
        if (existing.checksum !== migration.checksum) {
          throw new GraphKernelError('MIGRATION_CHECKSUM_MISMATCH', `Migration checksum changed: ${migration.id}`);
        }
        continue;
      }
      migration.apply(document);
      const record: MigrationRecord = {
        id: migration.id,
        version: migration.version,
        checksum: migration.checksum,
        appliedAt: database.now(),
      };
      document.migrations.push(record);
    }
    return {
      schemaVersion: document.schemaVersion,
      migrations: [...document.migrations],
    };
  });
}

export function inspectSchema(database: LocalJsonDatabase): SchemaInfo {
  const document = database.readDocument();
  return {
    schemaVersion: document.schemaVersion,
    migrations: [...document.migrations],
  };
}

export function rollbackLastMigration(): never {
  throw new GraphKernelError(
    'MIGRATION_ROLLBACK_UNSUPPORTED',
    'Phase 2 migrations are forward-only; recovery uses restore-from-backup plus corrected forward migration.',
  );
}
