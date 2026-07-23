import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import {
  readVideoJsonBody,
  requireString,
  VideoApiInputError,
  videoApiErrorResponse,
} from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';
import { computeVideoOperationalMetrics } from '@/lib/video/observability';
import type { SupportedScriptDuration } from '@/lib/video/manifestBuilder';

const READ_ROLES = ['viewer', 'editor', 'approver', 'admin', 'orchestrator'] as const;

export async function GET(request: Request): Promise<NextResponse> {
  try {
    authorizeVideoRequest(request, READ_ROLES);
    const projects = getVideoServerRuntime().repository.list();
    return NextResponse.json({
      success: true,
      projects,
      metrics: computeVideoOperationalMetrics(projects),
    });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const actor = authorizeVideoRequest(request, ['editor', 'admin']);
    const body = await readVideoJsonBody(request);
    const editorialPackageId = requireString(body.editorialPackageId, 'editorialPackageId');
    const projectId = body.projectId === undefined
      ? `video-${randomUUID()}`
      : requireString(body.projectId, 'projectId');
    if (![30, 60, 90].includes(body.duration as number)) {
      throw new VideoApiInputError('duration must be 30, 60 or 90');
    }
    let budget: { currency: string; maximumAmount: number } | undefined;
    if (body.budget !== undefined) {
      if (typeof body.budget !== 'object' || body.budget === null || Array.isArray(body.budget)) {
        throw new VideoApiInputError('budget must be an object');
      }
      const value = body.budget as Record<string, unknown>;
      const currency = requireString(value.currency, 'budget.currency', 8).toUpperCase();
      if (typeof value.maximumAmount !== 'number' || !Number.isFinite(value.maximumAmount) || value.maximumAmount <= 0) {
        throw new VideoApiInputError('budget.maximumAmount must be a positive number');
      }
      budget = { currency, maximumAmount: value.maximumAmount };
    }
    const project = getVideoServerRuntime().orchestrator.createProject({
      projectId,
      editorialPackageId,
      duration: body.duration as SupportedScriptDuration,
      actor,
      budget,
    });
    return NextResponse.json({ success: true, project }, { status: 201 });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
