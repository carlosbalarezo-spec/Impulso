import fs from 'node:fs';
import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';
import { GraphKernelError } from '@/lib/graph-kernel';
import { productionContext, productionErrorResponse, requireProfileId } from '../../../shared';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, context: { params: Promise<{ artifactId: string }> }) {
  try {
    const profileId = requireProfileId(request);
    const graphRunId = request.nextUrl.searchParams.get('graphRunId')?.trim();
    if (!graphRunId) throw new GraphKernelError('INVALID_PRODUCTION_COMMAND', 'graphRunId is required');
    const { artifactId } = await context.params;
    const { actor, openMontageHandoff } = await productionContext(request, 'owner');
    const artifact = await openMontageHandoff.resolveArtifact(actor, profileId, graphRunId, artifactId);
    const range = parseRange(request.headers.get('range'), artifact.sizeBytes);
    const start = range?.start ?? 0;
    const end = range?.end ?? artifact.sizeBytes - 1;
    const length = end - start + 1;
    const stream = Readable.toWeb(fs.createReadStream(artifact.absolutePath, { start, end })) as ReadableStream<Uint8Array>;
    return new Response(stream, {
      status: range ? 206 : 200,
      headers: {
        'Content-Type': artifact.mimeType,
        'Content-Length': String(length),
        'Content-Disposition': `${artifact.mimeType === 'video/mp4' ? 'inline' : 'attachment'}; filename="${artifact.fileName}"`,
        'Accept-Ranges': 'bytes',
        ...(range ? { 'Content-Range': `bytes ${start}-${end}/${artifact.sizeBytes}` } : {}),
        'ETag': `"sha256-${artifact.sha256}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) { return productionErrorResponse(error); }
}

function parseRange(value: string | null, size: number): { start: number; end: number } | undefined {
  if (!value) return undefined;
  const match = /^bytes=(\d+)-(\d*)$/.exec(value);
  if (!match) throw new GraphKernelError('OPENMONTAGE_RANGE_INVALID', 'Only one bounded byte range is supported');
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end >= size) throw new GraphKernelError('OPENMONTAGE_RANGE_INVALID', 'Requested byte range is outside the artifact');
  return { start, end };
}
