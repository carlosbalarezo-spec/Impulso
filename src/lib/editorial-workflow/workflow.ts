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
import type { ProfileAnamnesisOperationalPersistence } from '../profile-anamnesis/postgresOperationalStores';
import { createEditorialNodeRegistry } from './handlers';
import { compileEditorialGraph, EDITORIAL_INITIAL_STATE_SUFFIX } from './graph';
import type { EditorialRepository } from './repository';
import type {
  EditorialIdFactory,
  EditorialScope,
  EligibleIdentity,
  ResolveCorroborationCommand,
  ResolveEditorialReviewCommand,
  StartEditorialRunCommand,
} from './types';

export interface EditorialWorkflowStores {
  events?: EventStore;
  checkpoints?: CheckpointStore;
  operational?: ProfileAnamnesisOperationalPersistence;
}

export class CryptoEditorialIdFactory implements EditorialIdFactory {
  next(prefix: string): string {
    return `${prefix}-${crypto.randomUUID()}`;
  }
}

export class EditorialWorkflow {
  private readonly graph = compileEditorialGraph();
  private readonly eventStore: EventStore;
  private readonly checkpointStore: CheckpointStore;
  private readonly operational?: ProfileAnamnesisOperationalPersistence;

  constructor(
    private readonly repository: EditorialRepository,
    private readonly ids: EditorialIdFactory,
    private readonly now: () => string = () => new Date().toISOString(),
    stores: EditorialWorkflowStores = {},
  ) {
    this.operational = stores.operational;
    this.eventStore = stores.operational?.events ?? stores.events ?? new InMemoryEventStore();
    this.checkpointStore = stores.operational?.checkpoints ?? stores.checkpoints ?? new InMemoryCheckpointStore();
  }

  async start(
    scope: EditorialScope,
    graphRunId: string,
    identity: EligibleIdentity,
    command: StartEditorialRunCommand,
  ): Promise<GraphRunSnapshot> {
    await this.prepareRun(scope, graphRunId);
    const checkpoint = this.checkpointStore.latest(graphRunId);
    if (checkpoint) return this.inspect(graphRunId);
    const input = jsonObject({
      tenantId: scope.tenantId,
      userId: scope.userId,
      profileId: scope.profileId,
      graphRunId,
      identityVersionId: identity.id,
      identityVersion: identity.version,
      sources: command.sources,
      claims: command.claims,
      note: command.note,
      idempotencyKey: `${graphRunId}:source-import`,
    });
    const snapshot = await this.createExecutor().start(input, {
      graphRunId,
      tenantId: scope.tenantId,
      profileId: scope.profileId,
      id: (prefix) => this.ids.next(prefix),
      now: this.now,
      initialState: {
        tenantId: scope.tenantId,
        userId: scope.userId,
        profileId: scope.profileId,
        graphRunId,
        identityVersionId: identity.id,
        identityVersion: identity.version,
        ...EDITORIAL_INITIAL_STATE_SUFFIX,
      },
    });
    await this.commitRun(scope, snapshot);
    await this.synchronizeDomain(scope, snapshot);
    return snapshot;
  }

  async resolveCorroboration(
    scope: EditorialScope,
    command: ResolveCorroborationCommand,
  ): Promise<GraphRunSnapshot> {
    await this.prepareRun(scope, command.graphRunId);
    requireRole(scope, 'editorial_reviewer');
    const task = this.requirePendingTask(command.graphRunId, command.reviewTaskId, 'corroboration_gate');
    const snapshot = await this.createExecutor().resolveReview(
      command.graphRunId,
      task.id,
      {
        action: command.action,
        reviewerId: scope.userId,
        reviewerRole: 'editorial_reviewer',
        notes: command.notes,
        payload: jsonObject({
          route: command.action === 'edit_and_approve' ? 'apply_corroboration' : 'terminal_review_action',
          reviewTaskId: task.id,
          reviewerId: scope.userId,
          reviewerRole: 'editorial_reviewer',
          verifiedSourceIds: command.verifiedSourceIds ?? [],
          sources: command.sources ?? [],
          claimEvidence: command.claimEvidence ?? [],
          idempotencyKey: `${command.graphRunId}:corroboration:${command.commandId}`,
        }),
      },
      { id: (prefix) => this.ids.next(prefix), now: this.now },
    );
    await this.commitRun(scope, snapshot);
    await this.synchronizeDomain(scope, snapshot, command.action, 'corroboration_gate');
    return snapshot;
  }

  async resolveEditorialReview(
    scope: EditorialScope,
    command: ResolveEditorialReviewCommand,
  ): Promise<GraphRunSnapshot> {
    return this.resolveReview(scope, command, 'editorial_approval_gate', 'editorial_reviewer');
  }

  async resolveScriptReview(
    scope: EditorialScope,
    command: ResolveEditorialReviewCommand,
  ): Promise<GraphRunSnapshot> {
    return this.resolveReview(scope, command, 'script_approval_gate', 'script_reviewer');
  }

  inspect(graphRunId: string): GraphRunSnapshot {
    const checkpoint = this.checkpointStore.latest(graphRunId);
    if (!checkpoint) throw new GraphKernelError('CHECKPOINT_NOT_FOUND', `No checkpoint exists for run ${graphRunId}`);
    return snapshotFromCheckpoint(checkpoint, this.eventStore.list(graphRunId));
  }

  async prepareRun(scope: EditorialScope, graphRunId: string): Promise<void> {
    await this.operational?.hydrateRun(scope.tenantId, scope.profileId, graphRunId);
  }

  private async resolveReview(
    scope: EditorialScope,
    command: ResolveEditorialReviewCommand,
    gateId: 'editorial_approval_gate' | 'script_approval_gate',
    requiredRole: 'editorial_reviewer' | 'script_reviewer',
  ): Promise<GraphRunSnapshot> {
    await this.prepareRun(scope, command.graphRunId);
    requireRole(scope, requiredRole);
    const task = this.requirePendingTask(command.graphRunId, command.reviewTaskId, gateId);
    const route = command.action === 'request_revision'
      ? gateId === 'editorial_approval_gate' ? 'revise_editorial_note' : 'revise_script'
      : command.action === 'approve'
        ? gateId === 'editorial_approval_gate' ? 'draft_script' : 'persist_script_version'
        : 'terminal_review_action';
    const snapshot = await this.createExecutor().resolveReview(
      command.graphRunId,
      task.id,
      {
        action: command.action,
        reviewerId: scope.userId,
        reviewerRole: requiredRole,
        notes: command.notes,
        payload: {
          route,
          reviewTaskId: task.id,
          idempotencyKey: `${command.graphRunId}:${gateId}:${command.commandId}`,
        },
      },
      { id: (prefix) => this.ids.next(prefix), now: this.now },
    );
    await this.commitRun(scope, snapshot);
    await this.synchronizeDomain(scope, snapshot, command.action, gateId);
    return snapshot;
  }

  private createExecutor(): GraphExecutor {
    return new GraphExecutor(
      this.graph,
      createEditorialNodeRegistry({ repository: this.repository, ids: this.ids, now: this.now }),
      { events: this.eventStore, checkpoints: this.checkpointStore },
    );
  }

  private async commitRun(scope: EditorialScope, snapshot: GraphRunSnapshot): Promise<void> {
    await this.operational?.commitRun({
      tenantId: scope.tenantId,
      profileId: scope.profileId,
      definition: this.graph.definition,
      snapshot,
    });
  }

  private requirePendingTask(graphRunId: string, taskId: string, gateId: string): ReviewTask {
    const task = this.inspect(graphRunId).pendingReviews.find((candidate) => candidate.id === taskId);
    if (!task) throw new GraphKernelError('REVIEW_TASK_NOT_FOUND', `Review task ${taskId} is not pending`);
    if (task.graphRunId !== graphRunId || task.gateId !== gateId) {
      throw new GraphKernelError('REVIEW_TASK_RUN_MISMATCH', 'Review task does not match the editorial run or gate');
    }
    return task;
  }

  private async synchronizeDomain(
    scope: EditorialScope,
    snapshot: GraphRunSnapshot,
    action?: ReviewAction,
    resolvedGateId?: 'corroboration_gate' | 'editorial_approval_gate' | 'script_approval_gate',
  ): Promise<void> {
    await this.repository.transaction(scope, (document) => {
      const run = document.runs.find((record) => record.id === snapshot.graphRunId);
      if (!run) return;
      const pending = snapshot.pendingReviews[0];
      run.pendingReviewTaskId = pending?.id;
      if (pending?.gateId === 'corroboration_gate') run.status = 'awaiting_corroboration';
      if (pending?.gateId === 'editorial_approval_gate') {
        run.status = 'awaiting_editorial_review';
        const note = document.notes.find((record) => record.id === run.editorialNoteId);
        if (note) {
          note.status = 'pending_review';
          note.reviewTaskId = pending.id;
          note.updatedAt = this.now();
        }
      }
      if (pending?.gateId === 'script_approval_gate') {
        run.status = 'awaiting_script_review';
        const draft = document.scriptDrafts.find((record) => record.id === run.scriptDraftId);
        if (draft) {
          draft.status = 'pending_review';
          draft.reviewTaskId = pending.id;
          draft.updatedAt = this.now();
        }
      }
      if (snapshot.status === 'completed') run.status = 'completed';
      if (snapshot.status === 'cancelled') run.status = 'cancelled';
      if (snapshot.status === 'failed') run.status = action === 'reject' ? 'rejected' : 'failed';
      if (action === 'reject') {
        const note = document.notes.find((record) => record.id === run.editorialNoteId);
        const script = document.scriptDrafts.find((record) => record.id === run.scriptDraftId);
        const candidate = document.candidates.find((record) => record.id === run.candidateId);
        if (resolvedGateId === 'corroboration_gate' || resolvedGateId === 'editorial_approval_gate') {
          if (candidate) candidate.status = 'rejected';
        }
        if (resolvedGateId === 'editorial_approval_gate' && note?.status === 'pending_review') note.status = 'rejected';
        if (resolvedGateId === 'script_approval_gate' && script?.status === 'pending_review') script.status = 'rejected';
      }
      if (action === 'cancel') {
        const note = document.notes.find((record) => record.id === run.editorialNoteId);
        const script = document.scriptDrafts.find((record) => record.id === run.scriptDraftId);
        const candidate = document.candidates.find((record) => record.id === run.candidateId);
        if (resolvedGateId === 'corroboration_gate' || resolvedGateId === 'editorial_approval_gate') {
          if (candidate) candidate.status = 'cancelled';
        }
        if (resolvedGateId === 'editorial_approval_gate' && note?.status === 'pending_review') note.status = 'cancelled';
        if (resolvedGateId === 'script_approval_gate' && script?.status === 'pending_review') script.status = 'cancelled';
      }
      run.updatedAt = this.now();
    });
  }
}

function snapshotFromCheckpoint(checkpoint: GraphCheckpoint, events: ReturnType<EventStore['list']>): GraphRunSnapshot {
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

function requireRole(scope: EditorialScope, role: string): void {
  if (!scope.roles.includes(role)) throw new GraphKernelError('REVIEW_ROLE_REQUIRED', `${role} role is required`);
}

function jsonObject(value: unknown): JsonObject {
  const parsed = JSON.parse(JSON.stringify(value)) as unknown;
  if (!isJsonObject(parsed)) throw new GraphKernelError('EDITORIAL_INPUT_INVALID', 'Editorial payload must be JSON');
  return parsed;
}
