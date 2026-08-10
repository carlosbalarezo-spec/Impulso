import { GraphKernelError, cloneJson } from '../graph-kernel';
import type {
  PostgresTransaction,
  PostgresTransactionProvider,
} from '../profile-anamnesis/postgresDocumentStore';
import type { EditorialDocument } from './types';
import { EDITORIAL_SCHEMA_VERSION } from './types';
import { createEmptyEditorialDocument, type EditorialDocumentStore } from './repository';
import { assertEditorialDocument } from './validation';

interface EditorialDocumentRow {
  schema_version: number;
  revision: number | string;
  document_json: EditorialDocument | string;
}

export class PostgresEditorialDocumentStore implements EditorialDocumentStore {
  constructor(
    private readonly database: PostgresTransactionProvider,
    private readonly tenantId: string,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async initialize(): Promise<void> {
    const empty = createEmptyEditorialDocument();
    await this.database.query(
      `INSERT INTO editorial_documents (
         tenant_id, schema_version, revision, document_json, created_at, updated_at
       ) VALUES ($1, $2, 0, $3::jsonb, $4::timestamptz, $4::timestamptz)
       ON CONFLICT (tenant_id) DO NOTHING`,
      [this.tenantId, EDITORIAL_SCHEMA_VERSION, JSON.stringify(empty), this.now()],
    );
  }

  async read(): Promise<EditorialDocument> {
    const result = await this.database.query<EditorialDocumentRow>(
      `SELECT schema_version, revision, document_json
       FROM editorial_documents WHERE tenant_id = $1`,
      [this.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new GraphKernelError('EDITORIAL_DOCUMENT_NOT_FOUND', 'Editorial tenant document is missing');
    return documentFromRow(row);
  }

  async transaction<T>(mutate: (document: EditorialDocument) => T | Promise<T>): Promise<T> {
    return this.database.transaction(async (transaction) => {
      const row = await lockDocument(transaction, this.tenantId);
      const document = documentFromRow(row);
      const result = await mutate(document);
      assertEditorialDocument(document);
      const revision = Number(row.revision);
      const updated = await transaction.query(
        `UPDATE editorial_documents
         SET document_json = $1::jsonb, schema_version = $2,
             revision = revision + 1, updated_at = $3::timestamptz
         WHERE tenant_id = $4 AND revision = $5`,
        [JSON.stringify(document), EDITORIAL_SCHEMA_VERSION, this.now(), this.tenantId, revision],
      );
      if (updated.rowCount !== 1) {
        throw new GraphKernelError(
          'OPTIMISTIC_CONCURRENCY_FAILURE',
          'Editorial document revision changed during transaction',
          true,
        );
      }
      return cloneJson(result);
    });
  }
}

async function lockDocument(
  transaction: PostgresTransaction,
  tenantId: string,
): Promise<EditorialDocumentRow> {
  const result = await transaction.query<EditorialDocumentRow>(
    `SELECT schema_version, revision, document_json
     FROM editorial_documents WHERE tenant_id = $1 FOR UPDATE`,
    [tenantId],
  );
  const row = result.rows[0];
  if (!row) throw new GraphKernelError('EDITORIAL_DOCUMENT_NOT_FOUND', 'Editorial tenant document is missing');
  return row;
}

function documentFromRow(row: EditorialDocumentRow): EditorialDocument {
  const parsed = typeof row.document_json === 'string'
    ? JSON.parse(row.document_json) as unknown
    : row.document_json;
  assertEditorialDocument(parsed);
  if (Number(row.schema_version) !== EDITORIAL_SCHEMA_VERSION) {
    throw new GraphKernelError(
      'EDITORIAL_SCHEMA_VERSION_MISMATCH',
      `Expected editorial schema ${EDITORIAL_SCHEMA_VERSION}, received ${row.schema_version}`,
    );
  }
  return cloneJson(parsed);
}
