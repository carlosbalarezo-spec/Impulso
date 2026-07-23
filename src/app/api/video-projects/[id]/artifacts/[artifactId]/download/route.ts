import fs from 'node:fs';
import { Readable } from 'node:stream';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import { videoApiErrorResponse } from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';
import {
  checksumFile,
  sanitizeMediaFilename,
  VideoStorageError,
} from '@/lib/video/storage';

const READ_ROLES = ['viewer', 'editor', 'approver', 'admin', 'orchestrator'] as const;

export const runtime = 'nodejs';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; artifactId: string }> },
): Promise<Response> {
  try {
    authorizeVideoRequest(request, READ_ROLES);
    const { id, artifactId } = await params;
    const { repository, storage } = getVideoServerRuntime();
    const project = repository.require(id);
    const artifact = project.artifacts.find((item) => item.id === artifactId);
    if (!artifact || artifact.status !== 'available') {
      throw new VideoStorageError('ARTIFACT_NOT_FOUND', 'Available artifact was not found');
    }
    const filePath = storage.resolveStorageKey(project.id, artifact.storageKey);
    if (await checksumFile(filePath) !== artifact.checksumSha256) {
      throw new VideoStorageError(
        'ARTIFACT_INTEGRITY_MISMATCH',
        'Artifact checksum does not match its immutable record',
      );
    }
    const exportRecord = [...project.exports].reverse().find((item) =>
      item.artifactId === artifact.id && item.renderChecksumSha256 === artifact.checksumSha256,
    );
    const filename = sanitizeMediaFilename(
      exportRecord?.filename ?? artifact.originalFilename ?? `${artifact.id}.bin`,
    );
    const nodeStream = fs.createReadStream(filePath);
    const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
    return new Response(webStream, {
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(fs.statSync(filePath).size),
        'Content-Type': artifact.mediaMetadata.mimeType ?? 'application/octet-stream',
        ETag: `"${artifact.checksumSha256}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
