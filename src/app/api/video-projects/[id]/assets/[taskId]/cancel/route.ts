import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import { videoApiErrorResponse } from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';
import { OrchestrationError } from '@/lib/video/orchestrator';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; taskId: string }> },
): Promise<NextResponse> {
  try {
    authorizeVideoRequest(request, ['editor', 'admin', 'orchestrator']);
    const { id, taskId } = await params;
    const cancelled = getVideoServerRuntime().orchestrator.cancelTask(id, taskId);
    if (!cancelled) {
      throw new OrchestrationError('TASK_NOT_RUNNABLE', 'Task is not active on this server process');
    }
    return NextResponse.json({ success: true, cancelled: true });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
