import { GraphKernelError, cloneJson } from '../graph-kernel';
import type { ProductionDocument, ProductionScope } from './types';
import { PRODUCTION_SCHEMA_VERSION } from './types';
import { assertProductionDocument, assertProductionScope } from './validation';

export interface ProductionDocumentStore {
  initialize(): Promise<void>;
  read(): Promise<ProductionDocument>;
  transaction<T>(mutate: (document: ProductionDocument) => T | Promise<T>): Promise<T>;
}

export interface ProductionRepository {
  initialize(): Promise<void>;
  read(scope: ProductionScope): Promise<ProductionDocument>;
  transaction<T>(scope: ProductionScope, mutate: (document: ProductionDocument) => T | Promise<T>): Promise<T>;
}

export function createEmptyProductionDocument(): ProductionDocument {
  return { schemaVersion: PRODUCTION_SCHEMA_VERSION, runs: [], packages: [], mediaOutputs: [], qaReports: [], approvedMediaVersions: [], handoffs: [], commandReceipts: [] };
}

export class InMemoryProductionDocumentStore implements ProductionDocumentStore {
  private document = createEmptyProductionDocument();
  async initialize(): Promise<void> {}
  async read(): Promise<ProductionDocument> { return cloneJson(this.document); }
  async transaction<T>(mutate: (document: ProductionDocument) => T | Promise<T>): Promise<T> {
    const working = cloneJson(this.document);
    const result = await mutate(working);
    assertProductionDocument(working);
    this.document = working;
    return cloneJson(result);
  }
}

export class DocumentProductionRepository implements ProductionRepository {
  constructor(private readonly store: ProductionDocumentStore) {}
  async initialize(): Promise<void> { await this.store.initialize(); assertProductionDocument(await this.store.read()); }
  async read(scope: ProductionScope): Promise<ProductionDocument> { assertProductionScope(scope); return scoped(await this.store.read(), scope); }
  async transaction<T>(scope: ProductionScope, mutate: (document: ProductionDocument) => T | Promise<T>): Promise<T> {
    assertProductionScope(scope);
    return this.store.transaction(async (document) => {
      assertProductionDocument(document);
      const before = outsideFingerprint(document, scope);
      const result = await mutate(document);
      assertProductionDocument(document);
      if (outsideFingerprint(document, scope) !== before) throw new GraphKernelError('PRODUCTION_SCOPE_VIOLATION', 'A production transaction attempted to mutate another tenant or profile');
      return result;
    });
  }
}

function scoped(document: ProductionDocument, scope: ProductionScope): ProductionDocument {
  const filter = <T extends { tenantId: string; profileId: string }>(records: T[]) => records.filter((record) => record.tenantId === scope.tenantId && record.profileId === scope.profileId);
  return {
    schemaVersion: document.schemaVersion,
    runs: filter(document.runs), packages: filter(document.packages), mediaOutputs: filter(document.mediaOutputs),
    qaReports: filter(document.qaReports), approvedMediaVersions: filter(document.approvedMediaVersions),
    handoffs: filter(document.handoffs),
    commandReceipts: document.commandReceipts.filter((record) => record.tenantId === scope.tenantId && record.profileId === scope.profileId && record.userId === scope.userId),
  };
}

function outsideFingerprint(document: ProductionDocument, scope: ProductionScope): string {
  const outside = <T extends { tenantId: string; profileId: string }>(records: T[]) => records.filter((record) => record.tenantId !== scope.tenantId || record.profileId !== scope.profileId);
  return JSON.stringify({
    runs: outside(document.runs), packages: outside(document.packages), mediaOutputs: outside(document.mediaOutputs),
    qaReports: outside(document.qaReports), approvedMediaVersions: outside(document.approvedMediaVersions),
    handoffs: outside(document.handoffs),
    commandReceipts: document.commandReceipts.filter((record) => record.tenantId !== scope.tenantId || record.profileId !== scope.profileId || record.userId !== scope.userId),
  });
}
