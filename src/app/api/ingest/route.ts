import { NextResponse, type NextRequest } from 'next/server';
import { commandBody, editorialContext, editorialErrorResponse } from '../editorial-workflow/shared';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const { actor, application, persistence } = await editorialContext(request, 'owner');
    const workspace = await application.startRun(actor, await commandBody(request));
    return NextResponse.json({ ok: true, persistence, workspace }, { status: 201 });
  } catch (error) {
    return editorialErrorResponse(error);
  }
}
