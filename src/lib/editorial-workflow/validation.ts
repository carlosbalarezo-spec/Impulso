import crypto from 'crypto';
import { GraphKernelError, isJsonObject } from '../graph-kernel';
import type {
  ClaimInput,
  EditorialDocument,
  EditorialNoteContent,
  EditorialScope,
  ManualSourceInput,
  ResolveCorroborationCommand,
  ResolveEditorialReviewCommand,
  ScriptVersionRecord,
  StartEditorialRunCommand,
} from './types';
import { EDITORIAL_SCHEMA_VERSION } from './types';

const IDENTIFIER = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,127}$/;
const COMMAND_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,127}$/;

export function assertEditorialScope(scope: EditorialScope): void {
  assertIdentifier(scope.tenantId, 'tenantId');
  assertIdentifier(scope.userId, 'userId');
  assertIdentifier(scope.profileId, 'profileId');
  if (!Array.isArray(scope.roles) || scope.roles.some((role) => typeof role !== 'string' || !role.trim())) {
    throw invalid('roles must be a list of non-empty role names');
  }
}

export function assertIdentifier(value: string, label: string): void {
  if (!IDENTIFIER.test(value)) throw invalid(`${label} is invalid`);
}

export function parseStartEditorialRunCommand(input: unknown): StartEditorialRunCommand {
  const body = objectOf(input, 'editorial start command');
  assertOnlyKeys(body, ['commandId', 'profileId', 'sources', 'claims', 'note']);
  const commandId = commandIdOf(body.commandId);
  const profileId = identifierOf(body.profileId, 'profileId');
  if (!Array.isArray(body.sources) || body.sources.length < 1 || body.sources.length > 8) {
    throw invalid('sources must contain between 1 and 8 manual sources');
  }
  const sources = body.sources.map((source, index) => parseManualSource(source, `sources[${index}]`));
  if (sources.some((source) => source.verificationStatus !== 'manual_unverified')) {
    throw invalid('manual source imports must begin as manual_unverified');
  }
  const normalizedUrls = new Set(sources.map((source) => normalizeSourceUrl(source.sourceUrl)));
  if (normalizedUrls.size !== sources.length) throw invalid('sources must use distinct URLs');
  if (!Array.isArray(body.claims) || body.claims.length < 1 || body.claims.length > 12) {
    throw invalid('claims must contain between 1 and 12 factual claims');
  }
  const claims = body.claims.map((claim, index) => parseClaim(claim, index, sources.length));
  const note = parseEditorialNoteContent(body.note);
  return { commandId, profileId, sources, claims, note };
}

export function parseResolveCorroborationCommand(input: unknown): ResolveCorroborationCommand {
  const body = objectOf(input, 'corroboration command');
  assertOnlyKeys(body, [
    'commandId', 'profileId', 'graphRunId', 'reviewTaskId', 'action',
    'verifiedSourceIds', 'sources', 'claimEvidence', 'notes',
  ]);
  const action = textOf(body.action, 'action', 32);
  if (!['edit_and_approve', 'reject', 'cancel'].includes(action)) {
    throw invalid('corroboration action is not allowed');
  }
  const sources = body.sources === undefined
    ? undefined
    : arrayOf(body.sources, 'sources', 0, 7).map((source, index) => parseManualSource(source, `sources[${index}]`));
  if (sources?.some((source) => source.verificationStatus !== 'human_verified')) {
    throw invalid('sources added by corroboration review must be human_verified');
  }
  if (sources && new Set(sources.map((source) => normalizeSourceUrl(source.sourceUrl))).size !== sources.length) {
    throw invalid('corroborating sources must use distinct URLs');
  }
  const verifiedSourceIds = body.verifiedSourceIds === undefined
    ? undefined
    : [...new Set(arrayOf(body.verifiedSourceIds, 'verifiedSourceIds', 0, 8)
        .map((sourceId, index) => identifierOf(sourceId, `verifiedSourceIds[${index}]`)))];
  const claimEvidence = body.claimEvidence === undefined
    ? undefined
    : arrayOf(body.claimEvidence, 'claimEvidence', 0, 12).map((entry, index) => {
        const value = objectOf(entry, `claimEvidence[${index}]`);
        assertOnlyKeys(value, ['claimId', 'evidenceIndexes']);
        const evidenceIndexes = integerArray(value.evidenceIndexes, `claimEvidence[${index}].evidenceIndexes`, sources?.length ?? 0);
        return { claimId: identifierOf(value.claimId, 'claimId'), evidenceIndexes };
      });
  if (sources?.length && !claimEvidence?.length) {
    throw invalid('new corroborating sources require claim evidence links');
  }
  if (action === 'edit_and_approve' && !sources?.length && !verifiedSourceIds?.length) {
    throw invalid('edit_and_approve requires verified existing sources or new corroborating sources');
  }
  return {
    commandId: commandIdOf(body.commandId),
    profileId: identifierOf(body.profileId, 'profileId'),
    graphRunId: identifierOf(body.graphRunId, 'graphRunId'),
    reviewTaskId: identifierOf(body.reviewTaskId, 'reviewTaskId'),
    action: action as ResolveCorroborationCommand['action'],
    verifiedSourceIds,
    sources,
    claimEvidence,
    notes: optionalTextOf(body.notes, 'notes', 2_000),
  };
}

export function parseResolveEditorialReviewCommand(input: unknown): ResolveEditorialReviewCommand {
  const body = objectOf(input, 'review command');
  assertOnlyKeys(body, ['commandId', 'profileId', 'graphRunId', 'reviewTaskId', 'action', 'notes']);
  const action = textOf(body.action, 'action', 32);
  if (!['approve', 'reject', 'request_revision', 'cancel'].includes(action)) {
    throw invalid('review action is not allowed');
  }
  const notes = optionalTextOf(body.notes, 'notes', 2_000);
  if (action === 'request_revision' && !notes) throw invalid('revision requests require notes');
  return {
    commandId: commandIdOf(body.commandId),
    profileId: identifierOf(body.profileId, 'profileId'),
    graphRunId: identifierOf(body.graphRunId, 'graphRunId'),
    reviewTaskId: identifierOf(body.reviewTaskId, 'reviewTaskId'),
    action: action as ResolveEditorialReviewCommand['action'],
    notes,
  };
}

export function parseManualSource(input: unknown, label = 'source'): ManualSourceInput {
  const source = objectOf(input, label);
  assertOnlyKeys(source, [
    'title', 'sourceName', 'sourceUrl', 'publishedAt', 'verificationStatus',
    'evidenceKind', 'evidenceText', 'mock',
  ]);
  const verificationStatus = textOf(source.verificationStatus, `${label}.verificationStatus`, 32);
  if (!['manual_unverified', 'human_verified'].includes(verificationStatus)) {
    throw invalid(`${label}.verificationStatus is invalid`);
  }
  const evidenceKind = textOf(source.evidenceKind, `${label}.evidenceKind`, 32);
  if (!['paraphrase', 'short_excerpt'].includes(evidenceKind)) {
    throw invalid(`${label}.evidenceKind is invalid`);
  }
  const publishedAt = optionalTimestampOf(source.publishedAt, `${label}.publishedAt`);
  if (source.mock !== undefined && typeof source.mock !== 'boolean') throw invalid(`${label}.mock must be boolean`);
  return {
    title: textOf(source.title, `${label}.title`, 300),
    sourceName: textOf(source.sourceName, `${label}.sourceName`, 160),
    sourceUrl: sourceUrlOf(source.sourceUrl, `${label}.sourceUrl`),
    publishedAt,
    verificationStatus: verificationStatus as ManualSourceInput['verificationStatus'],
    evidenceKind: evidenceKind as ManualSourceInput['evidenceKind'],
    evidenceText: textOf(source.evidenceText, `${label}.evidenceText`, 500),
    mock: source.mock as boolean | undefined,
  };
}

export function stableScriptVersionHash(record: Omit<ScriptVersionRecord, 'immutableHash'>): string {
  return crypto.createHash('sha256').update(canonicalJson({
    tenantId: record.tenantId,
    profileId: record.profileId,
    graphRunId: record.graphRunId,
    scriptDraftId: record.scriptDraftId,
    editorialNoteId: record.editorialNoteId,
    version: record.version,
    title: record.title,
    segments: record.segments,
    citations: record.citations,
    approval: record.approval,
    createdAt: record.createdAt,
  })).digest('hex');
}

function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${entries.join(',')}}`;
}

export function stableId(prefix: string, ...values: string[]): string {
  return `${prefix}-${crypto.createHash('sha256').update(values.join('\u001f')).digest('hex').slice(0, 24)}`;
}

export function assertEditorialDocument(input: unknown): asserts input is EditorialDocument {
  if (!isJsonObject(input) || input.schemaVersion !== EDITORIAL_SCHEMA_VERSION) {
    throw new GraphKernelError('EDITORIAL_DOCUMENT_CORRUPTED', 'Editorial document schema version is invalid');
  }
  const arrayKeys = [
    'runs', 'sources', 'evidence', 'claims', 'citations', 'candidates',
    'policyDecisions', 'notes', 'scriptDrafts', 'scriptVersions', 'commandReceipts',
  ] as const;
  for (const key of arrayKeys) {
    if (!Array.isArray(input[key])) {
      throw new GraphKernelError('EDITORIAL_DOCUMENT_CORRUPTED', `Editorial document ${key} must be an array`);
    }
  }
  const document = input as unknown as EditorialDocument;
  const ids = new Set<string>();
  for (const collection of [
    document.runs, document.sources, document.evidence, document.claims,
    document.citations, document.candidates, document.policyDecisions,
    document.notes, document.scriptDrafts, document.scriptVersions,
  ]) {
    for (const record of collection) {
      assertIdentifier(record.id, 'record.id');
      if (ids.has(record.id)) throw corrupted(`Duplicate editorial record ${record.id}`);
      ids.add(record.id);
      assertIdentifier(record.tenantId, 'record.tenantId');
      assertIdentifier(record.profileId, 'record.profileId');
      assertIdentifier('graphRunId' in record ? record.graphRunId : record.id, 'record.graphRunId');
    }
  }
  const sourceById = new Map(document.sources.map((record) => [record.id, record]));
  const evidenceById = new Map(document.evidence.map((record) => [record.id, record]));
  const claimById = new Map(document.claims.map((record) => [record.id, record]));
  for (const evidence of document.evidence) {
    const source = sourceById.get(evidence.sourceItemId);
    assertSameRecordScope(source, evidence, `Evidence ${evidence.id} has an invalid source`);
  }
  for (const claim of document.claims) {
    for (const evidenceId of claim.evidenceIds) {
      assertSameRecordScope(evidenceById.get(evidenceId), claim, `Claim ${claim.id} has invalid evidence`);
    }
    for (const sourceId of claim.sourceItemIds) {
      assertSameRecordScope(sourceById.get(sourceId), claim, `Claim ${claim.id} has an invalid source`);
    }
  }
  for (const citation of document.citations) {
    assertSameRecordScope(claimById.get(citation.claimId), citation, `Citation ${citation.id} has an invalid claim`);
    assertSameRecordScope(sourceById.get(citation.sourceItemId), citation, `Citation ${citation.id} has an invalid source`);
  }
  for (const version of document.scriptVersions) {
    const { immutableHash, ...unsigned } = version;
    if (stableScriptVersionHash(unsigned) !== immutableHash) {
      throw corrupted(`Script version ${version.id} failed its immutable hash`);
    }
  }
}

function parseClaim(input: unknown, index: number, sourceCount: number): ClaimInput {
  const claim = objectOf(input, `claims[${index}]`);
  assertOnlyKeys(claim, ['text', 'evidenceIndexes']);
  return {
    text: textOf(claim.text, `claims[${index}].text`, 500),
    evidenceIndexes: integerArray(claim.evidenceIndexes, `claims[${index}].evidenceIndexes`, sourceCount),
  };
}

function parseEditorialNoteContent(input: unknown): EditorialNoteContent {
  const note = objectOf(input, 'note');
  const keys: Array<keyof EditorialNoteContent> = [
    'headline', 'summary', 'whyItMatters', 'angle', 'stance', 'counterArgument', 'safetyNotes',
  ];
  assertOnlyKeys(note, keys);
  if (!Array.isArray(note.safetyNotes) || note.safetyNotes.length < 1 || note.safetyNotes.length > 12) {
    throw invalid('note.safetyNotes must contain between 1 and 12 safeguards');
  }
  return {
    headline: textOf(note.headline, 'note.headline', 220),
    summary: textOf(note.summary, 'note.summary', 1_500),
    whyItMatters: textOf(note.whyItMatters, 'note.whyItMatters', 1_500),
    angle: textOf(note.angle, 'note.angle', 1_000),
    stance: textOf(note.stance, 'note.stance', 1_000),
    counterArgument: textOf(note.counterArgument, 'note.counterArgument', 1_000),
    safetyNotes: note.safetyNotes.map((value, index) => textOf(value, `note.safetyNotes[${index}]`, 300)),
  };
}

function sourceUrlOf(input: unknown, label: string): string {
  const value = textOf(input, label, 2_000);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid(`${label} must be a valid URL`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw invalid(`${label} must be an HTTP(S) URL without embedded credentials`);
  }
  return url.toString();
}

function normalizeSourceUrl(value: string): string {
  const url = new URL(value);
  url.hash = '';
  return url.toString();
}

function integerArray(input: unknown, label: string, upperBound: number): number[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > Math.max(upperBound, 1)) {
    throw invalid(`${label} must contain evidence indexes`);
  }
  const result = input.map((value) => {
    if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) >= upperBound) {
      throw invalid(`${label} contains an out-of-range index`);
    }
    return Number(value);
  });
  return [...new Set(result)];
}

function arrayOf(input: unknown, label: string, minimum: number, maximum: number): unknown[] {
  if (!Array.isArray(input) || input.length < minimum || input.length > maximum) {
    throw invalid(`${label} must contain between ${minimum} and ${maximum} entries`);
  }
  return input;
}

function objectOf(input: unknown, label: string): Record<string, unknown> {
  if (!isJsonObject(input)) throw invalid(`${label} must be an object`);
  return input;
}

function assertOnlyKeys(input: Record<string, unknown>, keys: readonly string[]): void {
  const allowed = new Set(keys);
  const unknown = Object.keys(input).filter((key) => !allowed.has(key));
  if (unknown.length) throw invalid(`Unknown fields: ${unknown.join(', ')}`);
}

function commandIdOf(input: unknown): string {
  const value = textOf(input, 'commandId', 128);
  if (!COMMAND_ID.test(value)) throw invalid('commandId is invalid');
  return value;
}

function identifierOf(input: unknown, label: string): string {
  const value = textOf(input, label, 128);
  assertIdentifier(value, label);
  return value;
}

function textOf(input: unknown, label: string, maximum: number): string {
  if (typeof input !== 'string') throw invalid(`${label} must be text`);
  const value = input.trim();
  if (!value || value.length > maximum) throw invalid(`${label} must contain 1-${maximum} characters`);
  return value;
}

function optionalTextOf(input: unknown, label: string, maximum: number): string | undefined {
  if (input === undefined) return undefined;
  return textOf(input, label, maximum);
}

function optionalTimestampOf(input: unknown, label: string): string | undefined {
  if (input === undefined) return undefined;
  const value = textOf(input, label, 64);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw invalid(`${label} must be an ISO timestamp`);
  return date.toISOString();
}

function assertSameRecordScope(
  target: { tenantId: string; profileId: string; graphRunId: string } | undefined,
  source: { tenantId: string; profileId: string; graphRunId: string },
  message: string,
): void {
  if (!target || target.tenantId !== source.tenantId || target.profileId !== source.profileId || target.graphRunId !== source.graphRunId) {
    throw corrupted(message);
  }
}

function invalid(message: string): GraphKernelError {
  return new GraphKernelError('INVALID_EDITORIAL_COMMAND', message);
}

function corrupted(message: string): GraphKernelError {
  return new GraphKernelError('EDITORIAL_DOCUMENT_CORRUPTED', message);
}
