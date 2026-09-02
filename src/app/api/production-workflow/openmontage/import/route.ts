import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError } from '@/lib/graph-kernel';
import type { OpenMontageArtifactRole } from '@/lib/production-workflow/types';
import { productionContext, productionErrorResponse } from '../../shared';

export const runtime = 'nodejs';

const FILE_FIELDS: Array<{ field: string; role: OpenMontageArtifactRole; maximum: number }> = [
  { field: 'finalVideo', role: 'final_video', maximum: 200 * 1024 * 1024 },
  { field: 'captions', role: 'captions', maximum: 2 * 1024 * 1024 },
  { field: 'thumbnail', role: 'thumbnail', maximum: 20 * 1024 * 1024 },
  { field: 'assetManifest', role: 'asset_manifest', maximum: 5 * 1024 * 1024 },
  { field: 'qaReport', role: 'qa_report', maximum: 5 * 1024 * 1024 },
];

export async function POST(request: NextRequest) {
  let temporaryDirectory: string | undefined;
  try {
    const form = await request.formData();
    const commandId = requiredText(form, 'commandId');
    const profileId = requiredText(form, 'profileId');
    const graphRunId = requiredText(form, 'graphRunId');
    const reviewTaskId = requiredText(form, 'reviewTaskId');
    const manifestFile = requiredFile(form, 'resultManifest', 2 * 1024 * 1024);
    let manifest: unknown;
    try { manifest = JSON.parse(await manifestFile.text()) as unknown; }
    catch { throw new GraphKernelError('INVALID_VIDEO_RESULT_MANIFEST', 'VideoResultManifest must be valid JSON'); }
    temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'impulso-openmontage-'));
    const files = [];
    for (const definition of FILE_FIELDS) {
      const file = requiredFile(form, definition.field, definition.maximum);
      const destination = path.join(/* turbopackIgnore: true */ temporaryDirectory, `${definition.role}${path.extname(file.name).toLowerCase() || '.bin'}`);
      await fs.writeFile(destination, new Uint8Array(await file.arrayBuffer()), { mode: 0o600, flag: 'wx' });
      files.push({ role: definition.role, fileName: file.name, mimeType: file.type || undefined, absolutePath: destination });
    }
    const { actor, openMontageHandoff, persistence } = await productionContext(request, 'reviewer');
    const workspace = await openMontageHandoff.importResult(actor, { commandId, profileId, graphRunId, reviewTaskId, manifest, files });
    return NextResponse.json({ ok: true, persistence, workspace });
  } catch (error) { return productionErrorResponse(error); }
  finally { if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined); }
}

function requiredText(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== 'string' || !value.trim() || value.length > 240) throw new GraphKernelError('INVALID_PRODUCTION_COMMAND', `${name} is required`);
  return value.trim();
}

function requiredFile(form: FormData, name: string, maximum: number): File {
  const value = form.get(name);
  if (!(value instanceof File) || !value.name || value.size < 1 || value.size > maximum) throw new GraphKernelError('OPENMONTAGE_UPLOAD_INVALID', `${name} must be a non-empty file no larger than ${maximum} bytes`);
  return value;
}
