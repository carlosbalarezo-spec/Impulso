import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GraphKernelError } from '../lib/graph-kernel';
import { stableScriptVersionHash } from '../lib/editorial-workflow/validation';
import {
  OPENMONTAGE_INSPECTED_COMMIT,
  parseVideoBriefV1,
  parseVideoResultManifestV1,
  type VideoResultManifestV1,
} from '../lib/openmontage-handoff/contracts';
import type { ActorScope, ProfileAnamnesisConfiguration } from '../lib/profile-anamnesis';
import { createProductionServerRuntime, type ApprovedScriptPort, type ProductionWorkspaceProjection, type ScriptVersionRecord } from '../lib/production-workflow';
import { FFmpegService } from '../lib/video/ffmpeg';
import { checksumFile, VideoAssetStorage } from '../lib/video/storage';

const execute = promisify(execFile);
const OWNER: ActorScope = { tenantId: 'tenant-openmontage-fixture', userId: 'owner-openmontage-fixture', roles: ['profile_owner'] };
const OPERATOR: ActorScope = { tenantId: OWNER.tenantId, userId: 'operator-openmontage-fixture', roles: ['production_reviewer', 'production_operator'] };
const configuration: ProfileAnamnesisConfiguration = { mode: 'test', persistence: 'memory', databasePoolMax: 2, databaseStatementTimeoutMs: 5_000, migrationMode: 'apply', developmentDemoActor: false, alphaLocalDemo: false, deterministicModelDemo: true, liveProviderValidation: false };
const script = approvedScript();
const scripts: ApprovedScriptPort = {
  requireApprovedScript: async (actor, profileId, scriptVersionId) => {
    if (actor.tenantId !== OWNER.tenantId || profileId !== script.profileId || scriptVersionId !== script.id) throw new GraphKernelError('APPROVED_SCRIPT_VERSION_NOT_FOUND', 'Approved immutable ScriptVersion not found');
    return script;
  },
  listApprovedScripts: async (actor, profileId) => actor.tenantId === OWNER.tenantId && profileId === script.profileId ? [script] : [],
};
const passed: string[] = [];

async function main() {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-openmontage-test-'));
  const fixtureDirectory = path.join(temporary, 'fixture');
  fs.mkdirSync(fixtureDirectory, { mode: 0o700 });
  const ffmpeg = new FFmpegService({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', maxUploadBytes: 200 * 1024 * 1024 });
  const runtime = await createProductionServerRuntime({
    actor: OWNER, configuration, scripts,
    handoff: { storage: new VideoAssetStorage({ rootPath: path.join(temporary, 'private-storage') }), ffmpeg },
  });
  try {
    await expectCode(() => runtime.application.startRun(OWNER, { commandId: 'unapproved-script', profileId: script.profileId, scriptVersionId: 'script-draft-not-approved' }), 'APPROVED_SCRIPT_VERSION_NOT_FOUND');
    pass('an unapproved script cannot start a VideoJob');

    let workspace = await runtime.application.startRun(OWNER, {
      commandId: 'openmontage-start', profileId: script.profileId, scriptVersionId: script.id,
      videoSpec: { language: 'es-PE', targetDurationSeconds: 5, durationToleranceSeconds: 1, width: 1080, height: 1920, aspectRatio: '9:16', fps: 30, platforms: ['youtube_shorts', 'instagram_reels', 'tiktok'] },
    });
    const runId = workspace.runs[0].id;
    assert.equal(workspace.runs[0].videoSpec.targetDurationSeconds, 5);
    pass('approved script creates the canonical graph-backed VideoJob with an explicit video spec');
    await expectCode(() => runtime.openMontageHandoff.exportPackage(OPERATOR, { profileId: script.profileId, graphRunId: runId }), 'OPENMONTAGE_EXPORT_NOT_READY');
    pass('export is blocked before human production-plan approval');

    const planTask = requiredTask(workspace, 'production_plan_approval_gate');
    workspace = await runtime.application.resolvePlanReview(OPERATOR, { commandId: 'openmontage-plan', profileId: script.profileId, graphRunId: runId, reviewTaskId: planTask.id, action: 'approve', notes: 'Fixture plan approved for offline verification.' });
    const mediaTask = requiredTask(workspace, 'media_validation_gate');
    const firstExport = await runtime.openMontageHandoff.exportPackage(OPERATOR, { profileId: script.profileId, graphRunId: runId });
    const secondExport = await runtime.openMontageHandoff.exportPackage(OPERATOR, { profileId: script.profileId, graphRunId: runId });
    assert.equal(secondExport.json, firstExport.json);
    assert.equal(secondExport.sha256, firstExport.sha256);
    assert.equal((await runtime.application.retrieveWorkspace(OPERATOR, script.profileId)).handoffs.length, 1);
    pass('VideoBrief export is byte-idempotent and records one handoff');

    const brief = parseVideoBriefV1(JSON.parse(firstExport.json) as unknown);
    assert.equal(brief.scriptHash, script.immutableHash);
    assert.deepEqual(brief.approvedScript.segments, script.segments);
    assert.equal(brief.language, 'es-PE');
    assert.equal(brief.format.width, 1080);
    assert.equal(brief.format.height, 1920);
    assert.equal(brief.format.fps, 30);
    assert.equal(brief.budget.maximumMicros, 2_000_000);
    assert.equal(brief.budget.perActionApprovalMicros, 500_000);
    assert.equal(brief.budget.paidCallsAuthorized, false);
    assert(!/(?:Bearer\s+\S+|sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,})/.test(firstExport.json));
    pass('VideoBrief v1 validates immutable script, es-PE, portrait format, policy, budget, and no secret-like values');

    const briefSchema = JSON.parse(fs.readFileSync('architecture/schemas/video-brief-v1.schema.json', 'utf8')) as { $id: string; additionalProperties: boolean };
    const resultSchema = JSON.parse(fs.readFileSync('architecture/schemas/video-result-manifest-v1.schema.json', 'utf8')) as { $id: string; additionalProperties: boolean };
    assert.match(briefSchema.$id, /video-brief-v1/); assert.equal(briefSchema.additionalProperties, false);
    assert.match(resultSchema.$id, /video-result-manifest-v1/); assert.equal(resultSchema.additionalProperties, false);
    pass('both published JSON Schemas are parseable and closed');

    await createFixture(fixtureDirectory);
    const manifest = await resultManifest(workspace, fixtureDirectory);
    assert.equal(parseVideoResultManifestV1(manifest).openMontage.commitSha, OPENMONTAGE_INSPECTED_COMMIT);
    pass('synthetic sports fixture manifest validates against VideoResultManifest v1');

    const manipulatedHash = structuredClone(manifest); manipulatedHash.scriptHash = 'f'.repeat(64);
    await expectCode(() => runtime.openMontageHandoff.importResult(OPERATOR, importCommand(runId, mediaTask.id, manipulatedHash, fixtureDirectory, 'manipulated-hash')), 'OPENMONTAGE_SCRIPT_HASH_MISMATCH');
    pass('manifest with a manipulated approved-script hash is rejected');

    const wrongCommit = structuredClone(manifest); wrongCommit.openMontage.commitSha = 'a'.repeat(40);
    await expectCode(() => runtime.openMontageHandoff.importResult(OPERATOR, importCommand(runId, mediaTask.id, wrongCommit, fixtureDirectory, 'wrong-commit')), 'OPENMONTAGE_COMMIT_MISMATCH');
    pass('manifest from an unpinned OpenMontage commit is rejected');

    const secretLike = structuredClone(manifest); secretLike.warnings = ['Bearer fixture_token_value_1234567890'];
    await expectCode(() => runtime.openMontageHandoff.importResult(OPERATOR, importCommand(runId, mediaTask.id, secretLike, fixtureDirectory, 'secret-like')), 'OPENMONTAGE_SECRET_MATERIAL_FORBIDDEN');
    pass('secret-like values are rejected before storage or logging');

    const unsafePath = structuredClone(manifest); unsafePath.artifacts[0].path = '../final.mp4';
    await expectCode(() => runtime.openMontageHandoff.importResult(OPERATOR, importCommand(runId, mediaTask.id, unsafePath, fixtureDirectory, 'unsafe-path')), 'INVALID_VIDEO_RESULT_MANIFEST');
    const windowsPath = structuredClone(manifest); windowsPath.artifacts[0].path = 'C:\\fixture\\final.mp4';
    await expectCode(() => runtime.openMontageHandoff.importResult(OPERATOR, importCommand(runId, mediaTask.id, windowsPath, fixtureDirectory, 'windows-path')), 'INVALID_VIDEO_RESULT_MANIFEST');
    pass('POSIX traversal and Windows absolute/backslash artifact paths are rejected');

    const missing = importCommand(runId, mediaTask.id, manifest, fixtureDirectory, 'missing-file'); missing.files.pop();
    await expectCode(() => runtime.openMontageHandoff.importResult(OPERATOR, missing), 'OPENMONTAGE_ARTIFACT_SET_INVALID');
    pass('missing artifact sets fail closed before graph resumption');

    const incompatiblePath = path.join(fixtureDirectory, 'incompatible.mp4');
    fs.writeFileSync(incompatiblePath, 'IMPULSO OFFLINE FIXTURE — deliberately not a video', { mode: 0o600 });
    const incompatible = structuredClone(manifest);
    const finalArtifact = incompatible.artifacts.find((artifact) => artifact.role === 'final_video')!;
    finalArtifact.sha256 = await checksumFile(incompatiblePath); finalArtifact.sizeBytes = fs.statSync(incompatiblePath).size;
    const incompatibleCommand = importCommand(runId, mediaTask.id, incompatible, fixtureDirectory, 'incompatible-video');
    incompatibleCommand.files.find((file) => file.role === 'final_video')!.absolutePath = incompatiblePath;
    await expectCode(() => runtime.openMontageHandoff.importResult(OPERATOR, incompatibleCommand), 'OPENMONTAGE_MEDIA_VALIDATION_FAILED');
    pass('non-playable media is rejected by real FFprobe validation');

    workspace = await runtime.openMontageHandoff.importResult(OPERATOR, importCommand(runId, mediaTask.id, manifest, fixtureDirectory, 'valid-import'));
    assert.equal(workspace.runs[0].status, 'awaiting_final_review');
    assert.equal(workspace.handoffs[0].status, 'ready_for_editorial_review');
    assert.equal(workspace.handoffs[0].artifacts.length, 5);
    assert.equal(workspace.handoffs[0].actualCostMicros, 0);
    assert.equal(workspace.handoffs[0].qaPassed, true);
    assert.equal(workspace.approvedMediaVersions.length, 0);
    pass('valid import links five artifacts, cost, provenance and QA, then stops at final human review');

    const storedFinal = workspace.handoffs[0].artifacts.find((artifact) => artifact.role === 'final_video')!;
    const resolved = await runtime.openMontageHandoff.resolveArtifact(OWNER, script.profileId, runId, storedFinal.id);
    assert.equal(resolved.sha256, manifest.artifacts.find((artifact) => artifact.role === 'final_video')!.sha256);
    assert.equal(resolved.mimeType, 'video/mp4');
    pass('private artifact retrieval rechecks persisted size and SHA-256');

    const retry = await runtime.openMontageHandoff.importResult(OPERATOR, importCommand(runId, mediaTask.id, manifest, fixtureDirectory, 'valid-import-retry'));
    assert.equal(retry.handoffs[0].artifacts.length, 5);
    assert.equal(retry.mediaOutputs.length, 1);
    pass('a retry of the identical result is idempotent');

    const finalTask = requiredTask(workspace, 'final_media_approval_gate');
    workspace = await runtime.application.resolveFinalReview(OPERATOR, { commandId: 'openmontage-final-review', profileId: script.profileId, graphRunId: runId, reviewTaskId: finalTask.id, action: 'approve', notes: 'Technically valid fixture approved only for test evidence.' });
    assert.equal(workspace.runs[0].status, 'completed');
    assert.equal(workspace.approvedMediaVersions.length, 1);
    const routeSources = [
      fs.readFileSync('src/app/api/production-workflow/openmontage/export/route.ts', 'utf8'),
      fs.readFileSync('src/app/api/production-workflow/openmontage/import/route.ts', 'utf8'),
      fs.readFileSync('src/lib/openmontage-handoff/service.ts', 'utf8'),
    ].join('\n');
    assert.doesNotMatch(routeSources, /youtube\.com\/upload|tiktok.*publish|instagram.*publish/i);
    pass('only a separate final ReviewTask approves media; no publication integration exists');

    for (const name of passed) console.log(`[PASS] ${name}`);
    console.log(`OpenMontage offline file-handoff tests: ${passed.length} passed, 0 failed.`);
  } finally {
    await runtime.close();
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

async function createFixture(directory: string): Promise<void> {
  const finalVideo = path.join(directory, 'final.mp4');
  await execute('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=0x18203a:s=1080x1920:r=30:d=5',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=5',
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '35',
    '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', finalVideo,
  ], { maxBuffer: 8 * 1024 * 1024 });
  await execute('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', finalVideo, '-frames:v', '1', '-vf', 'scale=270:480', path.join(directory, 'thumbnail.png')], { maxBuffer: 8 * 1024 * 1024 });
  fs.writeFileSync(path.join(directory, 'captions.srt'), '1\n00:00:00,000 --> 00:00:05,000\nEl fixture deportivo sintético conserva el guion aprobado.\n', { mode: 0o600 });
  fs.writeFileSync(path.join(directory, 'asset-manifest.json'), `${JSON.stringify({ fixture: true, sensitive: false, assets: [{ id: 'fixture-color-field', source: 'offline-ffmpeg', license: 'synthetic-test-only' }] }, null, 2)}\n`, { mode: 0o600 });
  fs.writeFileSync(path.join(directory, 'qa-report.json'), `${JSON.stringify({ fixture: true, passed: true, checks: ['ffprobe', 'script-binding', 'audio'] }, null, 2)}\n`, { mode: 0o600 });
}

async function resultManifest(workspace: ProductionWorkspaceProjection, directory: string): Promise<VideoResultManifestV1> {
  const run = workspace.runs[0]; const productionPackage = workspace.packages[0];
  const ffmpeg = new FFmpegService({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' });
  const inspection = await ffmpeg.validateMedia(path.join(directory, 'final.mp4'), 'video');
  const assetProvenance = productionPackage.assets.map((asset) => ({ assetId: asset.id, kind: asset.kind, source: 'Synthetic offline color-field fixture generated locally.', license: 'Synthetic test fixture; not for publication.', commercialUseAllowed: true, synthetic: true, transformations: ['FFmpeg color composition for deterministic test only.'], sha256: asset.checksum }));
  const qa = { passed: true, checks: [{ id: 'offline_fixture_ffprobe', status: 'passed' as const, detail: 'Locally generated fixture passed pre-import inspection.' }] };
  fs.writeFileSync(path.join(directory, 'asset-manifest.json'), `${JSON.stringify({ contract: 'openmontage.asset-manifest/v1', assets: assetProvenance }, null, 2)}\n`, { mode: 0o600 });
  fs.writeFileSync(path.join(directory, 'qa-report.json'), `${JSON.stringify({ contract: 'openmontage.qa-report/v1', ...qa }, null, 2)}\n`, { mode: 0o600 });
  const artifact = async (role: VideoResultManifestV1['artifacts'][number]['role'], fileName: string, mimeType: VideoResultManifestV1['artifacts'][number]['mimeType']) => ({ role, path: fileName, mimeType, sha256: await checksumFile(path.join(directory, fileName)), sizeBytes: fs.statSync(path.join(directory, fileName)).size });
  return parseVideoResultManifestV1({
    contract: 'impulso.video-result-manifest/v1', jobId: run.id, contentId: script.editorialNoteId, profileId: script.profileId,
    productionPackageId: productionPackage.id, scriptVersionId: script.id, scriptHash: script.immutableHash,
    openMontage: { repository: 'https://github.com/calesthio/OpenMontage', commitSha: OPENMONTAGE_INSPECTED_COMMIT, pipeline: 'hybrid', renderer: 'ffmpeg' },
    providers: [{ capability: 'compose', provider: 'offline_fixture', model: 'none' }],
    artifacts: [
      await artifact('final_video', 'final.mp4', 'video/mp4'), await artifact('captions', 'captions.srt', 'application/x-subrip'),
      await artifact('thumbnail', 'thumbnail.png', 'image/png'), await artifact('asset_manifest', 'asset-manifest.json', 'application/json'),
      await artifact('qa_report', 'qa-report.json', 'application/json'),
    ],
    assetProvenance,
    costs: { currency: 'USD', maximumMicros: 2_000_000, perActionApprovalMicros: 500_000, estimatedMicros: 0, actualMicros: 0, approvedPaidActions: [] },
    qa,
    media: { durationMs: Math.round(inspection.metadata.durationSeconds! * 1_000), width: 1080, height: 1920, codec: 'h264', fps: 30, audio: { present: true, codec: inspection.metadata.audioCodec!, channels: 1 } },
    renderedContent: { transcript: script.segments.map((segment) => segment.narration).join(' '), renderedCitationIds: script.citations.map((citation) => citation.id), assetChecksums: productionPackage.assets.map((asset) => asset.checksum), brandTokens: productionPackage.brandTokens, disclosureText: productionPackage.requiredDisclosure, synthetic: true },
    warnings: ['Fixture sintético: no fue producido por OpenMontage ni evaluado por calidad editorial.'], degradations: [], failures: [],
    approvals: [
      { gate: 'scene_plan', decision: 'approved', actorId: 'fixture-reviewer', decidedAt: '2026-08-26T12:00:00.000Z' },
      { gate: 'asset_selection', decision: 'approved', actorId: 'fixture-reviewer', decidedAt: '2026-08-26T12:01:00.000Z' },
      { gate: 'render', decision: 'approved', actorId: 'fixture-reviewer', decidedAt: '2026-08-26T12:02:00.000Z' },
    ],
    publication: { attempted: false, destinations: [] }, completedAt: '2026-08-26T12:03:00.000Z',
  });
}

function importCommand(graphRunId: string, reviewTaskId: string, manifest: VideoResultManifestV1, directory: string, commandId: string) {
  return {
    commandId, profileId: script.profileId, graphRunId, reviewTaskId, manifest,
    files: [
      { role: 'final_video' as const, fileName: 'final.mp4', absolutePath: path.join(directory, 'final.mp4') },
      { role: 'captions' as const, fileName: 'captions.srt', absolutePath: path.join(directory, 'captions.srt') },
      { role: 'thumbnail' as const, fileName: 'thumbnail.png', absolutePath: path.join(directory, 'thumbnail.png') },
      { role: 'asset_manifest' as const, fileName: 'asset-manifest.json', absolutePath: path.join(directory, 'asset-manifest.json') },
      { role: 'qa_report' as const, fileName: 'qa-report.json', absolutePath: path.join(directory, 'qa-report.json') },
    ],
  };
}

function requiredTask(workspace: ProductionWorkspaceProjection, gateId: string) { const task = workspace.pendingReviews.find((item) => item.gateId === gateId); assert(task); return task; }
async function expectCode(action: () => Promise<unknown>, code: string) { await assert.rejects(action, (error: unknown) => error instanceof GraphKernelError && error.code === code, `expected ${code}`); }
function pass(name: string) { passed.push(name); }
function approvedScript(): ScriptVersionRecord {
  const unsigned: Omit<ScriptVersionRecord, 'immutableHash'> = {
    id: 'script-version-openmontage-fixture', tenantId: OWNER.tenantId, profileId: 'profile-openmontage-fixture', graphRunId: 'editorial-openmontage-fixture', scriptDraftId: 'script-draft-openmontage-fixture', editorialNoteId: 'content-openmontage-fixture', version: 1,
    title: 'Fixture deportivo sintético',
    segments: [{ id: 'segment-fixture', order: 1, kind: 'analysis', narration: 'El fixture deportivo sintético conserva el guion aprobado.', claimIds: ['claim-fixture'], spokenCitationIds: ['citation-fixture'], onScreenCitationIds: ['citation-fixture'] }],
    citations: [{ id: 'citation-fixture', tenantId: OWNER.tenantId, profileId: 'profile-openmontage-fixture', graphRunId: 'editorial-openmontage-fixture', claimId: 'claim-fixture', sourceItemId: 'source-fixture', spoken: 'Según el fixture sintético.', onScreen: 'Fixture sintético · sin datos reales', sourceUrl: 'https://example.com/impulso-fixture', createdAt: '2026-08-26T10:00:00.000Z' }],
    approval: { reviewTaskId: 'script-review-fixture', reviewerId: 'script-reviewer-fixture', reviewerRole: 'script_reviewer', action: 'approve', approvedAt: '2026-08-26T10:01:00.000Z' }, createdAt: '2026-08-26T10:02:00.000Z',
  };
  return { ...unsigned, immutableHash: stableScriptVersionHash(unsigned) };
}

void main();
