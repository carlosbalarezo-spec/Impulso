import { GraphKernelError, cloneJson, isJsonObject } from '../graph-kernel';
import {
  createEmptyProfileAnamnesisDocument,
  type ProfileAnamnesisDocumentStore,
} from './repository';
import {
  PROFILE_ANAMNESIS_SCHEMA_VERSION,
  type ProfileAnamnesisDocument,
} from './types';

export interface PostgresQueryResult<Row> {
  rows: Row[];
  rowCount: number;
}

export interface PostgresTransaction {
  query<Row = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[],
  ): Promise<PostgresQueryResult<Row>>;
}

/**
 * Provider-neutral PostgreSQL port. A deployment adapter supplies its pool and
 * transaction implementation; Phase 3 does not select or bundle a DB driver.
 */
export interface PostgresTransactionProvider {
  query<Row = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[],
  ): Promise<PostgresQueryResult<Row>>;
  transaction<T>(operation: (transaction: PostgresTransaction) => Promise<T>): Promise<T>;
}

interface DocumentRow {
  revision: number | string;
  document_json: ProfileAnamnesisDocument | string;
}

const SELECT_DOCUMENT = `
SELECT revision, document_json
FROM profile_anamnesis_documents
WHERE tenant_id = $1
`;

/**
 * Production PostgreSQL document-store adapter, bound to exactly one tenant.
 * Mutations take a row lock and advance an optimistic revision atomically.
 * The local JSON store under testing/ is not used by this adapter.
 */
export class PostgresProfileAnamnesisDocumentStore implements ProfileAnamnesisDocumentStore {
  constructor(
    private readonly database: PostgresTransactionProvider,
    private readonly tenantId: string,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {
    assertTenantId(tenantId);
  }

  async initialize(): Promise<void> {
    const document = createEmptyProfileAnamnesisDocument();
    await this.database.query(
      `
INSERT INTO profile_anamnesis_documents (
  tenant_id,
  schema_version,
  revision,
  document_json,
  created_at,
  updated_at
) VALUES ($1, $2, 0, $3::jsonb, $4::timestamptz, $4::timestamptz)
ON CONFLICT (tenant_id) DO NOTHING
`,
      [this.tenantId, PROFILE_ANAMNESIS_SCHEMA_VERSION, JSON.stringify(document), this.now()],
    );
    await this.read();
  }

  async read(): Promise<ProfileAnamnesisDocument> {
    const result = await this.database.query<DocumentRow>(SELECT_DOCUMENT, [this.tenantId]);
    if (result.rowCount !== 1 || !result.rows[0]) {
      throw new GraphKernelError(
        'PROFILE_PERSISTENCE_NOT_INITIALIZED',
        `Profile Anamnesis persistence is not initialized for tenant ${this.tenantId}`,
      );
    }
    return parseAndValidateDocument(result.rows[0].document_json, this.tenantId);
  }

  async transaction<T>(mutate: (document: ProfileAnamnesisDocument) => T | Promise<T>): Promise<T> {
    return this.database.transaction(async (transaction) => {
      const locked = await transaction.query<DocumentRow>(`${SELECT_DOCUMENT.trim()}\nFOR UPDATE`, [this.tenantId]);
      if (locked.rowCount !== 1 || !locked.rows[0]) {
        throw new GraphKernelError(
          'PROFILE_PERSISTENCE_NOT_INITIALIZED',
          `Profile Anamnesis persistence is not initialized for tenant ${this.tenantId}`,
        );
      }
      const row = locked.rows[0];
      const revision = parseRevision(row.revision);
      const working = parseAndValidateDocument(row.document_json, this.tenantId);
      const result = await mutate(working);
      assertTenantDocument(working, this.tenantId);
      const updated = await transaction.query(
        `
UPDATE profile_anamnesis_documents
SET schema_version = $2,
    revision = revision + 1,
    document_json = $3::jsonb,
    updated_at = $4::timestamptz
WHERE tenant_id = $1 AND revision = $5
`,
        [
          this.tenantId,
          PROFILE_ANAMNESIS_SCHEMA_VERSION,
          JSON.stringify(working),
          this.now(),
          revision,
        ],
      );
      if (updated.rowCount !== 1) {
        throw new GraphKernelError(
          'PROFILE_PERSISTENCE_CONCURRENCY_CONFLICT',
          'The tenant Profile Anamnesis aggregate changed during the transaction',
          true,
        );
      }
      return cloneJson(result);
    });
  }
}

function parseRevision(value: number | string): number {
  const revision = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new GraphKernelError('PROFILE_PERSISTENCE_CORRUPTED', 'PostgreSQL document revision is invalid');
  }
  return revision;
}

function parseAndValidateDocument(
  source: ProfileAnamnesisDocument | string,
  tenantId: string,
): ProfileAnamnesisDocument {
  let value: unknown = source;
  if (typeof source === 'string') {
    try {
      value = JSON.parse(source) as unknown;
    } catch {
      throw new GraphKernelError('PROFILE_PERSISTENCE_CORRUPTED', 'PostgreSQL document JSON is invalid');
    }
  }
  if (!isDocument(value)) {
    throw new GraphKernelError('PROFILE_PERSISTENCE_CORRUPTED', 'PostgreSQL document shape is invalid');
  }
  assertTenantDocument(value, tenantId);
  return cloneJson(value);
}

function isDocument(value: unknown): value is ProfileAnamnesisDocument {
  if (!isJsonObject(value) || value.schemaVersion !== PROFILE_ANAMNESIS_SCHEMA_VERSION) return false;
  return [
    'profiles',
    'profileVersions',
    'selections',
    'sessions',
    'questions',
    'turns',
    'evidence',
    'hypotheses',
    'gaps',
    'contradictions',
    'drafts',
    'identityVersions',
  ].every((key) => Array.isArray(value[key]));
}

function assertTenantDocument(document: ProfileAnamnesisDocument, tenantId: string): void {
  const records = [
    ...document.profiles,
    ...document.profileVersions,
    ...document.selections,
    ...document.sessions,
    ...document.questions,
    ...document.turns,
    ...document.evidence,
    ...document.hypotheses,
    ...document.gaps,
    ...document.contradictions,
    ...document.drafts,
    ...document.identityVersions,
  ];
  if (records.some((record) => record.tenantId !== tenantId)) {
    throw new GraphKernelError(
      'TENANT_SCOPE_VIOLATION',
      'A tenant-bound PostgreSQL document cannot contain records from another tenant',
    );
  }
}

function assertTenantId(tenantId: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,127}$/.test(tenantId)) {
    throw new GraphKernelError('INVALID_PROFILE_PERSISTENCE_CONFIG', 'A valid tenantId is required');
  }
}
