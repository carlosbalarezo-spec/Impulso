import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError } from '@/lib/graph-kernel';
import { parseResolveEditorialReviewCommand } from '@/lib/editorial-workflow';
import { commandBody, editorialContext, editorialErrorResponse, withoutCommand } from '../../editorial-workflow/shared';

export const runtime = 'nodejs';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const profileId = request.nextUrl.searchParams.get('profileId')?.trim();
    if (!profileId) throw new GraphKernelError('INVALID_EDITORIAL_COMMAND', 'profileId is required');
    const { id } = await params;
    const { actor, application } = await editorialContext(request, 'owner');
    const workspace = await application.retrieveWorkspace(actor, profileId);
    const script = workspace.scriptDrafts.find((record) => record.id === id)
      ?? workspace.scriptVersions.find((record) => record.id === id);
    if (!script) throw new GraphKernelError('SCRIPT_NOT_FOUND', 'Script was not found in scope');
    return NextResponse.json({ ok: true, script });
  } catch (error) {
    return editorialErrorResponse(error);
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = await commandBody(request);
    const command = parseResolveEditorialReviewCommand(withoutCommand(body));
    const { id } = await params;
    const { actor, application } = await editorialContext(request, 'reviewer');
    const current = await application.retrieveWorkspace(actor, command.profileId);
    const run = current.runs.find((record) => record.id === command.graphRunId);
    if (!run || run.scriptDraftId !== id) {
      throw new GraphKernelError('SCRIPT_RUN_MISMATCH', 'Script does not match the scoped editorial run');
    }
    const workspace = await application.resolveScriptReview(actor, command);
    return NextResponse.json({ ok: true, workspace });
  } catch (error) {
    return editorialErrorResponse(error);
  }
}
