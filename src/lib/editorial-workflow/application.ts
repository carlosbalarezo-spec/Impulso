import { GraphKernelError } from '../graph-kernel';
import type { ActorScope } from '../profile-anamnesis';
import type { EditorialRepository } from './repository';
import type {
  EditorialScope,
  EditorialWorkspaceProjection,
  IdentityEligibilityPort,
  ResolveCorroborationCommand,
  ResolveEditorialReviewCommand,
} from './types';
import {
  assertEditorialScope,
  parseResolveCorroborationCommand,
  parseResolveEditorialReviewCommand,
  parseStartEditorialRunCommand,
  stableId,
} from './validation';
import type { EditorialWorkflow } from './workflow';

export class EditorialApplicationService {
  constructor(
    private readonly repository: EditorialRepository,
    private readonly workflow: EditorialWorkflow,
    private readonly identityEligibility: IdentityEligibilityPort,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async startRun(actorInput: unknown, commandInput: unknown): Promise<EditorialWorkspaceProjection> {
    const actor = parseActor(actorInput);
    requireRole(actor, 'profile_owner');
    const command = parseStartEditorialRunCommand(commandInput);
    const scope = scopeOf(actor, command.profileId);
    const existing = await this.receipt(scope, command.commandId);
    if (existing) return this.retrieveWorkspace(actor, command.profileId);
    const identity = await this.identityEligibility.requireEligible(actor, command.profileId);
    const graphRunId = stableId('editorial-run', actor.tenantId, command.profileId, command.commandId);
    await this.workflow.start(scope, graphRunId, identity, command);
    await this.recordReceipt(scope, command.commandId, graphRunId);
    return this.retrieveWorkspace(actor, command.profileId);
  }

  async resolveCorroboration(actorInput: unknown, commandInput: unknown): Promise<EditorialWorkspaceProjection> {
    const actor = parseActor(actorInput);
    requireRole(actor, 'editorial_reviewer');
    const command = parseResolveCorroborationCommand(commandInput);
    return this.executeReviewCommand(actor, command, () => this.workflow.resolveCorroboration(scopeOf(actor, command.profileId), command));
  }

  async resolveEditorialReview(actorInput: unknown, commandInput: unknown): Promise<EditorialWorkspaceProjection> {
    const actor = parseActor(actorInput);
    requireRole(actor, 'editorial_reviewer');
    const command = parseResolveEditorialReviewCommand(commandInput);
    return this.executeReviewCommand(actor, command, () => this.workflow.resolveEditorialReview(scopeOf(actor, command.profileId), command));
  }

  async resolveScriptReview(actorInput: unknown, commandInput: unknown): Promise<EditorialWorkspaceProjection> {
    const actor = parseActor(actorInput);
    requireRole(actor, 'script_reviewer');
    const command = parseResolveEditorialReviewCommand(commandInput);
    return this.executeReviewCommand(actor, command, () => this.workflow.resolveScriptReview(scopeOf(actor, command.profileId), command));
  }

  async retrieveWorkspace(actorInput: unknown, profileId: string): Promise<EditorialWorkspaceProjection> {
    const actor = parseActor(actorInput);
    const scope = scopeOf(actor, profileId);
    const identity = await this.identityEligibility.requireEligible(actor, profileId);
    const document = await this.repository.read(scope);
    const pendingReviews: EditorialWorkspaceProjection['pendingReviews'] = [];
    for (const run of document.runs) {
      await this.workflow.prepareRun(scope, run.id);
      const snapshot = this.workflow.inspect(run.id);
      pendingReviews.push(...snapshot.pendingReviews.map((task) => ({
        id: task.id,
        graphRunId: task.graphRunId,
        gateId: task.gateId,
        requiredRole: task.requiredRole,
        availableActions: task.availableActions,
        createdAt: task.createdAt,
      })));
    }
    return {
      profileId,
      eligible: true,
      activeIdentityVersion: identity.version,
      runs: [...document.runs].sort(descendingCreatedAt),
      sources: [...document.sources].sort(descendingImportedAt),
      evidence: document.evidence,
      candidates: [...document.candidates].sort(descendingEvaluatedAt),
      claims: document.claims,
      citations: document.citations,
      policyDecisions: document.policyDecisions,
      notes: [...document.notes].sort(descendingRevision),
      scriptDrafts: [...document.scriptDrafts].sort(descendingRevision),
      scriptVersions: [...document.scriptVersions].sort((left, right) => right.version - left.version),
      pendingReviews,
    };
  }

  private async executeReviewCommand(
    actor: ActorScope,
    command: ResolveCorroborationCommand | ResolveEditorialReviewCommand,
    execute: () => Promise<unknown>,
  ): Promise<EditorialWorkspaceProjection> {
    const scope = scopeOf(actor, command.profileId);
    const existing = await this.receipt(scope, command.commandId);
    if (existing) {
      if (existing.graphRunId !== command.graphRunId) {
        throw new GraphKernelError('IDEMPOTENCY_CONFLICT', 'Command ID was already used for another editorial run');
      }
      return this.retrieveWorkspace(actor, command.profileId);
    }
    await this.assertRunScope(scope, command.graphRunId);
    await execute();
    await this.recordReceipt(scope, command.commandId, command.graphRunId);
    return this.retrieveWorkspace(actor, command.profileId);
  }

  private async assertRunScope(scope: EditorialScope, graphRunId: string): Promise<void> {
    const document = await this.repository.read(scope);
    if (!document.runs.some((run) => run.id === graphRunId)) {
      throw new GraphKernelError('EDITORIAL_RUN_NOT_FOUND', 'Editorial run does not exist in the actor scope');
    }
  }

  private async receipt(scope: EditorialScope, commandId: string) {
    return (await this.repository.read(scope)).commandReceipts.find((receipt) => receipt.commandId === commandId);
  }

  private async recordReceipt(scope: EditorialScope, commandId: string, graphRunId: string): Promise<void> {
    await this.repository.transaction(scope, (document) => {
      const existing = document.commandReceipts.find((receipt) => (
        receipt.tenantId === scope.tenantId &&
        receipt.userId === scope.userId &&
        receipt.profileId === scope.profileId &&
        receipt.commandId === commandId
      ));
      if (existing) {
        if (existing.graphRunId !== graphRunId) {
          throw new GraphKernelError('IDEMPOTENCY_CONFLICT', 'Command ID was already used for another editorial run');
        }
        return;
      }
      document.commandReceipts.push({
        tenantId: scope.tenantId,
        userId: scope.userId,
        profileId: scope.profileId,
        commandId,
        graphRunId,
        recordedAt: this.now(),
      });
    });
  }
}

function parseActor(input: unknown): ActorScope {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new GraphKernelError('AUTHENTICATED_ACTOR_REQUIRED', 'Authenticated actor scope is required');
  }
  const value = input as Record<string, unknown>;
  if (
    typeof value.tenantId !== 'string' ||
    typeof value.userId !== 'string' ||
    !Array.isArray(value.roles) ||
    value.roles.some((role) => typeof role !== 'string')
  ) {
    throw new GraphKernelError('AUTHENTICATED_ACTOR_REQUIRED', 'Authenticated actor scope is invalid');
  }
  return { tenantId: value.tenantId, userId: value.userId, roles: value.roles as string[] };
}

function scopeOf(actor: ActorScope, profileId: string): EditorialScope {
  const scope = { ...actor, profileId };
  assertEditorialScope(scope);
  return scope;
}

function requireRole(actor: ActorScope, role: string): void {
  if (!actor.roles.includes(role)) throw new GraphKernelError('REVIEW_ROLE_REQUIRED', `${role} role is required`);
}

function descendingCreatedAt(left: { createdAt: string }, right: { createdAt: string }): number {
  return right.createdAt.localeCompare(left.createdAt);
}

function descendingImportedAt(left: { importedAt: string }, right: { importedAt: string }): number {
  return right.importedAt.localeCompare(left.importedAt);
}

function descendingEvaluatedAt(left: { evaluatedAt: string }, right: { evaluatedAt: string }): number {
  return right.evaluatedAt.localeCompare(left.evaluatedAt);
}

function descendingRevision(left: { revision: number }, right: { revision: number }): number {
  return right.revision - left.revision;
}
