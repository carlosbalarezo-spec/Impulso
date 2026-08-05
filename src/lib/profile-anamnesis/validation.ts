import crypto from 'crypto';
import { z } from 'zod';
import { GraphKernelError } from '../graph-kernel';
import {
  IDENTITY_DIMENSIONS,
  type ActorScope,
  type IdentityDimension,
  type IdentityField,
  type IdentityPackage,
  type InterviewInputEnvelope,
  type ProfileScope,
} from './types';

const identifier = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/);
const role = z.string().trim().min(2).max(80);

export const actorScopeSchema = z.object({
  tenantId: identifier,
  userId: identifier,
  roles: z.array(role).max(20),
}).strict();

export const profileScopeSchema = actorScopeSchema.extend({
  profileId: identifier,
}).strict();

export const createProfileCommandSchema = z.object({
  commandId: identifier,
  name: z.string().trim().min(2).max(120),
}).strict();

export const selectProfileCommandSchema = z.object({
  commandId: identifier,
  profileId: identifier,
}).strict();

export const startAnamnesisCommandSchema = z.object({
  commandId: identifier,
  profileId: identifier,
  locale: z.string().trim().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).default('es'),
}).strict();

export const cancelAnamnesisCommandSchema = z.object({
  commandId: identifier,
  profileId: identifier,
  sessionId: identifier,
  graphRunId: identifier,
  reviewTaskId: identifier,
  reason: z.string().trim().min(1).max(500).default('cancelled_by_profile_owner'),
}).strict();

export const interviewInputEnvelopeSchema = z.object({
  kind: z.literal('text'),
  text: z.string().trim().min(1).max(8000),
  clientAnswerId: identifier,
  questionId: identifier,
}).strict();

export const resolveReviewCommandSchema = z.object({
  commandId: identifier,
  profileId: identifier,
  sessionId: identifier,
  graphRunId: identifier,
  reviewTaskId: identifier,
  action: z.enum(['approve', 'cancel', 'reject', 'request_revision']),
  notes: z.string().trim().max(4000).optional(),
}).strict();

export const submitDraftCommandSchema = z.object({
  commandId: identifier,
  profileId: identifier,
  sessionId: identifier,
  graphRunId: identifier,
  draftId: identifier,
  reviewTaskId: identifier,
}).strict();

export function parseActorScope(input: unknown): ActorScope {
  return parseWithCode(actorScopeSchema, input, 'INVALID_ACTOR_SCOPE');
}

export function parseProfileScope(input: unknown): ProfileScope {
  return parseWithCode(profileScopeSchema, input, 'INVALID_PROFILE_SCOPE');
}

export function parseInterviewEnvelope(input: unknown): InterviewInputEnvelope {
  return parseWithCode(interviewInputEnvelopeSchema, input, 'MALFORMED_INTERVIEW_ANSWER');
}

export function assertIdentifier(value: string, label: string): void {
  const result = identifier.safeParse(value);
  if (!result.success) {
    throw new GraphKernelError('INVALID_IDENTIFIER', `${label} is not a valid identifier`);
  }
}

export function assertConfidence(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new GraphKernelError('INVALID_CONFIDENCE', `${label} must be between 0 and 1`);
  }
}

export function assertIdentityPackage(identity: IdentityPackage, validEvidenceIds: Set<string>): void {
  for (const dimension of IDENTITY_DIMENSIONS) {
    const field = identity[dimension] as IdentityField<unknown>;
    if (!field || typeof field !== 'object') {
      throw new GraphKernelError('MALFORMED_IDENTITY_OUTPUT', `Identity field ${dimension} is missing`);
    }
    assertConfidence(field.confidence, `identity.${dimension}.confidence`);
    if (!Array.isArray(field.evidenceIds) || field.evidenceIds.some((id) => !validEvidenceIds.has(id))) {
      throw new GraphKernelError('INVALID_EVIDENCE_REFERENCE', `Identity field ${dimension} has invalid evidence`);
    }
    if (field.status === 'supported' && (field.value === null || field.evidenceIds.length === 0)) {
      throw new GraphKernelError(
        'UNSUPPORTED_GENERATED_ASSERTION',
        `Supported identity field ${dimension} requires a value and evidence`,
      );
    }
    if (field.status === 'inference' && (field.value === null || field.evidenceIds.length === 0)) {
      throw new GraphKernelError(
        'UNSUPPORTED_GENERATED_ASSERTION',
        `Inferred identity field ${dimension} requires linked evidence`,
      );
    }
    if (field.status === 'unresolved' && (!field.unresolvedReason || field.value !== null)) {
      throw new GraphKernelError(
        'MALFORMED_IDENTITY_OUTPUT',
        `Unresolved identity field ${dimension} requires a reason and null value`,
      );
    }
  }
  if (!Array.isArray(identity.unresolvedAssumptions) || !Array.isArray(identity.evidenceReferences)) {
    throw new GraphKernelError('MALFORMED_IDENTITY_OUTPUT', 'Identity provenance arrays are required');
  }
  for (const evidenceId of identity.evidenceReferences) {
    if (!validEvidenceIds.has(evidenceId)) {
      throw new GraphKernelError('INVALID_EVIDENCE_REFERENCE', `Unknown identity evidence ${evidenceId}`);
    }
  }
}

export function hashSensitiveValue(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function stableIdentityHash(identity: IdentityPackage): string {
  return crypto.createHash('sha256').update(stableStringify(identity)).digest('hex');
}

export function normalizeExcerpt(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 240);
}

export function isIdentityDimension(value: string): value is IdentityDimension {
  return (IDENTITY_DIMENSIONS as readonly string[]).includes(value);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => `${JSON.stringify(key)}:${stableStringify(child)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function parseWithCode<T>(schema: z.ZodType<T>, input: unknown, code: string): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new GraphKernelError(code, result.error.issues.map((issue) => issue.message).join('; '), false, {
      issueCount: result.error.issues.length,
    });
  }
  return result.data;
}
