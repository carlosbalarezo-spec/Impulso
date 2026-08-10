import { NextResponse, type NextRequest } from 'next/server';
import {
  commandBody,
  editorialContext,
  editorialErrorResponse,
  requireProfileId,
  withoutCommand,
} from './shared';
import { GraphKernelError } from '@/lib/graph-kernel';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const profileId = requireProfileId(request);
    const { actor, application, persistence } = await editorialContext(request, 'owner');
    return NextResponse.json({
      ok: true,
      persistence,
      workspace: await application.retrieveWorkspace(actor, profileId),
    });
  } catch (error) {
    return editorialErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await commandBody(request);
    if (typeof body.command !== 'string') throw new GraphKernelError('INVALID_EDITORIAL_COMMAND', 'command is required');
    const purpose = body.command === 'start_editorial_run' ? 'owner' : 'reviewer';
    const { actor, application, persistence } = await editorialContext(request, purpose);
    const command = withoutCommand(body);
    const workspace = body.command === 'start_editorial_run'
      ? await application.startRun(actor, command)
      : body.command === 'resolve_corroboration'
        ? await application.resolveCorroboration(actor, command)
        : body.command === 'resolve_editorial_review'
          ? await application.resolveEditorialReview(actor, command)
          : body.command === 'resolve_script_review'
            ? await application.resolveScriptReview(actor, command)
            : undefined;
    if (!workspace) throw new GraphKernelError('EDITORIAL_COMMAND_NOT_ALLOWED', `Command ${body.command} is not allowed`);
    return NextResponse.json({ ok: true, persistence, workspace });
  } catch (error) {
    return editorialErrorResponse(error);
  }
}
