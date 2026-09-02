import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError, isJsonObject } from '@/lib/graph-kernel';
import { getProductionServerRuntime, resolveProductionActor } from '@/lib/production-workflow/serverRuntime';

export async function productionContext(request: NextRequest, purpose: 'owner' | 'reviewer') {
  const actor = await resolveProductionActor(request, purpose);
  const { application, openMontageHandoff, persistence } = await getProductionServerRuntime(actor);
  return { actor, application, openMontageHandoff, persistence };
}

export function requireProfileId(request: NextRequest): string {
  const profileId = request.nextUrl.searchParams.get('profileId')?.trim();
  if (!profileId) throw new GraphKernelError('INVALID_PRODUCTION_COMMAND', 'profileId is required');
  return profileId;
}

export async function commandBody(request: NextRequest): Promise<Record<string, unknown>> {
  const body = await request.json() as unknown;
  if (!isJsonObject(body)) throw new GraphKernelError('INVALID_PRODUCTION_COMMAND', 'A JSON command is required');
  return body;
}

export function withoutCommand(body: Record<string, unknown>) { return Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'command')); }

export function productionErrorResponse(error: unknown) {
  const safe = error instanceof GraphKernelError ? error : new GraphKernelError('PRODUCTION_REQUEST_FAILED', 'The production request could not be completed');
  const status = safe.code === 'AUTHENTICATED_ACTOR_REQUIRED' ? 401 : safe.code === 'REVIEW_ROLE_REQUIRED' ? 403 : safe.code.includes('DATABASE') || safe.code.includes('MIGRATION') ? 503 : safe.code.endsWith('_NOT_FOUND') ? 404 : safe.recoverable ? 409 : 400;
  return NextResponse.json({ ok: false, error: { code: safe.code, message: safe.message } }, { status });
}
