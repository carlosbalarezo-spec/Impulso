import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import { videoApiErrorResponse } from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';

export const runtime = 'nodejs';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; jobId: string }> },
): Promise<NextResponse> {
  try {
    authorizeVideoRequest(request, ['editor', 'admin', 'orchestrator']);
    const { id, jobId } = await params;
    getVideoServerRuntime().render.cancel(id, jobId);
    return NextResponse.json({ success: true, cancelRequested: true, renderJobId: jobId });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
