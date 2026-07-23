import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import {
  readVideoJsonBody,
  requirePositiveInteger,
  VideoApiInputError,
  videoApiErrorResponse,
} from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    authorizeVideoRequest(request, ['editor', 'admin', 'orchestrator']);
    const { id } = await params;
    const body = await readVideoJsonBody(request);
    const expectedRevision = requirePositiveInteger(body.expectedRevision, 'expectedRevision');
    const current = getVideoServerRuntime().repository.require(id);
    const renderJobId = typeof body.renderJobId === 'string'
      ? body.renderJobId
      : [...current.renderJobs].reverse().find((job) => job.status === 'completed')?.id;
    if (!renderJobId) throw new VideoApiInputError('A completed renderJobId is required');
    const project = await getVideoServerRuntime().qa.run(id, renderJobId, expectedRevision);
    return NextResponse.json({ success: true, project, report: project.qaReports.at(-1) });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
