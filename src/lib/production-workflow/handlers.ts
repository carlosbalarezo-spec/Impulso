import { GraphKernelError, NodeRegistry, isJsonObject, payloadOf, type JsonObject, type NodeExecutionContext, type NodeExecutionResult, type StatePatch } from '../graph-kernel';
import type { ProductionRepository } from './repository';
import type { MediaOutputInput, ProductionAdapter, ProductionDocument, ProductionIdFactory, ProductionQaCheck, ProductionScope, ProductionVideoSpec, ScriptVersionRecord } from './types';
import { PRODUCTION_POLICY_VERSION } from './types';
import { stableApprovedMediaHash, stableId, stablePackageHash } from './validation';

export function createProductionNodeRegistry(dependencies: { repository: ProductionRepository; adapter: ProductionAdapter; script: ScriptVersionRecord; ids: ProductionIdFactory; now: () => string }): NodeRegistry {
  const registry = new NodeRegistry();
  registry.registerNode('build_production_package', (context) => buildPackage(context, dependencies));
  registry.registerNode('validate_media', (context) => validateMedia(context, dependencies));
  registry.registerNode('persist_approved_media_version', (context) => persistApprovedMedia(context, dependencies));
  return registry;
}

async function buildPackage(context: NodeExecutionContext, dependencies: Parameters<typeof createProductionNodeRegistry>[0]): Promise<NodeExecutionResult> {
  const input = requireObject(context.input, 'production graph input');
  const scope = scopeFromInput(input);
  const now = dependencies.now();
  const productionPackage = await dependencies.repository.transaction(scope, (document) => {
    const existing = document.packages.find((record) => record.graphRunId === context.graphRunId);
    if (existing) return existing;
    const draft = dependencies.adapter.buildPackage(dependencies.script);
    const packageId = stableId('production-package', context.graphRunId, dependencies.script.id);
    const unsigned = {
      id: packageId, tenantId: scope.tenantId, profileId: scope.profileId, graphRunId: context.graphRunId,
      scriptVersionId: dependencies.script.id, scriptImmutableHash: dependencies.script.immutableHash, version: 1,
      ...draft, status: 'pending_review' as const, createdAt: now, updatedAt: now,
    };
    const record = { ...unsigned, immutableHash: stablePackageHash(unsigned) };
    document.packages.push(record);
    document.runs.push({ id: context.graphRunId, tenantId: scope.tenantId, userId: scope.userId, profileId: scope.profileId, scriptVersionId: dependencies.script.id, scriptImmutableHash: dependencies.script.immutableHash, videoSpec: requireVideoSpec(input), status: 'awaiting_plan_review', packageId, createdAt: now, updatedAt: now });
    return record;
  });
  context.recordToolCall(stableId('call', context.graphRunId, context.nodeId), payloadOf({ capability: dependencies.adapter.id, externalRequest: false, sceneCount: productionPackage.storyboard.length, assetCount: productionPackage.assets.length }));
  return { output: payloadOf({ packageId: productionPackage.id, idempotencyKey: requireString(input, 'idempotencyKey') }), patches: [patch('/phase', 'plan_review'), patch('/packageId', productionPackage.id)], sideEffects: [{ key: requireString(input, 'idempotencyKey'), description: 'Persist immutable production package', payload: payloadOf({ packageId: productionPackage.id }) }], trace: { deterministic: true, operation: 'production_package_built' } };
}

async function validateMedia(context: NodeExecutionContext, dependencies: Parameters<typeof createProductionNodeRegistry>[0]): Promise<NodeExecutionResult> {
  const input = requireObject(context.input, 'media review decision');
  const payload = requireObject(input.payload, 'media review payload');
  const media = payload.media as unknown;
  if (!media || !isJsonObject(media)) throw new GraphKernelError('MEDIA_OUTPUT_REQUIRED', 'A validated media output is required');
  const parsed = media as unknown as MediaOutputInput;
  const scope = scopeFromState(context);
  const now = dependencies.now();
  const result = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const productionPackage = requirePackage(document, run.packageId);
    const outputId = stableId('media-output', context.graphRunId, parsed.sha256);
    let output = document.mediaOutputs.find((record) => record.id === outputId);
    if (!output) {
      output = { ...parsed, id: outputId, tenantId: scope.tenantId, profileId: scope.profileId, graphRunId: context.graphRunId, productionPackageId: productionPackage.id, submittedBy: requireString(input, 'reviewerId'), submittedAt: now };
      document.mediaOutputs.push(output);
    }
    let report = document.qaReports.find((record) => record.mediaOutputId === output!.id);
    if (!report) {
      const checks = qaChecks(output, productionPackage, dependencies.script);
      report = { id: stableId('production-qa', output.id, PRODUCTION_POLICY_VERSION), tenantId: scope.tenantId, profileId: scope.profileId, graphRunId: context.graphRunId, productionPackageId: productionPackage.id, mediaOutputId: output.id, policyVersion: PRODUCTION_POLICY_VERSION, checks, passed: checks.every((check) => check.passed), createdAt: now };
      document.qaReports.push(report);
    }
    run.latestMediaOutputId = output.id; run.latestQaReportId = report.id; run.status = report.passed ? 'awaiting_final_review' : 'awaiting_media'; run.updatedAt = now;
    return { output, report };
  });
  return { output: payloadOf({ route: result.report.passed ? 'final_review' : 'resubmit_media', mediaOutputId: result.output.id, qaReportId: result.report.id, passed: result.report.passed }), patches: [patch('/phase', result.report.passed ? 'final_review' : 'media_resubmission'), patch('/mediaOutputId', result.output.id), patch('/qaReportId', result.report.id)], trace: { deterministic: true, operation: 'media_validated', policyVersion: PRODUCTION_POLICY_VERSION, passed: result.report.passed } };
}

async function persistApprovedMedia(context: NodeExecutionContext, dependencies: Parameters<typeof createProductionNodeRegistry>[0]): Promise<NodeExecutionResult> {
  const input = requireObject(context.input, 'final review decision');
  const payload = requireObject(input.payload, 'final review payload');
  const scope = scopeFromState(context);
  const now = dependencies.now();
  const record = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const existing = document.approvedMediaVersions.find((item) => item.graphRunId === context.graphRunId);
    if (existing) return existing;
    const mediaOutput = document.mediaOutputs.find((item) => item.id === run.latestMediaOutputId);
    const qaReport = document.qaReports.find((item) => item.id === run.latestQaReportId);
    if (!mediaOutput || !qaReport?.passed) throw new GraphKernelError('PRODUCTION_QA_NOT_PASSED', 'Final approval requires a passing QA report');
    const reviewerId = requireString(input, 'reviewerId');
    const unsigned = {
      id: stableId('approved-media', context.graphRunId, mediaOutput.sha256), tenantId: scope.tenantId, profileId: scope.profileId,
      graphRunId: context.graphRunId, productionPackageId: mediaOutput.productionPackageId, scriptVersionId: run.scriptVersionId,
      mediaOutputId: mediaOutput.id, qaReportId: qaReport.id, version: document.approvedMediaVersions.filter((item) => item.profileId === scope.profileId).length + 1,
      approval: { reviewTaskId: requireString(payload, 'reviewTaskId'), reviewerId, reviewerRole: 'production_reviewer' as const, action: 'approve' as const, notes: optionalString(input.notes), approvedAt: now },
      createdAt: now,
    };
    const approved = { ...unsigned, immutableHash: stableApprovedMediaHash(unsigned) };
    document.approvedMediaVersions.push(approved);
    run.approvedMediaVersionId = approved.id; run.status = 'completed'; run.pendingReviewTaskId = undefined; run.updatedAt = now;
    return approved;
  });
  return { output: payloadOf({ approvedMediaVersionId: record.id, immutableHash: record.immutableHash, idempotencyKey: requireString(payload, 'idempotencyKey') }), patches: [patch('/phase', 'complete'), patch('/approvedMediaVersionId', record.id)], sideEffects: [{ key: requireString(payload, 'idempotencyKey'), description: 'Persist immutable approved media version', payload: payloadOf({ approvedMediaVersionId: record.id }) }], trace: { deterministic: true, operation: 'approved_media_persisted' } };
}

function qaChecks(media: MediaOutputInput, productionPackage: ProductionDocument['packages'][number], script: ScriptVersionRecord): ProductionQaCheck[] {
  const narration = normalize(script.segments.map((segment) => segment.narration).join(' '));
  const rendered = new Set(media.renderedCitationIds);
  const spoken = new Set(script.segments.flatMap((segment) => segment.spokenCitationIds));
  const onscreen = new Set(script.segments.flatMap((segment) => segment.onScreenCitationIds));
  const assetChecksums = new Set(media.assetChecksums);
  const brandTokens = new Set(media.brandTokens);
  const checks: ProductionQaCheck[] = [
    check('container', media.mimeType === 'video/mp4', 'MP4 container required'),
    check('codec', media.codec === 'h264', 'H.264 codec required'),
    check('portrait', media.height > media.width, 'Portrait output required'),
    check('resolution', media.width >= 720 && media.height >= 1280, 'Minimum 720×1280 required'),
    check('duration', media.durationMs >= 5_000 && media.durationMs <= 180_000, 'Duration must be 5–180 seconds'),
    check('size', media.sizeBytes <= 250_000_000, 'Maximum size is 250 MB'),
    check('checksum', /^[a-f0-9]{64}$/.test(media.sha256), 'Media SHA-256 required'),
    check('transcript', normalize(media.transcript) === narration, 'Transcript must match the approved script narration'),
    check('spoken_citations', [...spoken].every((id) => rendered.has(id)), 'All spoken citations must be rendered'),
    check('onscreen_citations', [...onscreen].every((id) => rendered.has(id)), 'All on-screen citations must be rendered'),
    check('asset_checksums', productionPackage.assets.every((asset) => assetChecksums.has(asset.checksum)), 'All manifest asset checksums must be present'),
    check('asset_rights', productionPackage.assets.every((asset) => asset.rightsStatus === 'approved_for_use'), 'All assets require approved rights'),
    check('branding', productionPackage.brandTokens.every((token) => brandTokens.has(token)), 'All required brand tokens must be rendered'),
    check('disclosure', normalize(media.disclosureText) === normalize(productionPackage.requiredDisclosure), 'Required AI disclosure must be rendered'),
  ];
  return checks;
}

function check(id: ProductionQaCheck['id'], passed: boolean, detail: string): ProductionQaCheck { return { id, passed, detail }; }
function normalize(value: string): string { return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es'); }
function requireRun(document: ProductionDocument, id: string, scope: ProductionScope) { const run = document.runs.find((item) => item.id === id && item.tenantId === scope.tenantId && item.profileId === scope.profileId); if (!run) throw new GraphKernelError('PRODUCTION_RUN_NOT_FOUND', 'Production run not found'); return run; }
function requirePackage(document: ProductionDocument, id?: string) { const record = document.packages.find((item) => item.id === id); if (!record) throw new GraphKernelError('PRODUCTION_PACKAGE_NOT_FOUND', 'Production package not found'); return record; }
function scopeFromInput(input: JsonObject): ProductionScope { return { tenantId: requireString(input, 'tenantId'), userId: requireString(input, 'userId'), profileId: requireString(input, 'profileId'), roles: [] }; }
function scopeFromState(context: NodeExecutionContext): ProductionScope { return { tenantId: requireString(context.state.data, 'tenantId'), userId: requireString(context.state.data, 'userId'), profileId: requireString(context.state.data, 'profileId'), roles: [] }; }
function requireObject(value: unknown, label: string): JsonObject { if (!isJsonObject(value)) throw new GraphKernelError('INVALID_PRODUCTION_PAYLOAD', `${label} must be an object`); return value; }
function requireString(value: JsonObject, key: string): string { const item = value[key]; if (typeof item !== 'string' || !item) throw new GraphKernelError('INVALID_PRODUCTION_PAYLOAD', `${key} must be a non-empty string`); return item; }
function optionalString(value: unknown): string | undefined { return typeof value === 'string' && value ? value : undefined; }
function requireVideoSpec(value: JsonObject): ProductionVideoSpec { const spec = value.videoSpec; if (!isJsonObject(spec)) throw new GraphKernelError('INVALID_PRODUCTION_PAYLOAD', 'videoSpec must be present'); return spec as unknown as ProductionVideoSpec; }
function patch(path: string, value: string): StatePatch { return { op: 'replace', path, value }; }
