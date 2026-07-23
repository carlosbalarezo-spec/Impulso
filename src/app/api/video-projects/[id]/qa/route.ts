import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import { videoApiErrorResponse } from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    authorizeVideoRequest(request, ['viewer', 'editor', 'approver', 'admin', 'orchestrator']);
    const { id } = await params;
    const project = getVideoServerRuntime().repository.require(id);
    return NextResponse.json({ success: true, reports: project.qaReports });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
