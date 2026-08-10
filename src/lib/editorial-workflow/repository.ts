import { GraphKernelError, cloneJson } from '../graph-kernel';
import type { EditorialDocument, EditorialScope } from './types';
import { EDITORIAL_SCHEMA_VERSION } from './types';
import { assertEditorialDocument, assertEditorialScope } from './validation';

export interface EditorialDocumentStore {
  initialize(): Promise<void>;
  read(): Promise<EditorialDocument>;
  transaction<T>(mutate: (document: EditorialDocument) => T | Promise<T>): Promise<T>;
}

export interface EditorialRepository {
  initialize(): Promise<void>;
  read(scope: EditorialScope): Promise<EditorialDocument>;
  transaction<T>(
    scope: EditorialScope,
    mutate: (document: EditorialDocument) => T | Promise<T>,
  ): Promise<T>;
}

export function createEmptyEditorialDocument(): EditorialDocument {
  return {
    schemaVersion: EDITORIAL_SCHEMA_VERSION,
    runs: [],
    sources: [],
    evidence: [],
    claims: [],
    citations: [],
    candidates: [],
    policyDecisions: [],
    notes: [],
    scriptDrafts: [],
    scriptVersions: [],
    commandReceipts: [],
  };
}

export class InMemoryEditorialDocumentStore implements EditorialDocumentStore {
  private document = createEmptyEditorialDocument();

  async initialize(): Promise<void> {}

  async read(): Promise<EditorialDocument> {
    return cloneJson(this.document);
  }

  async transaction<T>(mutate: (document: EditorialDocument) => T | Promise<T>): Promise<T> {
    const working = cloneJson(this.document);
    const result = await mutate(working);
    assertEditorialDocument(working);
    this.document = working;
    return cloneJson(result);
  }
}

export class DocumentEditorialRepository implements EditorialRepository {
  constructor(private readonly store: EditorialDocumentStore) {}

  async initialize(): Promise<void> {
    await this.store.initialize();
    assertEditorialDocument(await this.store.read());
  }

  async read(scope: EditorialScope): Promise<EditorialDocument> {
    assertEditorialScope(scope);
    return scopedDocument(await this.store.read(), scope);
  }

  async transaction<T>(
    scope: EditorialScope,
    mutate: (document: EditorialDocument) => T | Promise<T>,
  ): Promise<T> {
    assertEditorialScope(scope);
    return this.store.transaction(async (document) => {
      assertEditorialDocument(document);
      const before = scopeFingerprint(document, scope);
      const result = await mutate(document);
      assertEditorialDocument(document);
      assertNoCrossScopeMutation(document, scope, before);
      return result;
    });
  }
}

function scopedDocument(document: EditorialDocument, scope: EditorialScope): EditorialDocument {
  const filter = <T extends { tenantId: string; profileId: string }>(records: T[]) => (
    records.filter((record) => record.tenantId === scope.tenantId && record.profileId === scope.profileId)
  );
  return {
    schemaVersion: document.schemaVersion,
    runs: filter(document.runs),
    sources: filter(document.sources),
    evidence: filter(document.evidence),
    claims: filter(document.claims),
    citations: filter(document.citations),
    candidates: filter(document.candidates),
    policyDecisions: filter(document.policyDecisions),
    notes: filter(document.notes),
    scriptDrafts: filter(document.scriptDrafts),
    scriptVersions: filter(document.scriptVersions),
    commandReceipts: document.commandReceipts.filter((record) => (
      record.tenantId === scope.tenantId &&
      record.profileId === scope.profileId &&
      record.userId === scope.userId
    )),
  };
}

function scopeFingerprint(document: EditorialDocument, scope: EditorialScope): string {
  const outside = {
    runs: document.runs.filter((record) => !sameScope(record, scope)),
    sources: document.sources.filter((record) => !sameScope(record, scope)),
    evidence: document.evidence.filter((record) => !sameScope(record, scope)),
    claims: document.claims.filter((record) => !sameScope(record, scope)),
    citations: document.citations.filter((record) => !sameScope(record, scope)),
    candidates: document.candidates.filter((record) => !sameScope(record, scope)),
    policyDecisions: document.policyDecisions.filter((record) => !sameScope(record, scope)),
    notes: document.notes.filter((record) => !sameScope(record, scope)),
    scriptDrafts: document.scriptDrafts.filter((record) => !sameScope(record, scope)),
    scriptVersions: document.scriptVersions.filter((record) => !sameScope(record, scope)),
    commandReceipts: document.commandReceipts.filter((record) => (
      record.tenantId !== scope.tenantId ||
      record.profileId !== scope.profileId ||
      record.userId !== scope.userId
    )),
  };
  return JSON.stringify(outside);
}

function assertNoCrossScopeMutation(
  document: EditorialDocument,
  scope: EditorialScope,
  before: string,
): void {
  if (scopeFingerprint(document, scope) !== before) {
    throw new GraphKernelError(
      'EDITORIAL_SCOPE_VIOLATION',
      'An editorial transaction attempted to mutate another tenant or profile',
    );
  }
}

function sameScope(record: { tenantId: string; profileId: string }, scope: EditorialScope): boolean {
  return record.tenantId === scope.tenantId && record.profileId === scope.profileId;
}
