import { GraphKernelError } from '../graph-kernel';
import type { ActorScope } from '../profile-anamnesis';
import type { ProductionRepository } from './repository';
import type { ApprovedScriptPort, ProductionScope, ProductionWorkspaceProjection, ResolveProductionReviewCommand, SubmitMediaCommand } from './types';
import { assertProductionScope, parseResolveProductionReviewCommand, parseStartProductionRunCommand, parseSubmitMediaCommand, stableId } from './validation';
import type { ProductionWorkflow } from './workflow';

export class ProductionApplicationService {
  constructor(private readonly repository: ProductionRepository, private readonly workflow: ProductionWorkflow, private readonly scripts: ApprovedScriptPort, private readonly now: () => string = () => new Date().toISOString()) {}

  async startRun(actorInput: unknown, commandInput: unknown): Promise<ProductionWorkspaceProjection> {
    const actor = parseActor(actorInput); requireRole(actor, 'profile_owner');
    const command = parseStartProductionRunCommand(commandInput); const scope = scopeOf(actor, command.profileId);
    if (await this.receipt(scope, command.commandId)) return this.retrieveWorkspace(actor, command.profileId);
    const script = await this.scripts.requireApprovedScript(actor, command.profileId, command.scriptVersionId);
    const graphRunId = stableId('production-run', actor.tenantId, command.profileId, command.commandId);
    await this.workflow.start(scope, graphRunId, script, command.videoSpec); await this.record(scope, command.commandId, graphRunId);
    return this.retrieveWorkspace(actor, command.profileId);
  }

  async resolvePlanReview(actorInput: unknown, commandInput: unknown) { const actor = parseActor(actorInput); requireRole(actor, 'production_reviewer'); const command = parseResolveProductionReviewCommand(commandInput); return this.review(actor, command, () => this.workflow.resolvePlan(scopeOf(actor, command.profileId), command)); }
  async submitMedia(actorInput: unknown, commandInput: unknown) { const actor = parseActor(actorInput); requireRole(actor, 'production_operator'); const command = parseSubmitMediaCommand(commandInput); return this.review(actor, command, () => this.workflow.submitMedia(scopeOf(actor, command.profileId), command)); }
  async resolveFinalReview(actorInput: unknown, commandInput: unknown) { const actor = parseActor(actorInput); requireRole(actor, 'production_reviewer'); const command = parseResolveProductionReviewCommand(commandInput); return this.review(actor, command, () => this.workflow.resolveFinal(scopeOf(actor, command.profileId), command)); }

  async retrieveWorkspace(actorInput: unknown, profileId: string): Promise<ProductionWorkspaceProjection> {
    const actor = parseActor(actorInput); const scope = scopeOf(actor, profileId); const document = await this.repository.read(scope); const pendingReviews: ProductionWorkspaceProjection['pendingReviews'] = [];
    for (const run of document.runs) { await this.workflow.prepareRun(scope, run.id); pendingReviews.push(...this.workflow.inspect(run.id).pendingReviews.map((task) => ({ id: task.id, graphRunId: task.graphRunId, gateId: task.gateId, requiredRole: task.requiredRole, availableActions: task.availableActions, createdAt: task.createdAt }))); }
    const scripts = await this.scripts.listApprovedScripts(actor, profileId);
    return { profileId, approvedScripts: scripts.map(({ id, version, title, immutableHash, createdAt }) => ({ id, version, title, immutableHash, createdAt })), runs: [...document.runs].sort(desc), packages: [...document.packages].sort(desc), mediaOutputs: [...document.mediaOutputs].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)), qaReports: [...document.qaReports].sort(desc), approvedMediaVersions: [...document.approvedMediaVersions].sort((a, b) => b.version - a.version), handoffs: [...document.handoffs].sort((a, b) => b.exportedAt.localeCompare(a.exportedAt)), pendingReviews };
  }

  private async review(actor: ActorScope, command: ResolveProductionReviewCommand | SubmitMediaCommand, execute: () => Promise<unknown>): Promise<ProductionWorkspaceProjection> { const scope = scopeOf(actor, command.profileId); const existing = await this.receipt(scope, command.commandId); if (existing) { if (existing.graphRunId !== command.graphRunId) throw new GraphKernelError('IDEMPOTENCY_CONFLICT', 'Command ID was already used for another production run'); return this.retrieveWorkspace(actor, command.profileId); } if (!(await this.repository.read(scope)).runs.some((run) => run.id === command.graphRunId)) throw new GraphKernelError('PRODUCTION_RUN_NOT_FOUND', 'Production run does not exist in actor scope'); await execute(); await this.record(scope, command.commandId, command.graphRunId); return this.retrieveWorkspace(actor, command.profileId); }
  private async receipt(scope: ProductionScope, commandId: string) { return (await this.repository.read(scope)).commandReceipts.find((item) => item.commandId === commandId); }
  private async record(scope: ProductionScope, commandId: string, graphRunId: string) { await this.repository.transaction(scope, (document) => { const existing = document.commandReceipts.find((item) => item.tenantId === scope.tenantId && item.userId === scope.userId && item.profileId === scope.profileId && item.commandId === commandId); if (existing) { if (existing.graphRunId !== graphRunId) throw new GraphKernelError('IDEMPOTENCY_CONFLICT', 'Command ID was already used for another production run'); return; } document.commandReceipts.push({ tenantId: scope.tenantId, userId: scope.userId, profileId: scope.profileId, commandId, graphRunId, recordedAt: this.now() }); }); }
}

function parseActor(input: unknown): ActorScope { if (!input || typeof input !== 'object' || Array.isArray(input)) throw new GraphKernelError('AUTHENTICATED_ACTOR_REQUIRED', 'Authenticated actor scope is required'); const value = input as Record<string, unknown>; if (typeof value.tenantId !== 'string' || typeof value.userId !== 'string' || !Array.isArray(value.roles) || value.roles.some((role) => typeof role !== 'string')) throw new GraphKernelError('AUTHENTICATED_ACTOR_REQUIRED', 'Authenticated actor scope is invalid'); return { tenantId: value.tenantId, userId: value.userId, roles: value.roles as string[] }; }
function scopeOf(actor: ActorScope, profileId: string): ProductionScope { const scope = { ...actor, profileId }; assertProductionScope(scope); return scope; }
function requireRole(actor: ActorScope, role: string): void { if (!actor.roles.includes(role)) throw new GraphKernelError('REVIEW_ROLE_REQUIRED', `${role} role is required`); }
function desc(a: { createdAt: string }, b: { createdAt: string }) { return b.createdAt.localeCompare(a.createdAt); }
