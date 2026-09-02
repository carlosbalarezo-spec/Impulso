import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError } from '@/lib/graph-kernel';
import { productionContext, productionErrorResponse } from '../../shared';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GraphKernelError('INVALID_PRODUCTION_COMMAND', 'A JSON export command is required');
    const { profileId, graphRunId } = body as Record<string, unknown>;
    if (typeof profileId !== 'string' || typeof graphRunId !== 'string') throw new GraphKernelError('INVALID_PRODUCTION_COMMAND', 'profileId and graphRunId are required');
    const { actor, openMontageHandoff } = await productionContext(request, 'reviewer');
    const result = await openMontageHandoff.exportPackage(actor, { profileId, graphRunId });
    return new NextResponse(result.json, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${result.fileName}"`,
        'X-Content-SHA256': result.sha256,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) { return productionErrorResponse(error); }
}
