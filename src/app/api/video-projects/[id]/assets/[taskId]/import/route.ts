import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { authorizeVideoRequest } from '@/lib/video/apiAuth';
import {
  requirePositiveInteger,
  requireString,
  VideoApiInputError,
  videoApiErrorResponse,
} from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';
import { assertVideoIdentifier, sanitizeMediaFilename } from '@/lib/video/storage';

export const runtime = 'nodejs';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; taskId: string }> },
): Promise<NextResponse> {
  let temporaryPath: string | undefined;
  try {
    const actor = authorizeVideoRequest(request, ['editor', 'admin']);
    const { id, taskId } = await params;
    assertVideoIdentifier(id, 'Project ID');
    assertVideoIdentifier(taskId, 'Task ID');
    const runtime = getVideoServerRuntime();
    const requestBytes = Number(request.headers.get('content-length') ?? '0');
    if (Number.isFinite(requestBytes) && requestBytes > runtime.config.maxUploadBytes + 1024 * 1024) {
      throw new VideoApiInputError('Upload exceeds the configured request limit');
    }
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) {
      throw new VideoApiInputError('A non-empty file field is required');
    }
    if (file.size > runtime.config.maxUploadBytes) {
      throw new VideoApiInputError('Upload exceeds the configured media limit');
    }
    const sceneId = requireString(form.get('sceneId'), 'sceneId');
    assertVideoIdentifier(sceneId, 'Scene ID');
    const expectedRevisionText = requireString(form.get('expectedRevision'), 'expectedRevision', 16);
    const expectedRevision = requirePositiveInteger(Number(expectedRevisionText), 'expectedRevision');
    const license = requireString(form.get('license'), 'license', 500);
    if (form.get('syntheticDisclosureConfirmed') !== 'true') {
      throw new VideoApiInputError('syntheticDisclosureConfirmed must be true');
    }
    const uploadDirectory = path.join(
      /* turbopackIgnore: true */ runtime.config.renderTempPath,
      'manual-imports',
      id,
    );
    fs.mkdirSync(uploadDirectory, { recursive: true, mode: 0o700 });
    temporaryPath = path.join(
      /* turbopackIgnore: true */ uploadDirectory,
      `${randomUUID()}-${sanitizeMediaFilename(file.name || 'upload.bin')}`,
    );
    fs.writeFileSync(
      /* turbopackIgnore: true */ temporaryPath,
      Buffer.from(await file.arrayBuffer()),
      {
      flag: 'wx',
      mode: 0o600,
      },
    );
    const result = await runtime.manualImport.importAsset({
      projectId: id,
      sceneId,
      assetTaskId: taskId,
      expectedProjectRevision: expectedRevision,
      filePath: temporaryPath,
      originalFilename: file.name || 'upload.bin',
      license,
      importedBy: actor.id,
      syntheticDisclosureConfirmed: true,
    });
    return NextResponse.json({
      success: true,
      artifact: result.artifact,
      project: result.project,
    });
  } catch (error) {
    return videoApiErrorResponse(error);
  } finally {
    if (temporaryPath && fs.existsSync(/* turbopackIgnore: true */ temporaryPath)) {
      fs.unlinkSync(/* turbopackIgnore: true */ temporaryPath);
    }
  }
}
