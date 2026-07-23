import { NextResponse } from 'next/server';
import { ManifestBuildError } from './manifestBuilder';
import { OrchestrationError } from './orchestrator';
import { VideoApiAuthError } from './apiAuth';
import { VideoRepositoryError } from './repository';
import { MediaValidationError } from './ffmpeg';
import { VideoStorageError } from './storage';
import { VideoQAError } from './qa';
import { VideoGovernanceError } from './governance';
import { VideoRenderError } from './renderService';

export class VideoApiInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VideoApiInputError';
  }
}

export async function readVideoJsonBody(
  request: Request,
  maximumBytes = 1024 * 1024,
): Promise<Record<string, unknown>> {
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw new VideoApiInputError('Request body exceeds the configured limit');
  }
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    throw new VideoApiInputError('Request body must be valid JSON');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new VideoApiInputError('Request body must be a JSON object');
  }
  return value as Record<string, unknown>;
}

export function requireString(
  value: unknown,
  label: string,
  maximumLength = 128,
): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maximumLength) {
    throw new VideoApiInputError(`${label} must be a non-empty string`);
  }
  return value.trim();
}

export function requirePositiveInteger(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new VideoApiInputError(`${label} must be a positive integer`);
  }
  return value as number;
}

export function videoApiErrorResponse(error: unknown): NextResponse {
  if (error instanceof VideoApiAuthError) {
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status: error.status },
    );
  }
  if (error instanceof VideoApiInputError) {
    return NextResponse.json(
      { success: false, error: error.message, code: 'INVALID_REQUEST' },
      { status: 400 },
    );
  }
  if (error instanceof VideoRepositoryError) {
    const status = error.code === 'PROJECT_NOT_FOUND'
      ? 404
      : error.code === 'REVISION_CONFLICT' || error.code === 'PROJECT_EXISTS'
        ? 409
        : error.code === 'CORRUPT_STORE' || error.code === 'UNSUPPORTED_SCHEMA'
          ? 503
          : 400;
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status },
    );
  }
  if (error instanceof OrchestrationError) {
    const status = error.code.endsWith('NOT_FOUND')
      ? 404
      : error.code === 'ADAPTER_UNAVAILABLE'
        ? 503
        : 409;
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status },
    );
  }
  if (error instanceof VideoStorageError) {
    const status = error.code === 'ARTIFACT_NOT_FOUND'
      ? 404
      : error.code === 'ARTIFACT_INTEGRITY_MISMATCH'
        ? 409
        : 400;
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status },
    );
  }
  if (error instanceof ManifestBuildError || error instanceof MediaValidationError) {
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status: 400 },
    );
  }
  if (error instanceof VideoQAError || error instanceof VideoGovernanceError) {
    const status = error.code.includes('NOT_FOUND') ? 404 : 409;
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      { status },
    );
  }
  if (error instanceof VideoRenderError) {
    const status = error.code === 'NARRATION_NOT_FOUND'
      ? 404
      : error.code === 'CONCURRENCY_LIMIT'
        ? 429
        : error.code === 'RENDER_FAILED'
          ? 500
          : 409;
    return NextResponse.json(
      { success: false, error: error.message, code: error.code },
      {
        status,
        headers: status === 429 ? { 'Retry-After': '5' } : undefined,
      },
    );
  }
  void error;
  return NextResponse.json(
    { success: false, error: 'Unexpected video API failure', code: 'INTERNAL_ERROR' },
    { status: 500 },
  );
}
