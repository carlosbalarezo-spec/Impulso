import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import {
  readVideoJsonBody,
  requirePositiveInteger,
  requireString,
  VideoApiInputError,
  videoApiErrorResponse,
} from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const actor = authorizeVideoRequest(request, ['approver', 'admin']);
    const { id } = await params;
    const body = await readVideoJsonBody(request);
    const expectedRevision = requirePositiveInteger(body.expectedRevision, 'expectedRevision');
    const notes = requireString(body.notes, 'notes', 2000);
    const current = getVideoServerRuntime().repository.require(id);
    const report = typeof body.qaReportId === 'string'
      ? current.qaReports.find((item) => item.id === body.qaReportId)
      : current.qaReports.at(-1);
    if (!report) throw new VideoApiInputError('A QA report is required');
    const renderJobId = typeof body.renderJobId === 'string' ? body.renderJobId : report.renderJobId;
    const project = getVideoServerRuntime().governance.approve({
      projectId: id,
      renderJobId,
      qaReportId: report.id,
      reviewer: actor.id,
      reviewerRole: actor.role === 'approver' ? 'approver' : 'admin',
      notes,
      expectedRevision,
    });
    return NextResponse.json({ success: true, project, review: project.humanReviews.at(-1) });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
