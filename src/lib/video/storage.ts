import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { MediaMetadata, VideoArtifact } from './types';

export const VIDEO_ARTIFACT_CATEGORIES = [
  'manifests',
  'scripts',
  'prompts',
  'source-assets',
  'generated-assets',
  'proxies',
  'audio',
  'subtitles',
  'compositions',
  'previews',
  'renders',
  'qa',
  'logs',
] as const;

export type VideoArtifactCategory = (typeof VIDEO_ARTIFACT_CATEGORIES)[number];

export class VideoStorageError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_IDENTIFIER'
      | 'INVALID_STORAGE_KEY'
      | 'INVALID_SOURCE_FILE'
      | 'ARTIFACT_NOT_FOUND'
      | 'ARTIFACT_INTEGRITY_MISMATCH',
    message: string,
  ) {
    super(message);
    this.name = 'VideoStorageError';
  }
}

interface StoreMediaInput {
  projectId: string;
  sceneId?: string;
  manifestVersion: number;
  sourcePath: string;
  category: VideoArtifactCategory;
  kind: 'video' | 'audio' | 'image' | 'subtitle' | 'document' | 'composition' | 'other';
  producingTool: string;
  mediaMetadata: MediaMetadata;
  originalFilename?: string;
  provenance: VideoArtifact['provenance'];
  status?: VideoArtifact['status'];
}

interface StorageOptions {
  rootPath: string;
  id?: () => string;
  now?: () => string;
}

const IDENTIFIER_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

export function assertVideoIdentifier(value: string, label: string): void {
  if (!IDENTIFIER_PATTERN.test(value)) {
    throw new VideoStorageError(
      'INVALID_IDENTIFIER',
      `${label} may contain only letters, numbers, underscores and hyphens`,
    );
  }
}

export function sanitizeMediaFilename(filename: string): string {
  const basename = path.basename(filename).normalize('NFKC');
  const sanitized = basename
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 120);
  return sanitized || 'media';
}

export async function checksumFile(filePath: string): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function extensionFor(input: StoreMediaInput): string {
  if (input.kind === 'video') {
    return input.mediaMetadata.container?.includes('webm') ? '.webm' : '.mp4';
  }
  if (input.kind === 'audio') {
    if (input.mediaMetadata.container?.includes('wav')) return '.wav';
    if (input.mediaMetadata.container?.includes('mp3')) return '.mp3';
    return '.m4a';
  }
  if (input.kind === 'image') {
    return input.mediaMetadata.mimeType === 'image/png' ? '.png' : '.jpg';
  }
  if (input.kind === 'subtitle') return '.srt';
  if (input.kind === 'document' || input.kind === 'composition') return '.json';
  return '.bin';
}

export class VideoAssetStorage {
  private readonly rootPath: string;
  private readonly id: () => string;
  private readonly now: () => string;

  constructor(options: StorageOptions) {
    this.rootPath = path.resolve(options.rootPath);
    this.id = options.id ?? randomUUID;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  get rootDirectory(): string {
    return this.rootPath;
  }

  initializeProject(projectId: string): Record<VideoArtifactCategory, string> {
    assertVideoIdentifier(projectId, 'Project ID');
    const result = {} as Record<VideoArtifactCategory, string>;
    for (const category of VIDEO_ARTIFACT_CATEGORIES) {
      const directory = this.containedPath(projectId, category);
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      result[category] = directory;
    }
    return result;
  }

  async storeMedia(input: StoreMediaInput): Promise<VideoArtifact> {
    assertVideoIdentifier(input.projectId, 'Project ID');
    if (input.sceneId) assertVideoIdentifier(input.sceneId, 'Scene ID');
    if (!Number.isInteger(input.manifestVersion) || input.manifestVersion < 1) {
      throw new VideoStorageError('INVALID_IDENTIFIER', 'Manifest version must be positive');
    }
    if (!path.isAbsolute(input.sourcePath)) {
      throw new VideoStorageError('INVALID_SOURCE_FILE', 'Source media path must be absolute');
    }
    let sourceStats: fs.Stats;
    try {
      sourceStats = fs.lstatSync(input.sourcePath);
    } catch {
      throw new VideoStorageError('INVALID_SOURCE_FILE', 'Source media file does not exist');
    }
    if (!sourceStats.isFile() || sourceStats.isSymbolicLink()) {
      throw new VideoStorageError('INVALID_SOURCE_FILE', 'Source media must be a regular file');
    }

    const artifactId = this.id();
    assertVideoIdentifier(artifactId, 'Artifact ID');
    this.initializeProject(input.projectId);
    const filename = `${artifactId}${extensionFor(input)}`;
    const destination = this.containedPath(input.projectId, input.category, filename);
    const temporary = `${destination}.${process.pid}.tmp`;

    try {
      fs.copyFileSync(input.sourcePath, temporary, fs.constants.COPYFILE_EXCL);
      // Windows requires a writable descriptor for FlushFileBuffers, which is
      // what fsyncSync uses underneath. The file is already a private temp
      // copy, so r+ preserves the same durability boundary on every platform.
      const descriptor = fs.openSync(temporary, 'r+');
      try {
        fs.fsyncSync(descriptor);
      } finally {
        fs.closeSync(descriptor);
      }
      fs.renameSync(temporary, destination);
    } catch (error) {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
      throw error;
    }

    const checksumSha256 = await checksumFile(destination);
    const storageKey = [input.projectId, input.category, filename].join('/');
    return {
      id: artifactId,
      projectId: input.projectId,
      sceneId: input.sceneId,
      manifestVersion: input.manifestVersion,
      createdAt: this.now(),
      producingTool: input.producingTool,
      checksumSha256,
      storageKey,
      originalFilename: input.originalFilename
        ? sanitizeMediaFilename(input.originalFilename)
        : undefined,
      mediaMetadata: { ...input.mediaMetadata, sizeBytes: fs.statSync(destination).size },
      provenance: structuredClone(input.provenance),
      status: input.status ?? 'available',
    };
  }

  async writeTextArtifact(input: {
    projectId: string;
    sceneId?: string;
    manifestVersion: number;
    category: Extract<VideoArtifactCategory, 'manifests' | 'scripts' | 'prompts' | 'subtitles' | 'qa' | 'logs'>;
    text: string;
    extension: '.txt' | '.json' | '.srt' | '.ass' | '.log';
    producingTool: string;
    provenance: VideoArtifact['provenance'];
  }): Promise<VideoArtifact> {
    assertVideoIdentifier(input.projectId, 'Project ID');
    if (input.sceneId) assertVideoIdentifier(input.sceneId, 'Scene ID');
    const artifactId = this.id();
    assertVideoIdentifier(artifactId, 'Artifact ID');
    this.initializeProject(input.projectId);
    const filename = `${artifactId}${input.extension}`;
    const destination = this.containedPath(input.projectId, input.category, filename);
    const temporary = `${destination}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, input.text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, destination);
    const checksumSha256 = await checksumFile(destination);
    return {
      id: artifactId,
      projectId: input.projectId,
      sceneId: input.sceneId,
      manifestVersion: input.manifestVersion,
      createdAt: this.now(),
      producingTool: input.producingTool,
      checksumSha256,
      storageKey: [input.projectId, input.category, filename].join('/'),
      mediaMetadata: {
        mimeType: input.extension === '.json' ? 'application/json' : 'text/plain',
        sizeBytes: fs.statSync(destination).size,
      },
      provenance: structuredClone(input.provenance),
      status: 'available',
    };
  }

  resolveStorageKey(projectId: string, storageKey: string): string {
    assertVideoIdentifier(projectId, 'Project ID');
    if (
      storageKey.includes('\\') ||
      storageKey.startsWith('/') ||
      storageKey.split('/').some((segment) => !segment || segment === '.' || segment === '..')
    ) {
      throw new VideoStorageError('INVALID_STORAGE_KEY', 'Storage key is malformed');
    }
    const segments = storageKey.split('/');
    if (segments[0] !== projectId) {
      throw new VideoStorageError('INVALID_STORAGE_KEY', 'Cross-project artifact access is forbidden');
    }
    const resolved = this.containedPath(...segments);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new VideoStorageError('ARTIFACT_NOT_FOUND', 'Artifact file was not found');
    }
    return resolved;
  }

  private containedPath(...segments: string[]): string {
    const resolved = path.resolve(this.rootPath, ...segments);
    if (resolved !== this.rootPath && !resolved.startsWith(`${this.rootPath}${path.sep}`)) {
      throw new VideoStorageError('INVALID_STORAGE_KEY', 'Resolved path escapes video storage');
    }
    return resolved;
  }
}
