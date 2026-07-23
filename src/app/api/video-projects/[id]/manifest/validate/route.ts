import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import { videoApiErrorResponse } from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';
import { validateVideoManifest } from '@/lib/video/stateMachine';
import { validateTaskGraph } from '@/lib/video/orchestrator';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    authorizeVideoRequest(request, ['editor', 'approver', 'admin', 'orchestrator']);
    const { id } = await params;
    const project = getVideoServerRuntime().repository.require(id);
    const manifest = validateVideoManifest(project.manifest);
    const taskGraph = validateTaskGraph(project);
    return NextResponse.json({
      success: true,
      validation: {
        valid: manifest.valid && taskGraph.valid,
        errors: [...manifest.errors, ...taskGraph.errors],
        warnings: manifest.warnings,
        runnableTaskIds: taskGraph.runnableTaskIds,
      },
    });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
