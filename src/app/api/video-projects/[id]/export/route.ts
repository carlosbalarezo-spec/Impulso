import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import {
  readVideoJsonBody,
  requirePositiveInteger,
  videoApiErrorResponse,
} from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const actor = authorizeVideoRequest(request, ['admin']);
    const { id } = await params;
    const body = await readVideoJsonBody(request);
    const expectedRevision = requirePositiveInteger(body.expectedRevision, 'expectedRevision');
    const project = getVideoServerRuntime().governance.exportApproved({
      projectId: id,
      exportedBy: actor.id,
      expectedRevision,
    });
    return NextResponse.json({ success: true, project, export: project.exports.at(-1) });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
