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
  { params }: { params: Promise<{ id: string; taskId: string }> },
): Promise<NextResponse> {
  try {
    authorizeVideoRequest(request, ['editor', 'admin', 'orchestrator']);
    const { id, taskId } = await params;
    const body = await readVideoJsonBody(request);
    const expectedRevision = requirePositiveInteger(body.expectedRevision, 'expectedRevision');
    const project = getVideoServerRuntime().orchestrator.retryTask(
      id,
      taskId,
      expectedRevision,
    );
    return NextResponse.json({ success: true, project });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
