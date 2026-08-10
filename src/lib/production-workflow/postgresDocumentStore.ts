import { GraphKernelError, cloneJson } from '../graph-kernel';
import type { PostgresTransaction, PostgresTransactionProvider } from '../profile-anamnesis/postgresDocumentStore';
import type { ProductionDocument } from './types';
import { PRODUCTION_SCHEMA_VERSION } from './types';
import { createEmptyProductionDocument, type ProductionDocumentStore } from './repository';
import { assertProductionDocument } from './validation';

interface ProductionDocumentRow { schema_version: number; revision: number | string; document_json: ProductionDocument | string }

export class PostgresProductionDocumentStore implements ProductionDocumentStore {
  constructor(private readonly database: PostgresTransactionProvider, private readonly tenantId: string, private readonly now: () => string = () => new Date().toISOString()) {}

  async initialize(): Promise<void> {
    await this.database.query(
      `INSERT INTO production_documents (tenant_id, schema_version, revision, document_json, created_at, updated_at)
       VALUES ($1, $2, 0, $3::jsonb, $4::timestamptz, $4::timestamptz) ON CONFLICT (tenant_id) DO NOTHING`,
      [this.tenantId, PRODUCTION_SCHEMA_VERSION, JSON.stringify(createEmptyProductionDocument()), this.now()],
    );
  }

  async read(): Promise<ProductionDocument> {
    const result = await this.database.query<ProductionDocumentRow>('SELECT schema_version, revision, document_json FROM production_documents WHERE tenant_id=$1', [this.tenantId]);
    if (!result.rows[0]) throw new GraphKernelError('PRODUCTION_DOCUMENT_NOT_FOUND', 'Production tenant document is missing');
    return fromRow(result.rows[0]);
  }

  async transaction<T>(mutate: (document: ProductionDocument) => T | Promise<T>): Promise<T> {
    return this.database.transaction(async (transaction) => {
      const row = await lockDocument(transaction, this.tenantId);
      const document = fromRow(row);
      const result = await mutate(document);
      assertProductionDocument(document);
      const revision = Number(row.revision);
      const updated = await transaction.query(
        `UPDATE production_documents SET document_json=$1::jsonb, schema_version=$2, revision=revision+1, updated_at=$3::timestamptz
         WHERE tenant_id=$4 AND revision=$5`,
        [JSON.stringify(document), PRODUCTION_SCHEMA_VERSION, this.now(), this.tenantId, revision],
      );
      if (updated.rowCount !== 1) throw new GraphKernelError('OPTIMISTIC_CONCURRENCY_FAILURE', 'Production document revision changed during transaction', true);
      return cloneJson(result);
    });
  }
}

async function lockDocument(transaction: PostgresTransaction, tenantId: string): Promise<ProductionDocumentRow> {
  const result = await transaction.query<ProductionDocumentRow>('SELECT schema_version, revision, document_json FROM production_documents WHERE tenant_id=$1 FOR UPDATE', [tenantId]);
  if (!result.rows[0]) throw new GraphKernelError('PRODUCTION_DOCUMENT_NOT_FOUND', 'Production tenant document is missing');
  return result.rows[0];
}

function fromRow(row: ProductionDocumentRow): ProductionDocument {
  const parsed = typeof row.document_json === 'string' ? JSON.parse(row.document_json) as unknown : row.document_json;
  assertProductionDocument(parsed);
  if (Number(row.schema_version) !== PRODUCTION_SCHEMA_VERSION) throw new GraphKernelError('PRODUCTION_SCHEMA_VERSION_MISMATCH', `Expected production schema ${PRODUCTION_SCHEMA_VERSION}`);
  return cloneJson(parsed);
}
