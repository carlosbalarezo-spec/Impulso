import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError } from '@/lib/graph-kernel';
import { commandBody, productionContext, productionErrorResponse, requireProfileId, withoutCommand } from './shared';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const profileId = requireProfileId(request);
    const { actor, application, persistence } = await productionContext(request, 'owner');
    return NextResponse.json({ ok: true, persistence, workspace: await application.retrieveWorkspace(actor, profileId) });
  } catch (error) { return productionErrorResponse(error); }
}

export async function POST(request: NextRequest) {
  try {
    const body = await commandBody(request);
    if (typeof body.command !== 'string') throw new GraphKernelError('INVALID_PRODUCTION_COMMAND', 'command is required');
    const purpose = body.command === 'start_production_run' ? 'owner' : 'reviewer';
    const { actor, application, persistence } = await productionContext(request, purpose);
    const command = withoutCommand(body);
    const workspace = body.command === 'start_production_run'
      ? await application.startRun(actor, command)
      : body.command === 'resolve_production_plan'
        ? await application.resolvePlanReview(actor, command)
        : body.command === 'submit_production_media'
          ? await application.submitMedia(actor, command)
          : body.command === 'resolve_final_media_review'
            ? await application.resolveFinalReview(actor, command)
            : undefined;
    if (!workspace) throw new GraphKernelError('PRODUCTION_COMMAND_NOT_ALLOWED', `Command ${body.command} is not allowed`);
    return NextResponse.json({ ok: true, persistence, workspace });
  } catch (error) { return productionErrorResponse(error); }
}
