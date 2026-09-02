import crypto from 'crypto';
import { GraphKernelError } from '../graph-kernel';
import type {
  ApprovedMediaVersionRecord,
  MediaOutputInput,
  ProductionDocument,
  ProductionPackageRecord,
  ProductionScope,
  ResolveProductionReviewCommand,
  StartProductionRunCommand,
  SubmitMediaCommand,
} from './types';
import { DEFAULT_PRODUCTION_VIDEO_SPEC, PRODUCTION_SCHEMA_VERSION, type ProductionVideoSpec } from './types';

export function stableId(...parts: string[]): string {
  const prefix = parts.shift() ?? 'id';
  return `${prefix}-${crypto.createHash('sha256').update(parts.join('\u001f')).digest('hex').slice(0, 24)}`;
}

export function stableHash(value: unknown): string {
  return crypto.createHash('sha256').update(stableJson(value)).digest('hex');
}

export function stablePackageHash(record: Omit<ProductionPackageRecord, 'immutableHash'>): string {
  return stableHash(record);
}

export function stableApprovedMediaHash(record: Omit<ApprovedMediaVersionRecord, 'immutableHash'>): string {
  return stableHash(record);
}

export function parseStartProductionRunCommand(input: unknown): StartProductionRunCommand {
  const value = object(input, 'start production command');
  exactKeys(value, ['commandId', 'profileId', 'scriptVersionId', 'videoSpec']);
  return {
    commandId: nonempty(value.commandId, 'commandId', 200),
    profileId: nonempty(value.profileId, 'profileId', 200),
    scriptVersionId: nonempty(value.scriptVersionId, 'scriptVersionId', 200),
    videoSpec: value.videoSpec === undefined ? structuredClone(DEFAULT_PRODUCTION_VIDEO_SPEC) : parseVideoSpec(value.videoSpec),
  };
}

export function parseVideoSpec(input: unknown): ProductionVideoSpec {
  const value = object(input, 'videoSpec');
  exactKeys(value, ['language', 'targetDurationSeconds', 'durationToleranceSeconds', 'width', 'height', 'aspectRatio', 'fps', 'platforms']);
  if (value.language !== 'es-PE') invalid('videoSpec.language must be es-PE');
  if (value.width !== 1080 || value.height !== 1920 || value.aspectRatio !== '9:16') invalid('videoSpec must be 1080x1920 at 9:16');
  if (![24, 25, 30, 60].includes(Number(value.fps))) invalid('videoSpec.fps must be 24, 25, 30, or 60');
  const targetDurationSeconds = positiveInteger(value.targetDurationSeconds, 'targetDurationSeconds', 180);
  const durationToleranceSeconds = positiveInteger(value.durationToleranceSeconds, 'durationToleranceSeconds', 30);
  if (durationToleranceSeconds >= targetDurationSeconds) invalid('durationToleranceSeconds must be less than targetDurationSeconds');
  if (!Array.isArray(value.platforms) || value.platforms.length < 1 || value.platforms.length > 3) invalid('videoSpec.platforms must contain one to three platforms');
  const platforms = [...new Set(value.platforms)];
  if (platforms.some((platform) => !['youtube_shorts', 'instagram_reels', 'tiktok'].includes(String(platform)))) invalid('videoSpec.platforms contains an unsupported platform');
  return {
    language: 'es-PE', targetDurationSeconds, durationToleranceSeconds,
    width: 1080, height: 1920, aspectRatio: '9:16', fps: Number(value.fps) as ProductionVideoSpec['fps'],
    platforms: platforms as ProductionVideoSpec['platforms'],
  };
}

export function parseResolveProductionReviewCommand(input: unknown): ResolveProductionReviewCommand {
  const value = object(input, 'production review command');
  exactKeys(value, ['commandId', 'profileId', 'graphRunId', 'reviewTaskId', 'action', 'notes']);
  const action = nonempty(value.action, 'action', 40);
  if (!['approve', 'reject', 'cancel'].includes(action)) invalid('action is not allowed for production review');
  return {
    commandId: nonempty(value.commandId, 'commandId', 200),
    profileId: nonempty(value.profileId, 'profileId', 200),
    graphRunId: nonempty(value.graphRunId, 'graphRunId', 200),
    reviewTaskId: nonempty(value.reviewTaskId, 'reviewTaskId', 200),
    action: action as ResolveProductionReviewCommand['action'],
    notes: optionalText(value.notes, 'notes', 2_000),
  };
}

export function parseSubmitMediaCommand(input: unknown): SubmitMediaCommand {
  const value = object(input, 'media submission command');
  exactKeys(value, ['commandId', 'profileId', 'graphRunId', 'reviewTaskId', 'action', 'media', 'notes']);
  const action = nonempty(value.action, 'action', 40);
  if (!['edit_and_approve', 'reject', 'cancel'].includes(action)) invalid('action is not allowed for media submission');
  if (action === 'edit_and_approve' && value.media === undefined) invalid('media is required for edit_and_approve');
  return {
    commandId: nonempty(value.commandId, 'commandId', 200),
    profileId: nonempty(value.profileId, 'profileId', 200),
    graphRunId: nonempty(value.graphRunId, 'graphRunId', 200),
    reviewTaskId: nonempty(value.reviewTaskId, 'reviewTaskId', 200),
    action: action as SubmitMediaCommand['action'],
    media: value.media === undefined ? undefined : parseMediaOutput(value.media),
    notes: optionalText(value.notes, 'notes', 2_000),
  };
}

export function parseMediaOutput(input: unknown): MediaOutputInput {
  const value = object(input, 'media output');
  exactKeys(value, ['fileName', 'mimeType', 'codec', 'width', 'height', 'durationMs', 'sizeBytes', 'sha256', 'transcript', 'renderedCitationIds', 'assetChecksums', 'brandTokens', 'disclosureText', 'synthetic']);
  const mimeType = nonempty(value.mimeType, 'mimeType', 80);
  const codec = nonempty(value.codec, 'codec', 40);
  if (mimeType !== 'video/mp4') invalid('mimeType must be video/mp4');
  if (codec !== 'h264') invalid('codec must be h264');
  return {
    fileName: safeFileName(value.fileName),
    mimeType,
    codec,
    width: positiveInteger(value.width, 'width', 16_384),
    height: positiveInteger(value.height, 'height', 16_384),
    durationMs: positiveInteger(value.durationMs, 'durationMs', 86_400_000),
    sizeBytes: positiveInteger(value.sizeBytes, 'sizeBytes', 2_000_000_000),
    sha256: sha256(value.sha256, 'sha256'),
    transcript: nonempty(value.transcript, 'transcript', 50_000),
    renderedCitationIds: stringArray(value.renderedCitationIds, 'renderedCitationIds'),
    assetChecksums: stringArray(value.assetChecksums, 'assetChecksums').map((item) => sha256(item, 'assetChecksums[]')),
    brandTokens: stringArray(value.brandTokens, 'brandTokens'),
    disclosureText: nonempty(value.disclosureText, 'disclosureText', 1_000),
    synthetic: booleanValue(value.synthetic, 'synthetic'),
  };
}

export function assertProductionScope(input: unknown): asserts input is ProductionScope {
  const value = object(input, 'production scope');
  for (const key of ['tenantId', 'userId', 'profileId']) nonempty(value[key], key, 200);
  if (!Array.isArray(value.roles) || value.roles.some((role) => typeof role !== 'string')) invalid('roles must be strings');
}

export function assertProductionDocument(input: unknown): asserts input is ProductionDocument {
  const value = object(input, 'production document');
  if (value.schemaVersion !== PRODUCTION_SCHEMA_VERSION) invalid('production schema version mismatch');
  for (const key of ['runs', 'packages', 'mediaOutputs', 'qaReports', 'approvedMediaVersions', 'handoffs', 'commandReceipts']) {
    if (!Array.isArray(value[key])) invalid(`${key} must be an array`);
  }
  const document = value as unknown as ProductionDocument;
  unique(document.runs.map((record) => record.id), 'run');
  unique(document.packages.map((record) => record.id), 'package');
  unique(document.mediaOutputs.map((record) => record.id), 'media output');
  unique(document.qaReports.map((record) => record.id), 'QA report');
  unique(document.approvedMediaVersions.map((record) => record.id), 'approved media version');
  unique(document.handoffs.map((record) => record.id), 'OpenMontage handoff');
  for (const run of document.runs) parseVideoSpec(run.videoSpec);
  for (const record of document.packages) {
    const { immutableHash, ...unsigned } = record;
    if (stablePackageHash(unsigned) !== immutableHash) invalid(`package ${record.id} immutable hash mismatch`);
  }
  for (const record of document.approvedMediaVersions) {
    const { immutableHash, ...unsigned } = record;
    if (stableApprovedMediaHash(unsigned) !== immutableHash) invalid(`approved media ${record.id} immutable hash mismatch`);
  }
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const objectValue = value as Record<string, unknown>;
  return `{${Object.keys(objectValue).filter((key) => objectValue[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${stableJson(objectValue[key])}`).join(',')}}`;
}

function object(input: unknown, label: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid(`${label} must be an object`);
  return input as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, allowed: string[]): void {
  const unexpected = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unexpected.length) invalid(`unexpected fields: ${unexpected.join(', ')}`);
}

function nonempty(input: unknown, label: string, max: number): string {
  if (typeof input !== 'string' || !input.trim() || input.length > max) invalid(`${label} must be non-empty and at most ${max} characters`);
  return input.trim();
}

function optionalText(input: unknown, label: string, max: number): string | undefined {
  return input === undefined ? undefined : nonempty(input, label, max);
}

function positiveInteger(input: unknown, label: string, maximum: number): number {
  if (!Number.isSafeInteger(input) || Number(input) <= 0 || Number(input) > maximum) invalid(`${label} must be a positive safe integer no greater than ${maximum}`);
  return Number(input);
}

function booleanValue(input: unknown, label: string): boolean {
  if (typeof input !== 'boolean') invalid(`${label} must be boolean`);
  return input;
}

function stringArray(input: unknown, label: string): string[] {
  if (!Array.isArray(input) || input.length > 500 || input.some((item) => typeof item !== 'string' || !item.trim() || item.length > 200)) invalid(`${label} must contain at most 500 bounded non-empty strings`);
  return [...new Set((input as string[]).map((item) => item.trim()))];
}

function safeFileName(input: unknown): string {
  const value = nonempty(input, 'fileName', 240);
  if (/[\\/\u0000-\u001f]/.test(value) || value === '.' || value === '..') invalid('fileName must be a plain file label without path separators');
  return value;
}

function sha256(input: unknown, label: string): string {
  const value = nonempty(input, label, 64).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(value)) invalid(`${label} must be a SHA-256 hex digest`);
  return value;
}

function unique(values: string[], label: string): void {
  if (new Set(values).size !== values.length) invalid(`${label} IDs must be unique`);
}

function invalid(message: string): never {
  throw new GraphKernelError('INVALID_PRODUCTION_COMMAND', message);
}
