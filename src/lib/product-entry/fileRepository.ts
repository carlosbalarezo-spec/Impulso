import crypto from 'crypto';
import { GraphKernelError } from '../graph-kernel';
import type { PortableManifest, PortableManifestEntry } from './types';

export const IMPULSE_DIRECTORY_STRUCTURE = [
  'assets',
  'sources',
  'evidence',
  'editorial-packages',
  'approved-scripts',
  'production-packages',
  'media-versions',
  'snapshots',
] as const;

export interface FileReplica {
  readonly id: 'local' | 'drive';
  read(stableId: string): Promise<Uint8Array | undefined>;
  write(entry: PortableManifestEntry, content: Uint8Array): Promise<void>;
  verify(entry: PortableManifestEntry): Promise<boolean>;
}
export interface SyncCheckpoint {
  completedStableIds: string[];
}

export interface SyncConflict {
  stableId: string;
  local: PortableManifestEntry;
  drive: PortableManifestEntry;
  resolution: 'REQUIERE_REVISION';
}

export function sha256(content: Uint8Array): `sha256:${string}` {
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}

export function mergeReplicaEntries(
  local: readonly PortableManifestEntry[],
  drive: readonly PortableManifestEntry[],
): { merged: PortableManifestEntry[]; conflicts: SyncConflict[] } {
  const merged = new Map<string, PortableManifestEntry>();
  const conflicts: SyncConflict[] = [];
  for (const entry of [...local, ...drive]) {
    const existing = merged.get(entry.stableId);
    if (!existing) { merged.set(entry.stableId, entry); continue; }
    if (existing.checksum === entry.checksum) {
      merged.set(entry.stableId, existing.version >= entry.version ? existing : entry);
      continue;
    }
    conflicts.push({
      stableId: entry.stableId,
      local: local.find((candidate) => candidate.stableId === entry.stableId) ?? existing,
      drive: drive.find((candidate) => candidate.stableId === entry.stableId) ?? entry,
      resolution: 'REQUIERE_REVISION',
    });
  }
  return { merged: [...merged.values()], conflicts };
}

export async function synchronizeManifest(
  manifest: PortableManifest,
  source: FileReplica,
  target: FileReplica,
  checkpoint: SyncCheckpoint = { completedStableIds: [] },
): Promise<SyncCheckpoint> {
  const completed = new Set(checkpoint.completedStableIds);
  for (const entry of manifest.entries) {
    if (completed.has(entry.stableId) && await target.verify(entry)) continue;
    const content = await source.read(entry.stableId);
    if (!content || sha256(content) !== entry.checksum) {
      throw new GraphKernelError('FILE_REPLICA_SOURCE_INVALID', `Source checksum failed for ${entry.stableId}`);
    }
    await target.write(entry, content);
    if (!await target.verify(entry)) {
      throw new GraphKernelError('FILE_REPLICA_VERIFICATION_FAILED', `Target verification failed for ${entry.stableId}`);
    }
    completed.add(entry.stableId);
  }
  return { completedStableIds: [...completed] };
}
