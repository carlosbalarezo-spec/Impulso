import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GraphKernelError } from '../types';
import { cloneJson, isJsonObject } from '../validation';
import type {
  PersistenceConfig,
  PersistentDatabaseDocument,
} from './types';

export class LocalJsonDatabase {
  constructor(private readonly config: PersistenceConfig) {}

  initialize(): void {
    this.assertConfig();
    const parent = path.dirname(this.config.filePath);
    try {
      if (fs.existsSync(parent) && !fs.statSync(parent).isDirectory()) {
        throw new GraphKernelError('PERSISTENCE_UNAVAILABLE', `Database parent is not a directory: ${parent}`);
      }
      fs.mkdirSync(parent, { recursive: true });
      if (!fs.existsSync(this.config.filePath)) {
        this.writeDocument(createEmptyDocument());
      } else {
        this.readDocument();
      }
    } catch (error) {
      if (error instanceof GraphKernelError) throw error;
      throw new GraphKernelError('PERSISTENCE_UNAVAILABLE', `Database is unavailable: ${String(error)}`);
    }
  }

  readDocument(): PersistentDatabaseDocument {
    this.assertConfig();
    try {
      const raw = fs.readFileSync(this.config.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as unknown;
      if (!isPersistentDatabaseDocument(parsed)) {
        throw new GraphKernelError('PERSISTENCE_CORRUPTED', 'Persistent database document is invalid');
      }
      return cloneJson(parsed);
    } catch (error) {
      if (error instanceof GraphKernelError) throw error;
      throw new GraphKernelError('PERSISTENCE_CORRUPTED', `Cannot read persistent database: ${String(error)}`);
    }
  }

  writeDocument(document: PersistentDatabaseDocument): void {
    this.assertConfig();
    const parent = path.dirname(this.config.filePath);
    fs.mkdirSync(parent, { recursive: true });
    const tempPath = path.join(parent, `${path.basename(this.config.filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`);
    fs.writeFileSync(tempPath, `${JSON.stringify(document, null, 2)}\n`, 'utf-8');
    fs.renameSync(tempPath, this.config.filePath);
  }

  transaction<T>(mutate: (document: PersistentDatabaseDocument) => T): T {
    const document = this.readDocument();
    const result = mutate(document);
    this.writeDocument(document);
    return result;
  }

  now(): string {
    return (this.config.now ?? (() => new Date().toISOString()))();
  }

  private assertConfig(): void {
    if (!this.config.filePath || !this.config.filePath.trim()) {
      throw new GraphKernelError('INVALID_PERSISTENCE_CONFIG', 'Persistence filePath is required');
    }
  }
}

export function createEmptyDocument(): PersistentDatabaseDocument {
  return {
    schemaVersion: 0,
    migrations: [],
    graphDefinitions: [],
    graphRuns: [],
    nodeRuns: [],
    events: [],
    checkpoints: [],
    reviewTasks: [],
    idempotencyRecords: [],
    modelCalls: [],
    toolCalls: [],
    usageRecords: [],
    logs: [],
    spans: [],
    archivedRunIds: [],
  };
}

function isPersistentDatabaseDocument(value: unknown): value is PersistentDatabaseDocument {
  if (!isJsonObject(value)) return false;
  return (
    typeof value.schemaVersion === 'number' &&
    Array.isArray(value.migrations) &&
    Array.isArray(value.graphDefinitions) &&
    Array.isArray(value.graphRuns) &&
    Array.isArray(value.nodeRuns) &&
    Array.isArray(value.events) &&
    Array.isArray(value.checkpoints) &&
    Array.isArray(value.reviewTasks) &&
    Array.isArray(value.idempotencyRecords) &&
    Array.isArray(value.modelCalls) &&
    Array.isArray(value.toolCalls) &&
    Array.isArray(value.usageRecords) &&
    Array.isArray(value.logs) &&
    Array.isArray(value.spans) &&
    Array.isArray(value.archivedRunIds)
  );
}

export function hashJson(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
