import crypto from 'crypto';
import {
  GraphExecutor,
  GraphKernelError,
  InMemoryCheckpointStore,
  InMemoryEventStore,
  cloneJson,
  isJsonObject,
  type CheckpointStore,
  type EventStore,
  type GraphCheckpoint,
  type GraphRunSnapshot,
  type JsonObject,
  type ReviewAction,
  type ReviewTask,
} from '../graph-kernel';
import type { ProfileAnamnesisRepository } from './repository';
import type {
  ActorScope,
  AnamnesisCapabilitySet,
  InterviewInputEnvelope,
  ProfileAnamnesisIdFactory,
  ProfileScope,
} from './types';
import {
  PROFILE_ANAMNESIS_INITIAL_STATE_SUFFIX,
  compileProfileAnamnesisGraph,
} from './graph';
import { createProfileAnamnesisNodeRegistry } from './handlers';
import { hashSensitiveValue, parseInterviewEnvelope } from './validation';
import type { ProfileAnamnesisOperationalPersistence } from './postgresOperationalStores';

export interface ProfileAnamnesisWorkflowStores {
  events?: EventStore;
  checkpoints?: CheckpointStore;
  operational?: ProfileAnamnesisOperationalPersistence;
}

export interface StartWorkflowInput {
  scope: ProfileScope;
  sessionId: string;
  graphRunId: string;
  locale: string;
  maxTurns: number;
}

export interface SubmitAnswerWorkflowInput {
  scope: ProfileScope;
  sessionId: string;
  graphRunId: string;
  reviewTaskId: string;
  answer: InterviewInputEnvelope;
}

export interface CancelAnamnesisWorkflowInput {
  scope: ProfileScope;
  sessionId: string;
  graphRunId: string;
  reviewTaskId: string;
  reason: string;
}

export interface ResolveIdentityReviewWorkflowInput {
  scope: ProfileScope;
  sessionId: string;
  graphRunId: string;
  reviewTaskId: string;
  action: Extract<ReviewAction, 'approve' | 'cancel' | 'reject' | 'request_revision'>;
  notes?: string;
}

export class CryptoProfileAnamnesisIdFactory implements ProfileAnamnesisIdFactory {
  next(prefix: string): string {
    return `${prefix}-${crypto.randomUUID()}`;
  }
}

export class ProfileAnamnesisWorkflow {
  private readonly graph = compileProfileAnamnesisGraph();
  private readonly eventStore: EventStore;
  private readonly checkpointStore: CheckpointStore;
  private readonly operationalPersistence?: ProfileAnamnesisOperationalPersistence;

  constructor(
    private readonly repository: ProfileAnamnesisRepository,
    private readonly capabilities: AnamnesisCapabilitySet,
    private readonly ids: ProfileAnamnesisIdFactory,
    private readonly now: () => string = () => new Date().toISOString(),
    stores: ProfileAnamnesisWorkflowStores = {},
  ) {
    this.operationalPersistence = stores.operational;
    this.eventStore = stores.operational?.events ?? stores.events ?? new InMemoryEventStore();
    this.checkpointStore = stores.operational?.checkpoints ?? stores.checkpoints ?? new InMemoryCheckpointStore();
  }

  async start(input: StartWorkflowInput): Promise<GraphRunSnapshot> {
    const existing = await this.repository.findActiveSession(input.scope);
    if (existing) {
      if (existing.graphRunId === input.graphRunId) {
        await this.prepareRun(input.scope, input.graphRunId);
        return this.inspect(input.graphRunId);
      }
      throw new GraphKernelError('ACTIVE_SESSION_ALREADY_EXISTS', `Session ${existing.id} is already active`);
    }
    await this.prepareRun(input.scope, input.graphRunId);
    const executor = this.createExecutor();
    const snapshot = await executor.start(
      {
        tenantId: input.scope.tenantId,
        userId: input.scope.userId,
        profileId: input.scope.profileId,
        sessionId: input.sessionId,
        graphRunId: input.graphRunId,
        locale: input.locale,
        maxTurns: input.maxTurns,
      },
      {
        graphRunId: input.graphRunId,
        tenantId: input.scope.tenantId,
        profileId: input.scope.profileId,
        initialState: {
          tenantId: input.scope.tenantId,
          userId: input.scope.userId,
          profileId: input.scope.profileId,
          sessionId: input.sessionId,
          graphRunId: input.graphRunId,
          locale: input.locale,
          maxTurns: input.maxTurns,
          ...PROFILE_ANAMNESIS_INITIAL_STATE_SUFFIX,
        },
        id: (prefix) => this.ids.next(prefix),
        now: this.now,
      },
    );
    await this.commitRun(input.scope, snapshot);
    await this.synchronizeDomain(input.scope, snapshot);
    return snapshot;
  }

  async submitAnswer(input: SubmitAnswerWorkflowInput): Promise<GraphRunSnapshot> {
    await this.prepareRun(input.scope, input.graphRunId);
    const envelope = parseInterviewEnvelope(input.answer);
    const session = await this.requireSession(input.scope, input.sessionId, input.graphRunId);
    if (session.pendingQuestionId !== envelope.questionId) {
      throw new GraphKernelError('ANSWER_QUESTION_MISMATCH', 'Answer does not match the pending question');
    }
    const task = this.requirePendingTask(input.graphRunId, input.reviewTaskId, 'interview_answer_gate');
    if (task.requiredRole !== 'profile_owner' || session.userId !== input.scope.userId) {
      throw new GraphKernelError('PROFILE_OWNER_REQUIRED', 'Only the profile owner may answer the interview');
    }
    const executor = this.createExecutor();
    const snapshot = await executor.resolveReview(
      input.graphRunId,
      task.id,
      {
        action: 'approve',
        reviewerId: input.scope.userId,
        reviewerRole: 'profile_owner',
        payload: {
          route: 'interpret_answer',
          reviewType: 'interview_answer',
          answer: envelope.text,
          clientAnswerId: envelope.clientAnswerId,
          questionId: envelope.questionId,
          turnId: `turn-${hashSensitiveValue(`${session.id}:${envelope.clientAnswerId}`).slice(0, 24)}`,
          sessionId: session.id,
          profileId: input.scope.profileId,
        },
      },
      { id: (prefix) => this.ids.next(prefix), now: this.now },
    );
    await this.commitRun(input.scope, snapshot);
    await this.synchronizeDomain(input.scope, snapshot);
    return snapshot;
  }

  async cancelAnamnesis(input: CancelAnamnesisWorkflowInput): Promise<GraphRunSnapshot> {
    await this.prepareRun(input.scope, input.graphRunId);
    const session = await this.requireSession(input.scope, input.sessionId, input.graphRunId);
    const task = this.requirePendingTask(input.graphRunId, input.reviewTaskId, 'interview_answer_gate');
    if (task.requiredRole !== 'profile_owner' || session.userId !== input.scope.userId) {
      throw new GraphKernelError('PROFILE_OWNER_REQUIRED', 'Only the profile owner may cancel an active interview');
    }
    const snapshot = await this.createExecutor().resolveReview(
      input.graphRunId,
      task.id,
      {
        action: 'cancel',
        reviewerId: input.scope.userId,
        reviewerRole: 'profile_owner',
        notes: input.reason,
      },
      { id: (prefix) => this.ids.next(prefix), now: this.now },
    );
    await this.commitRun(input.scope, snapshot);
    await this.synchronizeDomain(input.scope, snapshot);
    return snapshot;
  }

  async submitDraft(input: {
    scope: ProfileScope;
    sessionId: string;
    graphRunId: string;
    reviewTaskId: string;
    draftId: string;
  }): Promise<GraphRunSnapshot> {
    await this.prepareRun(input.scope, input.graphRunId);
    const session = await this.requireSession(input.scope, input.sessionId, input.graphRunId);
    const draft = await this.repository.getDraft(input.scope, input.draftId);
    if (!draft || draft.id !== session.currentDraftId || draft.status !== 'draft') {
      throw new GraphKernelError('DRAFT_SESSION_MISMATCH', 'Only the current draft can be submitted');
    }
    const task = this.requirePendingTask(input.graphRunId, input.reviewTaskId, 'identity_draft_submission_gate');
    const executor = this.createExecutor();
    const snapshot = await executor.resolveReview(
      input.graphRunId,
      task.id,
      {
        action: 'approve',
        reviewerId: input.scope.userId,
        reviewerRole: 'profile_owner',
        payload: {
          route: 'request_identity_review',
          reviewType: 'draft_submission',
          draftId: draft.id,
          sessionId: session.id,
          profileId: input.scope.profileId,
        },
      },
      { id: (prefix) => this.ids.next(prefix), now: this.now },
    );
    await this.commitRun(input.scope, snapshot);
    await this.synchronizeDomain(input.scope, snapshot);
    return snapshot;
  }

  async resolveIdentityReview(input: ResolveIdentityReviewWorkflowInput): Promise<GraphRunSnapshot> {
    await this.prepareRun(input.scope, input.graphRunId);
    const session = await this.requireSession(input.scope, input.sessionId, input.graphRunId);
    if (!input.scope.roles.includes('identity_reviewer')) {
      throw new GraphKernelError('REVIEW_ROLE_REQUIRED', 'identity_reviewer role is required');
    }
    if (input.action === 'request_revision' && !input.notes?.trim()) {
      throw new GraphKernelError('REVISION_NOTES_REQUIRED', 'Revision requests require reviewer notes');
    }
    const task = this.requirePendingTask(input.graphRunId, input.reviewTaskId, 'identity_approval_gate');
    const draft = await this.repository.getLatestDraft(input.scope, session.id);
    if (!draft || draft.id !== session.currentDraftId || draft.reviewTaskId !== task.id) {
      throw new GraphKernelError('REVIEW_DRAFT_MISMATCH', 'Review task does not match the current draft');
    }
    const route = input.action === 'request_revision'
      ? 'revise_identity'
      : input.action === 'approve'
        ? 'approve_identity'
        : 'terminal_review_action';
    const executor = this.createExecutor();
    const snapshot = await executor.resolveReview(
      input.graphRunId,
      task.id,
      {
        action: input.action,
        reviewerId: input.scope.userId,
        reviewerRole: 'identity_reviewer',
        notes: input.notes,
        payload: {
          route,
          reviewType: 'identity_review',
          draftId: draft.id,
          sessionId: session.id,
          profileId: input.scope.profileId,
          reviewTaskId: task.id,
        },
      },
      { id: (prefix) => this.ids.next(prefix), now: this.now },
    );
    await this.commitRun(input.scope, snapshot);
    await this.synchronizeDomain(input.scope, snapshot);
    return snapshot;
  }

  inspect(graphRunId: string): GraphRunSnapshot {
    const checkpoint = this.checkpointStore.latest(graphRunId);
    if (!checkpoint) throw new GraphKernelError('CHECKPOINT_NOT_FOUND', `No checkpoint exists for run ${graphRunId}`);
    return snapshotFromCheckpoint(checkpoint, this.eventStore.list(graphRunId));
  }

  events(graphRunId: string) {
    return this.eventStore.list(graphRunId);
  }

  latestCheckpoint(graphRunId: string): GraphCheckpoint | undefined {
    return this.checkpointStore.latest(graphRunId);
  }

  async prepareRun(scope: ProfileScope, graphRunId: string): Promise<void> {
    await this.operationalPersistence?.hydrateRun(scope.tenantId, scope.profileId, graphRunId);
  }

  private createExecutor(): GraphExecutor {
    return new GraphExecutor(
      this.graph,
      createProfileAnamnesisNodeRegistry({
        repository: this.repository,
        capabilities: this.capabilities,
        ids: this.ids,
        now: this.now,
      }),
      { events: this.eventStore, checkpoints: this.checkpointStore },
    );
  }

  private async commitRun(scope: ProfileScope, snapshot: GraphRunSnapshot): Promise<void> {
    await this.operationalPersistence?.commitRun({
      tenantId: scope.tenantId,
      profileId: scope.profileId,
      definition: this.graph.definition,
      snapshot,
    });
  }

  private requirePendingTask(graphRunId: string, taskId: string, gateId: string): ReviewTask {
    const snapshot = this.inspect(graphRunId);
    const task = snapshot.pendingReviews.find((candidate) => candidate.id === taskId);
    if (!task) throw new GraphKernelError('REVIEW_TASK_NOT_FOUND', `Review task ${taskId} is not pending`);
    if (task.graphRunId !== graphRunId || task.gateId !== gateId) {
      throw new GraphKernelError('REVIEW_TASK_RUN_MISMATCH', 'Review task does not match the run or gate');
    }
    return task;
  }

  private async requireSession(scope: ProfileScope, sessionId: string, graphRunId: string) {
    const session = await this.repository.getSession(scope, sessionId);
    if (!session) throw new GraphKernelError('INTERVIEW_SESSION_NOT_FOUND', `Session ${sessionId} was not found`);
    if (session.graphRunId !== graphRunId) {
      throw new GraphKernelError('SESSION_RUN_MISMATCH', 'Session belongs to another graph run');
    }
    return session;
  }

  private async synchronizeDomain(scope: ProfileScope, snapshot: GraphRunSnapshot): Promise<void> {
    const session = await this.repository.getSessionByRun(scope, snapshot.graphRunId);
    if (!session) return;
    const ownerScope: ProfileScope = {
      tenantId: session.tenantId,
      userId: session.userId,
      roles: ['profile_owner'],
      profileId: session.profileId,
    };
    const pending = snapshot.pendingReviews[0];
    if (pending) {
      const status = pending.gateId === 'identity_approval_gate'
        ? 'awaiting_identity_review'
        : pending.gateId === 'identity_draft_submission_gate'
          ? 'draft_ready'
          : 'active';
      await this.repository.updateSession({
        scope,
        sessionId: session.id,
        status,
        pendingReviewTaskId: pending.id,
        now: this.now(),
      });
      if (pending.gateId === 'identity_approval_gate') {
        const draft = await this.repository.getLatestDraft(scope, session.id);
        if (draft) {
          await this.repository.updateDraftReview({
            scope,
            draftId: draft.id,
            status: 'submitted',
            reviewTaskId: pending.id,
            now: this.now(),
          });
        }
        const profile = await this.repository.getProfile(scope);
        if (profile && !profile.activeIdentityVersionId && profile.status === 'anamnesis_in_progress') {
          await this.repository.transitionProfile({
            scope: ownerScope,
            expected: ['anamnesis_in_progress'],
            status: 'identity_review',
            profileVersionId: this.ids.next('profile-version'),
            graphRunId: snapshot.graphRunId,
            now: this.now(),
          });
        }
      }
      return;
    }

    const reviewAction = latestReviewAction(snapshot);
    if (snapshot.status === 'failed') {
      const rejected = reviewAction === 'reject';
      const draft = await this.repository.getLatestDraft(scope, session.id);
      if (rejected && draft?.status === 'submitted') {
        await this.repository.updateDraftReview({
          scope,
          draftId: draft.id,
          status: 'rejected',
          now: this.now(),
        });
      } else {
        await this.repository.updateSession({
          scope,
          sessionId: session.id,
          status: 'failed',
          pendingReviewTaskId: null,
          now: this.now(),
        });
      }
      const profile = await this.repository.getProfile(scope);
      if (
        profile &&
        !profile.activeIdentityVersionId &&
        ['anamnesis_in_progress', 'identity_review'].includes(profile.status)
      ) {
        await this.repository.transitionProfile({
          scope: ownerScope,
          expected: ['anamnesis_in_progress', 'identity_review'],
          status: 'anamnesis_required',
          profileVersionId: this.ids.next('profile-version'),
          graphRunId: snapshot.graphRunId,
          now: this.now(),
        });
      }
    }
    if (snapshot.status === 'cancelled') {
      await this.repository.updateSession({
        scope,
        sessionId: session.id,
        status: 'cancelled',
        pendingReviewTaskId: null,
        now: this.now(),
      });
      const profile = await this.repository.getProfile(scope);
      if (
        profile &&
        !profile.activeIdentityVersionId &&
        ['anamnesis_in_progress', 'identity_review'].includes(profile.status)
      ) {
        await this.repository.transitionProfile({
          scope: ownerScope,
          expected: ['anamnesis_in_progress', 'identity_review'],
          status: 'anamnesis_required',
          profileVersionId: this.ids.next('profile-version'),
          graphRunId: snapshot.graphRunId,
          now: this.now(),
        });
      }
    }
  }
}

function snapshotFromCheckpoint(
  checkpoint: GraphCheckpoint,
  events: ReturnType<EventStore['list']>,
): GraphRunSnapshot {
  const snapshot: GraphRunSnapshot = {
    graphRunId: checkpoint.graphRunId,
    graphId: checkpoint.graphId,
    status: checkpoint.status,
    state: cloneJson(checkpoint.state),
    completedNodeIds: [...checkpoint.completedNodeIds],
    pendingReviews: cloneJson(checkpoint.pendingReviews),
    budget: cloneJson(checkpoint.budget),
    events: cloneJson(events),
  };
  if (checkpoint.status === 'completed') {
    const output = checkpoint.outputByNodeId.complete;
    if (output !== undefined) snapshot.output = cloneJson(output);
  }
  return snapshot;
}

function latestReviewAction(snapshot: GraphRunSnapshot): ReviewAction | undefined {
  const event = [...snapshot.events].reverse().find((candidate) => candidate.type === 'review_task_resolved');
  if (!event) return undefined;
  const decision = event.payload.decision;
  if (!isJsonObject(decision) || typeof decision.action !== 'string') return undefined;
  return decision.action as ReviewAction;
}

export function actorToProfileScope(scope: ActorScope, profileId: string): ProfileScope {
  return { ...scope, profileId };
}

export function safeReviewProjection(task: ReviewTask | undefined): JsonObject | undefined {
  if (!task) return undefined;
  return {
    id: task.id,
    gateId: task.gateId,
    status: task.status,
    availableActions: task.availableActions,
    requiredRole: task.requiredRole ?? null,
  };
}
