import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import {
  readVideoJsonBody,
  requirePositiveInteger,
  VideoApiInputError,
  videoApiErrorResponse,
} from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';
import type { VideoProjectManifest } from '@/lib/video/types';

const READ_ROLES = ['viewer', 'editor', 'approver', 'admin', 'orchestrator'] as const;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    authorizeVideoRequest(request, READ_ROLES);
    const { id } = await params;
    const project = getVideoServerRuntime().repository.require(id);
    return NextResponse.json({ success: true, project });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const actor = authorizeVideoRequest(request, ['editor', 'admin']);
    const { id } = await params;
    const body = await readVideoJsonBody(request);
    const expectedRevision = requirePositiveInteger(body.expectedRevision, 'expectedRevision');
    if (typeof body.manifest !== 'object' || body.manifest === null || Array.isArray(body.manifest)) {
      throw new VideoApiInputError('manifest must be an object');
    }
    const project = getVideoServerRuntime().orchestrator.reviseManifest(
      id,
      body.manifest as VideoProjectManifest,
      actor,
      expectedRevision,
    );
    return NextResponse.json({ success: true, project });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
