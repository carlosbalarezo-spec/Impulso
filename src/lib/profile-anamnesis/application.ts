import { GraphKernelError } from '../graph-kernel';
import type { ProfileAnamnesisRepository } from './repository';
import {
  IDENTITY_DIMENSIONS,
  PROFILE_ANAMNESIS_MAX_TURNS,
  type ActorScope,
  type CurrentInterviewProjection,
  type ContradictionRecord,
  type EvidenceRecord,
  type GapRecord,
  type HypothesisRecord,
  type IdentityDraftRecord,
  type IdentityVersionRecord,
  type InterviewInputEnvelope,
  type InterviewSessionRecord,
  type InterviewTurnRecord,
  type ProfileRecord,
  type ProfileScope,
  type ProfileSummaryProjection,
} from './types';
import {
  actorScopeSchema,
  cancelAnamnesisCommandSchema,
  createProfileCommandSchema,
  parseInterviewEnvelope,
  resolveReviewCommandSchema,
  selectProfileCommandSchema,
  startAnamnesisCommandSchema,
  submitDraftCommandSchema,
} from './validation';
import { ProfileAnamnesisWorkflow, actorToProfileScope } from './workflow';

export class ProfileAnamnesisApplicationService {
  constructor(
    private readonly repository: ProfileAnamnesisRepository,
    private readonly workflow: ProfileAnamnesisWorkflow,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async createProfile(actorInput: unknown, commandInput: unknown): Promise<ProfileRecord> {
    const actor = parseActor(actorInput);
    const command = parseCommand(createProfileCommandSchema, commandInput, 'INVALID_CREATE_PROFILE_COMMAND');
    const profileId = commandScopedId('profile', actor, command.commandId);
    const scope = actorToProfileScope(actor, profileId);
    const existing = await this.repository.getProfile(scope);
    if (existing) return existing;
    return this.repository.createProfile({
      scope: actor,
      profileId,
      profileVersionId: commandScopedId('profile-version', actor, `${command.commandId}-v1`),
      name: command.name,
      now: this.now(),
    });
  }

  async listProfiles(actorInput: unknown): Promise<ProfileSummaryProjection[]> {
    const actor = parseActor(actorInput);
    const [profiles, selection] = await Promise.all([
      this.repository.listProfiles(actor),
      this.repository.getSelection(actor),
    ]);
    return Promise.all(profiles.map(async (profile) => {
      const scope = actorToProfileScope(actor, profile.id);
      const [identity, session] = await Promise.all([
        this.repository.getActiveIdentity(scope),
        this.repository.findActiveSession(scope),
      ]);
      return {
        id: profile.id,
        name: profile.name,
        lifecycleStatus: profile.status,
        selected: selection?.profileId === profile.id,
        eligible: profile.status === 'eligible' && identity?.lifecycle === 'active',
        activeIdentityVersionId: identity?.id,
        activeSessionStatus: session?.status,
      };
    }));
  }

  async retrieveProfile(actorInput: unknown, profileId: string): Promise<ProfileRecord> {
    const scope = profileScope(parseActor(actorInput), profileId);
    const profile = await this.repository.getProfile(scope);
    if (!profile) throw new GraphKernelError('PROFILE_NOT_FOUND', `Profile ${profileId} was not found`);
    return profile;
  }

  async selectProfile(actorInput: unknown, commandInput: unknown): Promise<CurrentInterviewProjection> {
    const actor = parseActor(actorInput);
    const command = parseCommand(selectProfileCommandSchema, commandInput, 'INVALID_SELECT_PROFILE_COMMAND');
    const scope = profileScope(actor, command.profileId);
    await this.repository.selectProfile(scope, this.now());
    return this.retrieveCurrentInterviewState(actor, command.profileId);
  }

  async startAnamnesis(actorInput: unknown, commandInput: unknown): Promise<CurrentInterviewProjection> {
    const actor = parseActor(actorInput);
    const command = parseCommand(startAnamnesisCommandSchema, commandInput, 'INVALID_START_ANAMNESIS_COMMAND');
    const scope = profileScope(actor, command.profileId);
    const profile = await this.retrieveProfile(actor, command.profileId);
    if (profile.status === 'archived') throw new GraphKernelError('PROFILE_ARCHIVED', 'Archived profiles cannot start Anamnesis');
    const existing = await this.repository.findActiveSession(scope);
    if (!existing) {
      const sessionId = commandScopedId('session', actor, command.commandId);
      const graphRunId = commandScopedId('run', actor, command.commandId);
      await this.workflow.start({
        scope,
        sessionId,
        graphRunId,
        locale: command.locale,
        maxTurns: PROFILE_ANAMNESIS_MAX_TURNS,
      });
    }
    return this.retrieveCurrentInterviewState(actor, command.profileId);
  }

  async submitInterviewAnswer(
    actorInput: unknown,
    input: {
      profileId: string;
      sessionId: string;
      graphRunId: string;
      reviewTaskId: string;
      answer: InterviewInputEnvelope;
    },
  ): Promise<CurrentInterviewProjection> {
    const actor = parseActor(actorInput);
    const scope = profileScope(actor, input.profileId);
    const answer = parseInterviewEnvelope(input.answer);
    await this.workflow.submitAnswer({ ...input, scope, answer });
    return this.retrieveInterviewState(actor, input.profileId, input.sessionId);
  }

  async cancelAnamnesis(actorInput: unknown, commandInput: unknown): Promise<CurrentInterviewProjection> {
    const actor = parseActor(actorInput);
    const command = parseCommand(cancelAnamnesisCommandSchema, commandInput, 'INVALID_CANCEL_ANAMNESIS_COMMAND');
    const scope = profileScope(actor, command.profileId);
    await this.workflow.cancelAnamnesis({
      scope,
      sessionId: command.sessionId,
      graphRunId: command.graphRunId,
      reviewTaskId: command.reviewTaskId,
      reason: command.reason,
    });
    return this.retrieveInterviewState(actor, command.profileId, command.sessionId);
  }

  async retrieveCurrentInterviewState(
    actorInput: unknown,
    profileId: string,
  ): Promise<CurrentInterviewProjection> {
    const actor = parseActor(actorInput);
    const scope = profileScope(actor, profileId);
    const profile = await this.retrieveProfile(actor, profileId);
    const [session, approvedIdentity] = await Promise.all([
      this.repository.findActiveSession(scope),
      this.repository.getActiveIdentity(scope),
    ]);
    return this.projectInterviewState(actor, profile, session, approvedIdentity);
  }

  private async retrieveInterviewState(
    actor: ActorScope,
    profileId: string,
    sessionId: string,
  ): Promise<CurrentInterviewProjection> {
    const scope = profileScope(actor, profileId);
    const [profile, session, approvedIdentity] = await Promise.all([
      this.retrieveProfile(actor, profileId),
      this.repository.getSession(scope, sessionId),
      this.repository.getActiveIdentity(scope),
    ]);
    return this.projectInterviewState(actor, profile, session, approvedIdentity);
  }

  private async projectInterviewState(
    actor: ActorScope,
    profile: ProfileRecord,
    session: InterviewSessionRecord | undefined,
    approvedIdentity: IdentityVersionRecord | undefined,
  ): Promise<CurrentInterviewProjection> {
    const scope = profileScope(actor, profile.id);
    if (!session) {
      const historicalSessionId = approvedIdentity?.sourceSessionId;
      const [turns, evidence, hypotheses, gaps, contradictions, draft]: [
        InterviewTurnRecord[],
        EvidenceRecord[],
        HypothesisRecord[],
        GapRecord[],
        ContradictionRecord[],
        IdentityDraftRecord | undefined,
      ] = historicalSessionId
        ? await Promise.all([
          this.repository.listTurns(scope, historicalSessionId),
          this.repository.listEvidence(scope, historicalSessionId),
          this.repository.listHypotheses(scope, historicalSessionId),
          this.repository.listGaps(scope, historicalSessionId),
          this.repository.listContradictions(scope, historicalSessionId),
          this.repository.getLatestDraft(scope, historicalSessionId),
        ])
        : [[], [], [], [], [], undefined];
      return {
        profile,
        turns,
        evidence,
        hypotheses,
        gaps,
        contradictions,
        draft,
        approvedIdentity,
        progress: {
          answeredTurns: 0,
          maxTurns: PROFILE_ANAMNESIS_MAX_TURNS,
          coveredDimensions: 0,
          totalDimensions: IDENTITY_DIMENSIONS.length,
          description: approvedIdentity
            ? 'Identidad aprobada y elegible. No hay una entrevista activa.'
            : 'La Anamnesis todavía no ha comenzado.',
        },
      };
    }
    const [pendingQuestion, turns, evidence, hypotheses, gaps, contradictions, draft] = await Promise.all([
      this.repository.getPendingQuestion(scope, session.id),
      this.repository.listTurns(scope, session.id),
      this.repository.listEvidence(scope, session.id),
      this.repository.listHypotheses(scope, session.id),
      this.repository.listGaps(scope, session.id),
      this.repository.listContradictions(scope, session.id),
      this.repository.getLatestDraft(scope, session.id),
    ]);
    await this.workflow.prepareRun(scope, session.graphRunId);
    const graph = this.workflow.inspect(session.graphRunId);
    const pending = graph.pendingReviews[0];
    const coveredDimensions = new Set(hypotheses
      .filter((hypothesis) => hypothesis.supportingEvidenceIds.length > 0)
      .map((hypothesis) => hypothesis.dimension)).size;
    return {
      profile,
      session,
      pendingQuestion,
      turns,
      evidence,
      hypotheses,
      gaps,
      contradictions,
      draft,
      pendingReview: pending ? {
        id: pending.id,
        gateId: pending.gateId,
        status: pending.status,
        availableActions: [...pending.availableActions],
        requiredRole: pending.requiredRole,
      } : undefined,
      approvedIdentity,
      graph: {
        graphRunId: graph.graphRunId,
        status: graph.status,
        budget: graph.budget,
        completedNodeIds: graph.completedNodeIds,
      },
      progress: {
        answeredTurns: session.turnCount,
        maxTurns: session.maxTurns,
        coveredDimensions,
        totalDimensions: IDENTITY_DIMENSIONS.length,
        description: progressDescription(session.turnCount, session.maxTurns, coveredDimensions, pending?.gateId),
      },
    };
  }

  async retrieveIdentityDraft(
    actorInput: unknown,
    profileId: string,
    sessionId: string,
  ): Promise<IdentityDraftRecord> {
    const scope = profileScope(parseActor(actorInput), profileId);
    const draft = await this.repository.getLatestDraft(scope, sessionId);
    if (!draft) throw new GraphKernelError('IDENTITY_DRAFT_NOT_FOUND', 'Identity draft is not ready');
    return draft;
  }

  async submitIdentityForReview(actorInput: unknown, commandInput: unknown): Promise<CurrentInterviewProjection> {
    const actor = parseActor(actorInput);
    const command = parseCommand(submitDraftCommandSchema, commandInput, 'INVALID_SUBMIT_DRAFT_COMMAND');
    const scope = profileScope(actor, command.profileId);
    await this.workflow.submitDraft({
      scope,
      sessionId: command.sessionId,
      graphRunId: command.graphRunId,
      reviewTaskId: command.reviewTaskId,
      draftId: command.draftId,
    });
    return this.retrieveCurrentInterviewState(actor, command.profileId);
  }

  async resolveIdentityReview(actorInput: unknown, commandInput: unknown): Promise<CurrentInterviewProjection> {
    const actor = parseActor(actorInput);
    const command = parseCommand(resolveReviewCommandSchema, commandInput, 'INVALID_RESOLVE_REVIEW_COMMAND');
    const scope = profileScope(actor, command.profileId);
    await this.workflow.resolveIdentityReview({
      scope,
      sessionId: command.sessionId,
      graphRunId: command.graphRunId,
      reviewTaskId: command.reviewTaskId,
      action: command.action,
      notes: command.notes,
    });
    return this.retrieveCurrentInterviewState(actor, command.profileId);
  }

  async retrieveApprovedIdentity(actorInput: unknown, profileId: string): Promise<IdentityVersionRecord> {
    const identity = await this.repository.getActiveIdentity(profileScope(parseActor(actorInput), profileId));
    if (!identity) {
      throw new GraphKernelError('APPROVED_IDENTITY_NOT_FOUND', 'Profile does not have an approved identity');
    }
    return identity;
  }

  async listProfileIdentityVersions(actorInput: unknown, profileId: string): Promise<IdentityVersionRecord[]> {
    return this.repository.listIdentityVersions(profileScope(parseActor(actorInput), profileId));
  }

  async listProfileVersions(actorInput: unknown, profileId: string) {
    return this.repository.listProfileVersions(profileScope(parseActor(actorInput), profileId));
  }
}

function parseActor(input: unknown): ActorScope {
  const result = actorScopeSchema.safeParse(input);
  if (!result.success) throw new GraphKernelError('INVALID_ACTOR_SCOPE', 'Actor scope is invalid');
  return result.data;
}

function parseCommand<T>(
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false } },
  input: unknown,
  code: string,
): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new GraphKernelError(code, 'Command payload is invalid');
  return result.data;
}

function profileScope(actor: ActorScope, profileId: string): ProfileScope {
  return { ...actor, profileId };
}

function commandScopedId(prefix: string, actor: ActorScope, commandId: string): string {
  const hash = hashString(`${actor.tenantId}:${actor.userId}:${commandId}`);
  return `${prefix}-${hash.slice(0, 24)}`;
}

function hashString(value: string): string {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0).toString(16).padStart(8, '0').repeat(3);
}

function progressDescription(
  turns: number,
  maxTurns: number,
  covered: number,
  gateId: string | undefined,
): string {
  if (gateId === 'identity_draft_submission_gate') return 'El borrador está listo; la entrevista no es un cuestionario fijo.';
  if (gateId === 'identity_approval_gate') return 'La identidad está suspendida para revisión humana durable.';
  return `${turns} respuestas conservadas; ${covered} de ${IDENTITY_DIMENSIONS.length} dimensiones tienen evidencia. Límite de seguridad: ${maxTurns} turnos.`;
}
