import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GraphKernelError, cloneJson, isJsonObject } from '../../graph-kernel';
import {
  createEmptyProfileAnamnesisDocument,
  type ProfileAnamnesisDocumentStore,
} from '../repository';
import {
  PROFILE_ANAMNESIS_SCHEMA_VERSION,
  type ProfileAnamnesisDocument,
} from '../types';

/** Deterministic restoration infrastructure only. Never configure this as product persistence. */
export class TestFileProfileAnamnesisDocumentStore implements ProfileAnamnesisDocumentStore {
  constructor(private readonly filePath: string) {}

  async initialize(): Promise<void> {
    this.assertPath();
    const parent = path.dirname(this.filePath);
    fs.mkdirSync(parent, { recursive: true });
    if (!fs.existsSync(this.filePath)) this.write(createEmptyProfileAnamnesisDocument());
    else await this.read();
  }

  async read(): Promise<ProfileAnamnesisDocument> {
    this.assertPath();
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as unknown;
      if (!isDocument(parsed)) {
        throw new GraphKernelError('PROFILE_PERSISTENCE_CORRUPTED', 'Phase 3 test document is invalid');
      }
      return cloneJson(parsed);
    } catch (error) {
      if (error instanceof GraphKernelError) throw error;
      throw new GraphKernelError('PROFILE_PERSISTENCE_UNAVAILABLE', `Cannot read test persistence: ${String(error)}`);
    }
  }

  async transaction<T>(mutate: (document: ProfileAnamnesisDocument) => T | Promise<T>): Promise<T> {
    const document = await this.read();
    const result = await mutate(document);
    this.write(document);
    return cloneJson(result);
  }

  private write(document: ProfileAnamnesisDocument): void {
    const parent = path.dirname(this.filePath);
    const tempPath = path.join(
      parent,
      `${path.basename(this.filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`,
    );
    fs.writeFileSync(tempPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    fs.renameSync(tempPath, this.filePath);
  }

  private assertPath(): void {
    if (!this.filePath.trim()) {
      throw new GraphKernelError('INVALID_PROFILE_PERSISTENCE_CONFIG', 'Test persistence filePath is required');
    }
  }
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

