import { NextResponse, type NextRequest } from 'next/server';
import { editorialContext, editorialErrorResponse, requireProfileId } from '../editorial-workflow/shared';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const profileId = requireProfileId(request);
    const { actor, application } = await editorialContext(request, 'owner');
    const workspace = await application.retrieveWorkspace(actor, profileId);
    return NextResponse.json({ ok: true, drafts: workspace.scriptDrafts, versions: workspace.scriptVersions });
  } catch (error) {
    return editorialErrorResponse(error);
  }
}
