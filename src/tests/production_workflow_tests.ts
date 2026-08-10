import assert from 'assert/strict';
import { GraphKernelError } from '../lib/graph-kernel';
import { stableScriptVersionHash } from '../lib/editorial-workflow/validation';
import type { ActorScope, ProfileAnamnesisConfiguration } from '../lib/profile-anamnesis';
import { createProductionServerRuntime, type ApprovedScriptPort, type MediaOutputInput, type ScriptVersionRecord } from '../lib/production-workflow';

const OWNER: ActorScope = { tenantId: 'tenant-p5', userId: 'owner-p5', roles: ['profile_owner'] };
const REVIEWER: ActorScope = { tenantId: OWNER.tenantId, userId: 'reviewer-p5', roles: ['production_reviewer', 'production_operator'] };
const OUTSIDER: ActorScope = { tenantId: 'tenant-outsider', userId: 'outsider', roles: ['profile_owner', 'production_reviewer', 'production_operator'] };
const configuration: ProfileAnamnesisConfiguration = { mode: 'test', persistence: 'memory', databasePoolMax: 2, databaseStatementTimeoutMs: 5_000, migrationMode: 'apply', developmentDemoActor: false, alphaLocalDemo: false, deterministicModelDemo: true, liveProviderValidation: false };
const script = approvedScript();
const scripts: ApprovedScriptPort = {
  requireApprovedScript: async (actor, profileId, scriptVersionId) => {
    if (actor.tenantId !== OWNER.tenantId || profileId !== script.profileId || scriptVersionId !== script.id) throw new GraphKernelError('APPROVED_SCRIPT_VERSION_NOT_FOUND', 'Approved script not found');
    return script;
  },
  listApprovedScripts: async (actor, profileId) => actor.tenantId === OWNER.tenantId && profileId === script.profileId ? [script] : [],
};
const passed: string[] = [];

async function main() {
  const runtime = await createProductionServerRuntime({ actor: OWNER, configuration, scripts });
  let workspace = await runtime.application.retrieveWorkspace(OWNER, script.profileId);
  check('approved ScriptVersion is the only entry input', workspace.approvedScripts.length === 1);
  workspace = await runtime.application.startRun(OWNER, { commandId: 'start-001', profileId: script.profileId, scriptVersionId: script.id });
  check('start creates one graph-backed production run', workspace.runs.length === 1);
  check('run binds exact ScriptVersion immutable hash', workspace.runs[0].scriptImmutableHash === script.immutableHash);
  check('deterministic production package is persisted', workspace.packages.length === 1);
  check('storyboard preserves every script segment', workspace.packages[0].storyboard.length === script.segments.length);
  check('storyboard preserves spoken citation links', workspace.packages[0].storyboard[0].spokenCitationIds[0] === script.segments[0].spokenCitationIds[0]);
  check('storyboard preserves on-screen citation links', workspace.packages[0].storyboard[0].onScreenCitationIds[0] === script.segments[0].onScreenCitationIds[0]);
  check('asset manifest carries rights and provenance', workspace.packages[0].assets.every((asset) => asset.rightsStatus === 'approved_for_use' && asset.provenance.scriptVersionId === script.id));
  check('generated assets require visible disclosure', workspace.packages[0].assets.some((asset) => asset.disclosureRequired));
  check('production package has an integrity hash', /^[a-f0-9]{64}$/.test(workspace.packages[0].immutableHash));
  let task = requiredTask(workspace, 'production_plan_approval_gate');
  check('plan suspends on durable ReviewTask contract', task.requiredRole === 'production_reviewer');
  workspace = await runtime.application.resolvePlanReview(REVIEWER, { commandId: 'plan-approve-001', profileId: script.profileId, graphRunId: workspace.runs[0].id, reviewTaskId: task.id, action: 'approve', notes: 'Plan sintético revisado.' });
  check('plan approval provenance remains separate and durable', workspace.packages[0].approval?.reviewTaskId === task.id);
  check('approved plan advances to media gate', workspace.runs[0].status === 'awaiting_media');
  task = requiredTask(workspace, 'media_validation_gate');
  check('media gate requires production operator', task.requiredRole === 'production_operator');
  workspace = await runtime.application.submitMedia(REVIEWER, { commandId: 'media-fail-001', profileId: script.profileId, graphRunId: workspace.runs[0].id, reviewTaskId: task.id, action: 'edit_and_approve', media: mediaFor(workspace, false) });
  check('failed media QA persists a traceable report', workspace.qaReports.length === 1 && !workspace.qaReports[0].passed);
  check('failed media QA loops to a fresh ReviewTask', workspace.pendingReviews.some((item) => item.gateId === 'media_validation_gate' && item.id !== task.id));
  check('failed media never creates an approved version', workspace.approvedMediaVersions.length === 0);
  task = requiredTask(workspace, 'media_validation_gate');
  workspace = await runtime.application.submitMedia(REVIEWER, { commandId: 'media-pass-001', profileId: script.profileId, graphRunId: workspace.runs[0].id, reviewTaskId: task.id, action: 'edit_and_approve', media: mediaFor(workspace, true) });
  const passingReport = workspace.qaReports.find((report) => report.passed);
  check('passing QA evaluates fourteen controls', passingReport?.checks.length === 14);
  check('passing QA covers citations, transcript, rights and branding', ['transcript', 'spoken_citations', 'onscreen_citations', 'asset_rights', 'branding'].every((id) => passingReport?.checks.some((item) => item.id === id && item.passed)));
  check('passing QA advances to final human approval', workspace.runs[0].status === 'awaiting_final_review');
  task = requiredTask(workspace, 'final_media_approval_gate');
  check('final gate requires production reviewer', task.requiredRole === 'production_reviewer');
  workspace = await runtime.application.resolveFinalReview(REVIEWER, { commandId: 'final-approve-001', profileId: script.profileId, graphRunId: workspace.runs[0].id, reviewTaskId: task.id, action: 'approve', notes: 'Medio final validado.' });
  check('final approval completes the production graph', workspace.runs[0].status === 'completed');
  check('exactly one approved immutable media version persists', workspace.approvedMediaVersions.length === 1 && /^[a-f0-9]{64}$/.test(workspace.approvedMediaVersions[0].immutableHash));
  check('approved media binds script, package, output and QA', workspace.approvedMediaVersions[0].scriptVersionId === script.id && workspace.approvedMediaVersions[0].productionPackageId === workspace.packages[0].id && Boolean(workspace.approvedMediaVersions[0].qaReportId));
  const replay = await runtime.application.resolveFinalReview(REVIEWER, { commandId: 'final-approve-001', profileId: script.profileId, graphRunId: workspace.runs[0].id, reviewTaskId: task.id, action: 'approve', notes: 'Medio final validado.' });
  check('command receipt makes final approval idempotent', replay.approvedMediaVersions.length === 1);
  const outsiderWorkspace = await runtime.application.retrieveWorkspace(OUTSIDER, script.profileId);
  check('tenant isolation yields no cross-tenant production projection', outsiderWorkspace.runs.length === 0 && outsiderWorkspace.approvedScripts.length === 0);
  await assert.rejects(() => runtime.application.startRun(REVIEWER, { commandId: 'forbidden', profileId: script.profileId, scriptVersionId: script.id }), (error: unknown) => error instanceof GraphKernelError && error.code === 'REVIEW_ROLE_REQUIRED');
  check('production start requires profile owner role', true);
  await runtime.close();
  for (const name of passed) console.log(`[PASS] ${name}`);
  console.log(`Phase 5 production domain/workflow tests: ${passed.length} passed, 0 failed.`);
}

function requiredTask(workspace: Awaited<ReturnType<import('../lib/production-workflow').ProductionApplicationService['retrieveWorkspace']>>, gateId: string) { const task = workspace.pendingReviews.find((item) => item.gateId === gateId); assert(task); return task; }
function mediaFor(workspace: Awaited<ReturnType<import('../lib/production-workflow').ProductionApplicationService['retrieveWorkspace']>>, valid: boolean): MediaOutputInput {
  const productionPackage = workspace.packages[0];
  return { fileName: valid ? 'phase5-approved.mp4' : 'phase5-rejected.mp4', mimeType: 'video/mp4', codec: 'h264', width: 1080, height: 1920, durationMs: 45_000, sizeBytes: 8_000_000, sha256: (valid ? 'a' : 'b').repeat(64), transcript: valid ? script.segments.map((segment) => segment.narration).join(' ') : 'Transcripción que no coincide.', renderedCitationIds: valid ? script.citations.map((citation) => citation.id) : [], assetChecksums: valid ? productionPackage.assets.map((asset) => asset.checksum) : [], brandTokens: valid ? productionPackage.brandTokens : [], disclosureText: valid ? productionPackage.requiredDisclosure : 'Sin disclosure', synthetic: true };
}
function approvedScript(): ScriptVersionRecord {
  const unsigned: Omit<ScriptVersionRecord, 'immutableHash'> = { id: 'script-version-p5-001', tenantId: OWNER.tenantId, profileId: 'profile-p5', graphRunId: 'editorial-run-p5', scriptDraftId: 'script-draft-p5', editorialNoteId: 'note-p5', version: 1, title: 'Guion aprobado para producción', segments: [{ id: 'segment-hook', order: 1, kind: 'hook', narration: 'Un dato verificable abre esta historia.', claimIds: ['claim-1'], spokenCitationIds: ['citation-1'], onScreenCitationIds: ['citation-1'] }, { id: 'segment-close', order: 2, kind: 'close', narration: 'La conclusión conserva el contexto y la fuente.', claimIds: ['claim-1'], spokenCitationIds: [], onScreenCitationIds: ['citation-1'] }], citations: [{ id: 'citation-1', tenantId: OWNER.tenantId, profileId: 'profile-p5', graphRunId: 'editorial-run-p5', claimId: 'claim-1', sourceItemId: 'source-1', spoken: 'Según la fuente sintética.', onScreen: 'Fuente sintética · 2026', sourceUrl: 'https://example.com/source', createdAt: '2026-08-10T10:00:00.000Z' }], approval: { reviewTaskId: 'script-review-p5', reviewerId: 'script-reviewer-p5', reviewerRole: 'script_reviewer', action: 'approve', approvedAt: '2026-08-10T10:00:00.000Z' }, createdAt: '2026-08-10T10:00:00.000Z' };
  return { ...unsigned, immutableHash: stableScriptVersionHash(unsigned) };
}
function check(name: string, condition: boolean) { assert(condition, name); passed.push(name); }
void main();
