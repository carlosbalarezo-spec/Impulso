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
    const note = workspace.notes.find((record) => record.id === id);
    if (!note) throw new GraphKernelError('EDITORIAL_NOTE_NOT_FOUND', 'Editorial note was not found in scope');
    return NextResponse.json({ ok: true, note, claims: workspace.claims, citations: workspace.citations });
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
    if (!run || run.editorialNoteId !== id) {
      throw new GraphKernelError('EDITORIAL_NOTE_RUN_MISMATCH', 'Editorial note does not match the scoped run');
    }
    const workspace = await application.resolveEditorialReview(actor, command);
    return NextResponse.json({ ok: true, workspace });
  } catch (error) {
    return editorialErrorResponse(error);
  }
}
