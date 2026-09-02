import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GraphKernelError } from '../graph-kernel';
import type { ActorScope } from '../profile-anamnesis';
import type { ProductionApplicationService } from '../production-workflow/application';
import type { ProductionRepository } from '../production-workflow/repository';
import type {
  ApprovedScriptPort,
  OpenMontageArtifactRole,
  OpenMontageHandoffRecord,
  OpenMontageStoredArtifact,
  ProductionPackageRecord,
  ProductionRunRecord,
  ProductionScope,
  ProductionWorkspaceProjection,
  ScriptVersionRecord,
} from '../production-workflow/types';
import { stableHash, stableId } from '../production-workflow/validation';
import type { FFmpegService, FootageInspection } from '../video/ffmpeg';
import { checksumFile, type VideoAssetStorage } from '../video/storage';
import {
  canonicalContractJson,
  OPENMONTAGE_ADAPTER_ID,
  OPENMONTAGE_INSPECTED_COMMIT,
  OPENMONTAGE_REPOSITORY,
  parseVideoBriefV1,
  parseVideoResultManifestV1,
  VIDEO_BRIEF_V1,
  VIDEO_RESULT_MANIFEST_V1,
  type VideoBriefV1,
  type VideoResultArtifact,
  type VideoResultManifestV1,
} from './contracts';

export interface OpenMontageExportCommand {
  profileId: string;
  graphRunId: string;
}

export interface OpenMontageImportFile {
  role: OpenMontageArtifactRole;
  fileName: string;
  mimeType?: string;
  absolutePath: string;
}

export interface OpenMontageImportCommand {
  commandId: string;
  profileId: string;
  graphRunId: string;
  reviewTaskId: string;
  manifest: unknown;
  files: OpenMontageImportFile[];
}

export interface OpenMontageExportResult {
  fileName: string;
  sha256: string;
  json: string;
  brief: VideoBriefV1;
}

export interface ResolvedOpenMontageArtifact {
  absolutePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

export class OpenMontageFileHandoffService {
  constructor(
    private readonly repository: ProductionRepository,
    private readonly scripts: ApprovedScriptPort,
    private readonly application: ProductionApplicationService,
    private readonly storage: VideoAssetStorage,
    private readonly ffmpeg: FFmpegService,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly maxUploadBytes = 200 * 1024 * 1024,
  ) {}

  async exportPackage(actor: ActorScope, input: OpenMontageExportCommand): Promise<OpenMontageExportResult> {
    requireRole(actor, 'production_operator');
    const scope = scopeOf(actor, input.profileId);
    const document = await this.repository.read(scope);
    const run = requireRun(document.runs, input.graphRunId);
    if (run.status !== 'awaiting_media') throw handoffError('OPENMONTAGE_EXPORT_NOT_READY', 'The production plan must be approved before export');
    const productionPackage = requirePackage(document.packages, run.packageId);
    if (productionPackage.status !== 'approved' || !productionPackage.approval) throw handoffError('OPENMONTAGE_EXPORT_NOT_READY', 'The production package lacks human plan approval');
    const script = await this.scripts.requireApprovedScript(actor, input.profileId, run.scriptVersionId);
    assertScriptBinding(run, script);
    const brief = buildVideoBrief(run, productionPackage, script);
    const json = canonicalContractJson(parseVideoBriefV1(brief));
    const briefSha256 = sha256Text(json);
    const handoffId = stableId('openmontage-handoff', run.id, VIDEO_BRIEF_V1);
    const existing = document.handoffs.find((record) => record.id === handoffId);
    if (existing) {
      if (existing.briefSha256 !== briefSha256) throw handoffError('OPENMONTAGE_BRIEF_INTEGRITY_FAILURE', 'The idempotent export no longer matches its recorded brief');
      return { fileName: exportFileName(run.id), sha256: briefSha256, json, brief };
    }

    const stored = await this.storage.writeTextArtifact({
      projectId: run.id,
      manifestVersion: 1,
      category: 'manifests',
      text: json,
      extension: '.json',
      producingTool: OPENMONTAGE_ADAPTER_ID,
      provenance: {
        kind: 'editorial', sourceArtifactIds: [], provider: 'impulso', synthetic: false,
        license: 'Impulso editorial handoff contract', notes: `Bound to ScriptVersion ${script.id}`,
      },
    });
    const exportedAt = this.now();
    await this.repository.transaction(scope, (working) => {
      const duplicate = working.handoffs.find((record) => record.id === handoffId);
      if (duplicate) {
        if (duplicate.briefSha256 !== briefSha256) throw handoffError('OPENMONTAGE_BRIEF_INTEGRITY_FAILURE', 'Concurrent export produced a different brief');
        return;
      }
      working.handoffs.push({
        id: handoffId, tenantId: scope.tenantId, profileId: scope.profileId, graphRunId: run.id,
        productionPackageId: productionPackage.id, scriptVersionId: script.id, scriptImmutableHash: script.immutableHash,
        adapterId: OPENMONTAGE_ADAPTER_ID, openMontageCommitSha: OPENMONTAGE_INSPECTED_COMMIT,
        status: 'exported', briefContract: VIDEO_BRIEF_V1, briefSha256, briefStorageKey: stored.storageKey,
        exportedAt, artifacts: [],
      });
    });
    return { fileName: exportFileName(run.id), sha256: briefSha256, json, brief };
  }

  async importResult(actor: ActorScope, input: OpenMontageImportCommand): Promise<ProductionWorkspaceProjection> {
    requireRole(actor, 'production_operator');
    const scope = scopeOf(actor, input.profileId);
    const manifest = parseVideoResultManifestV1(input.manifest);
    const manifestJson = canonicalContractJson(manifest);
    const manifestSha256 = sha256Text(manifestJson);
    const document = await this.repository.read(scope);
    const run = requireRun(document.runs, input.graphRunId);
    const handoff = document.handoffs.find((record) => record.graphRunId === run.id);
    if (!handoff) throw handoffError('OPENMONTAGE_EXPORT_REQUIRED', 'Export a VideoBrief before importing a result');
    if (handoff.status === 'ready_for_editorial_review' && handoff.resultManifestSha256 === manifestSha256) {
      return this.application.retrieveWorkspace(actor, input.profileId);
    }
    if (run.status !== 'awaiting_media') throw handoffError('OPENMONTAGE_IMPORT_NOT_READY', 'The production run is not awaiting a media result');
    if (run.pendingReviewTaskId !== input.reviewTaskId) throw handoffError('REVIEW_TASK_RUN_MISMATCH', 'The import does not target the current media ReviewTask');
    const productionPackage = requirePackage(document.packages, run.packageId);
    const script = await this.scripts.requireApprovedScript(actor, input.profileId, run.scriptVersionId);
    assertScriptBinding(run, script);
    assertManifestBinding(manifest, run, productionPackage, script);
    assertApprovalsAndRights(manifest);
    const located = await validateFiles(input.files, manifest, this.ffmpeg, run, this.maxUploadBytes);
    const finalVideo = located.get('final_video');
    if (!finalVideo?.inspection) throw handoffError('OPENMONTAGE_ARTIFACT_MISSING', 'The validated final video is missing');

    let storedArtifacts: OpenMontageStoredArtifact[];
    let resultManifestStorageKey: string;
    if (handoff.resultManifestSha256 === manifestSha256 && handoff.artifacts.length === 5 && handoff.resultManifestStorageKey) {
      storedArtifacts = handoff.artifacts;
      resultManifestStorageKey = handoff.resultManifestStorageKey;
    } else {
      const storedManifest = await this.storage.writeTextArtifact({
        projectId: run.id, manifestVersion: 1, category: 'manifests', text: manifestJson, extension: '.json',
        producingTool: OPENMONTAGE_ADAPTER_ID,
        provenance: { kind: 'uploaded', sourceArtifactIds: [], provider: `openmontage@${OPENMONTAGE_INSPECTED_COMMIT}`, synthetic: manifest.renderedContent.synthetic, license: 'Result metadata; asset licenses recorded in manifest' },
      });
      resultManifestStorageKey = storedManifest.storageKey;
      storedArtifacts = [];
      for (const artifact of manifest.artifacts) {
        const source = located.get(artifact.role);
        if (!source) throw handoffError('OPENMONTAGE_ARTIFACT_MISSING', `Artifact ${artifact.role} is missing`);
        const stored = await this.storage.storeMedia({
          projectId: run.id, manifestVersion: 1, sourcePath: source.file.absolutePath,
          category: storageCategory(artifact.role), kind: storageKind(artifact.role), producingTool: OPENMONTAGE_ADAPTER_ID,
          mediaMetadata: source.inspection?.metadata ?? { mimeType: artifact.mimeType, sizeBytes: artifact.sizeBytes },
          originalFilename: artifact.path,
          provenance: {
            kind: 'uploaded', sourceArtifactIds: [], provider: `openmontage@${OPENMONTAGE_INSPECTED_COMMIT}`,
            synthetic: manifest.renderedContent.synthetic, license: 'See imported asset manifest for per-asset rights',
            notes: `Role ${artifact.role}; manifest ${manifestSha256}`,
          },
        });
        storedArtifacts.push({ id: stored.id, role: artifact.role, fileName: artifact.path, storageKey: stored.storageKey, sha256: stored.checksumSha256, sizeBytes: stored.mediaMetadata.sizeBytes ?? artifact.sizeBytes, mimeType: artifact.mimeType });
      }
      await this.repository.transaction(scope, (working) => {
        const record = requireHandoff(working.handoffs, handoff.id);
        Object.assign(record, resultFields(manifest, manifestSha256, resultManifestStorageKey, storedArtifacts));
      });
    }

    const inspection = finalVideo.inspection;
    const media = {
      fileName: manifest.artifacts.find((artifact) => artifact.role === 'final_video')!.path,
      mimeType: 'video/mp4' as const,
      codec: 'h264' as const,
      width: inspection.metadata.width!, height: inspection.metadata.height!,
      durationMs: Math.round(inspection.metadata.durationSeconds! * 1_000),
      sizeBytes: inspection.metadata.sizeBytes!, sha256: finalVideo.sha256,
      transcript: manifest.renderedContent.transcript,
      renderedCitationIds: manifest.renderedContent.renderedCitationIds,
      assetChecksums: manifest.renderedContent.assetChecksums,
      brandTokens: manifest.renderedContent.brandTokens,
      disclosureText: manifest.renderedContent.disclosureText,
      synthetic: manifest.renderedContent.synthetic,
    };
    const workspace = await this.application.submitMedia(actor, {
      commandId: input.commandId, profileId: input.profileId, graphRunId: input.graphRunId,
      reviewTaskId: input.reviewTaskId, action: 'edit_and_approve', media,
      notes: `OpenMontage file handoff ${manifestSha256}`,
    });
    const nextRun = workspace.runs.find((candidate) => candidate.id === run.id);
    if (nextRun?.status !== 'awaiting_final_review') {
      throw handoffError('OPENMONTAGE_IMPULSO_QA_FAILED', 'The imported result did not pass Impulso deterministic QA', true);
    }
    await this.repository.transaction(scope, (working) => {
      const record = requireHandoff(working.handoffs, handoff.id);
      Object.assign(record, resultFields(manifest, manifestSha256, resultManifestStorageKey, storedArtifacts));
      record.status = 'ready_for_editorial_review';
      record.importedAt = this.now();
    });
    return this.application.retrieveWorkspace(actor, input.profileId);
  }

  async resolveArtifact(actor: ActorScope, profileId: string, graphRunId: string, artifactId: string): Promise<ResolvedOpenMontageArtifact> {
    const document = await this.repository.read(scopeOf(actor, profileId));
    const handoff = document.handoffs.find((record) => record.graphRunId === graphRunId);
    const artifact = handoff?.artifacts.find((candidate) => candidate.id === artifactId);
    if (!artifact) throw handoffError('OPENMONTAGE_ARTIFACT_NOT_FOUND', 'The artifact is not available in actor scope');
    const absolutePath = this.storage.resolveStorageKey(graphRunId, artifact.storageKey);
    const actualSha256 = await checksumFile(absolutePath);
    if (actualSha256 !== artifact.sha256) throw handoffError('OPENMONTAGE_ARTIFACT_INTEGRITY_FAILURE', 'Stored artifact checksum no longer matches its record');
    const stats = fs.statSync(absolutePath);
    if (stats.size !== artifact.sizeBytes) throw handoffError('OPENMONTAGE_ARTIFACT_INTEGRITY_FAILURE', 'Stored artifact size no longer matches its record');
    return { absolutePath, fileName: artifact.fileName, mimeType: artifact.mimeType, sizeBytes: stats.size, sha256: actualSha256 };
  }
}

type LocatedFile = { file: OpenMontageImportFile; artifact: VideoResultArtifact; sha256: string; inspection?: FootageInspection };

async function validateFiles(files: OpenMontageImportFile[], manifest: VideoResultManifestV1, ffmpeg: FFmpegService, run: ProductionRunRecord, maxUploadBytes: number): Promise<Map<OpenMontageArtifactRole, LocatedFile>> {
  if (files.length !== 5 || new Set(files.map((file) => file.role)).size !== 5) throw handoffError('OPENMONTAGE_ARTIFACT_SET_INVALID', 'Exactly one uploaded file is required for every artifact role');
  const located = new Map<OpenMontageArtifactRole, LocatedFile>();
  for (const artifact of manifest.artifacts) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(artifact.path)) throw handoffError('OPENMONTAGE_UNSAFE_ARTIFACT_PATH', 'This handoff accepts portable flat artifact filenames only');
    assertExtension(artifact);
    const file = files.find((candidate) => candidate.role === artifact.role);
    if (!file) throw handoffError('OPENMONTAGE_ARTIFACT_MISSING', `Artifact ${artifact.role} is missing`);
    if (file.fileName !== artifact.path) throw handoffError('OPENMONTAGE_ARTIFACT_NAME_MISMATCH', `Uploaded file for ${artifact.role} must be named ${artifact.path}`);
    if (file.mimeType) assertUploadedMime(file.mimeType, artifact);
    if (!path.isAbsolute(file.absolutePath)) throw handoffError('OPENMONTAGE_ARTIFACT_PATH_INVALID', 'Uploaded artifact paths must be absolute server paths');
    let stats: fs.Stats;
    try { stats = fs.lstatSync(file.absolutePath); } catch { throw handoffError('OPENMONTAGE_ARTIFACT_MISSING', `Artifact ${artifact.role} does not exist`); }
    if (!stats.isFile() || stats.isSymbolicLink() || stats.size === 0 || stats.size > maxUploadBytes) throw handoffError('OPENMONTAGE_ARTIFACT_FILE_INVALID', `Artifact ${artifact.role} must be a bounded non-empty regular file`);
    const actualSha256 = await checksumFile(file.absolutePath);
    if (stats.size !== artifact.sizeBytes || actualSha256 !== artifact.sha256) throw handoffError('OPENMONTAGE_ARTIFACT_INTEGRITY_FAILURE', `Artifact ${artifact.role} size or SHA-256 does not match the manifest`);
    let inspection: FootageInspection | undefined;
    if (artifact.role === 'final_video') {
      try { inspection = await ffmpeg.validateMedia(file.absolutePath, 'video', maxUploadBytes); }
      catch { throw handoffError('OPENMONTAGE_MEDIA_VALIDATION_FAILED', 'final.mp4 failed FFprobe media validation'); }
      assertFinalVideo(inspection, artifact, run, manifest);
    } else if (artifact.role === 'thumbnail') {
      try { inspection = await ffmpeg.validateMedia(file.absolutePath, 'image', Math.min(maxUploadBytes, 20 * 1024 * 1024)); }
      catch { throw handoffError('OPENMONTAGE_THUMBNAIL_VALIDATION_FAILED', 'The thumbnail failed FFprobe image validation'); }
    } else if (artifact.role === 'captions') {
      const captions = fs.readFileSync(file.absolutePath, 'utf8');
      if (captions.includes('\u0000') || !/\d+\s*\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s+-->\s+\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(captions)) throw handoffError('OPENMONTAGE_CAPTIONS_INVALID', 'captions.srt is not a valid non-empty SRT document');
      if (normalizeSrtText(captions) !== normalizeText(manifest.renderedContent.transcript)) throw handoffError('OPENMONTAGE_CAPTIONS_MISMATCH', 'captions.srt text must match the declared approved-script transcript');
    } else {
      try {
        const value = JSON.parse(fs.readFileSync(file.absolutePath, 'utf8')) as unknown;
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not object');
        const record = value as Record<string, unknown>;
        if (artifact.role === 'asset_manifest' && (record.contract !== 'openmontage.asset-manifest/v1' || stableHash(record.assets) !== stableHash(manifest.assetProvenance))) throw new Error('asset manifest mismatch');
        if (artifact.role === 'qa_report' && (record.contract !== 'openmontage.qa-report/v1' || record.passed !== manifest.qa.passed || stableHash(record.checks) !== stableHash(manifest.qa.checks))) throw new Error('QA report mismatch');
      } catch { throw handoffError('OPENMONTAGE_JSON_ARTIFACT_INVALID', `${artifact.role} must contain a JSON object`); }
    }
    located.set(artifact.role, { file, artifact, sha256: actualSha256, inspection });
  }
  return located;
}

function assertFinalVideo(inspection: FootageInspection, artifact: VideoResultArtifact, run: ProductionRunRecord, manifest: VideoResultManifestV1): void {
  const media = inspection.metadata;
  if (!inspection.formatName.split(',').some((container) => container === 'mp4')) throw handoffError('OPENMONTAGE_MEDIA_FORMAT_INVALID', 'final.mp4 must use an MP4 container');
  if (artifact.mimeType !== 'video/mp4' || media.mimeType !== 'video/mp4') throw handoffError('OPENMONTAGE_MEDIA_FORMAT_INVALID', 'final.mp4 MIME must be video/mp4');
  if (media.videoCodec !== 'h264') throw handoffError('OPENMONTAGE_MEDIA_CODEC_INVALID', 'final.mp4 must use H.264 video');
  if (media.width !== run.videoSpec.width || media.height !== run.videoSpec.height) throw handoffError('OPENMONTAGE_MEDIA_RESOLUTION_INVALID', 'final.mp4 must be exactly 1080x1920');
  if (!media.fps || Math.abs(media.fps - run.videoSpec.fps) > 0.01) throw handoffError('OPENMONTAGE_MEDIA_FRAMERATE_INVALID', `final.mp4 must be ${run.videoSpec.fps} fps`);
  if (!media.hasAudio || !media.audioCodec) throw handoffError('OPENMONTAGE_MEDIA_AUDIO_MISSING', 'final.mp4 must contain an audio stream');
  const duration = media.durationSeconds ?? 0;
  if (Math.abs(duration - run.videoSpec.targetDurationSeconds) > run.videoSpec.durationToleranceSeconds) throw handoffError('OPENMONTAGE_MEDIA_DURATION_INVALID', 'final.mp4 duration is outside the approved tolerance');
  if (Math.abs(duration * 1_000 - manifest.media.durationMs) > 100 || manifest.media.codec !== media.videoCodec || manifest.media.fps !== media.fps || manifest.media.audio.codec !== media.audioCodec) throw handoffError('OPENMONTAGE_MEDIA_METADATA_MISMATCH', 'Declared media metadata does not match FFprobe evidence');
}

function normalizeSrtText(value: string): string {
  const cues = value.replace(/^\uFEFF/, '').trim().split(/\r?\n\s*\r?\n/);
  return normalizeText(cues.map((cue) => cue.split(/\r?\n/).slice(2).join(' ')).join(' '));
}

function normalizeText(value: string): string { return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es'); }

function assertManifestBinding(manifest: VideoResultManifestV1, run: ProductionRunRecord, productionPackage: ProductionPackageRecord, script: ScriptVersionRecord): void {
  if (manifest.jobId !== run.id || manifest.profileId !== run.profileId || manifest.contentId !== script.editorialNoteId || manifest.productionPackageId !== productionPackage.id || manifest.scriptVersionId !== script.id) throw handoffError('OPENMONTAGE_MANIFEST_BINDING_FAILURE', 'Result manifest identifiers do not match the exported production job');
  if (manifest.scriptHash !== script.immutableHash || manifest.scriptHash !== run.scriptImmutableHash) throw handoffError('OPENMONTAGE_SCRIPT_HASH_MISMATCH', 'Result manifest does not bind the immutable approved script');
  if (manifest.openMontage.commitSha !== OPENMONTAGE_INSPECTED_COMMIT) throw handoffError('OPENMONTAGE_COMMIT_MISMATCH', 'Result manifest does not use the pinned OpenMontage commit');
  if (manifest.media.width !== run.videoSpec.width || manifest.media.height !== run.videoSpec.height || manifest.media.fps !== run.videoSpec.fps) throw handoffError('OPENMONTAGE_DECLARED_MEDIA_MISMATCH', 'Declared media does not match the approved video specification');
  if (Math.abs(manifest.media.durationMs / 1_000 - run.videoSpec.targetDurationSeconds) > run.videoSpec.durationToleranceSeconds) throw handoffError('OPENMONTAGE_DECLARED_MEDIA_MISMATCH', 'Declared duration is outside the approved tolerance');
  if (!manifest.qa.passed || manifest.failures.length > 0) throw handoffError('OPENMONTAGE_EXTERNAL_QA_FAILED', 'OpenMontage result must pass external QA without unresolved failures', true);
}

function assertApprovalsAndRights(manifest: VideoResultManifestV1): void {
  for (const gate of ['scene_plan', 'asset_selection'] as const) {
    if (!manifest.approvals.some((approval) => approval.gate === gate && approval.decision === 'approved')) throw handoffError('OPENMONTAGE_APPROVAL_MISSING', `External ${gate} approval is required`);
  }
  if (manifest.approvals.some((approval) => approval.decision === 'rejected')) throw handoffError('OPENMONTAGE_APPROVAL_REJECTED', 'A rejected external approval remains unresolved');
  if (manifest.assetProvenance.some((asset) => !asset.commercialUseAllowed)) throw handoffError('OPENMONTAGE_ASSET_RIGHTS_REJECTED', 'Every asset must permit the intended commercial use');
}

function buildVideoBrief(run: ProductionRunRecord, productionPackage: ProductionPackageRecord, script: ScriptVersionRecord): VideoBriefV1 {
  const claimIds = [...new Set(script.segments.flatMap((segment) => segment.claimIds))];
  return {
    contract: VIDEO_BRIEF_V1, jobId: run.id, contentId: script.editorialNoteId, profileId: run.profileId,
    productionPackageId: productionPackage.id, scriptVersionId: script.id, scriptHash: script.immutableHash,
    language: 'es-PE',
    approvedScript: { title: script.title, segments: script.segments.map((segment) => ({ ...segment })), approvedAt: script.approval.approvedAt, approvalReviewTaskId: script.approval.reviewTaskId },
    format: {
      targetDurationSeconds: run.videoSpec.targetDurationSeconds,
      durationToleranceSeconds: run.videoSpec.durationToleranceSeconds,
      platforms: [...run.videoSpec.platforms], width: run.videoSpec.width, height: run.videoSpec.height,
      aspectRatio: run.videoSpec.aspectRatio, fps: run.videoSpec.fps,
    },
    brand: {
      profile: 'impulso', requiredTokens: [...productionPackage.brandTokens],
      subtitleStyle: { placement: 'portrait_safe_area', maxLines: 2, highContrast: true, wordAccurate: true },
      requiredDisclosure: productionPackage.requiredDisclosure,
    },
    voice: { language: 'es-PE', profile: 'neutral_peruvian_editorial', interpretation: 'Clara, sobria y enérgica; no dramatizar datos ni añadir palabras al guion.', pronunciations: [] },
    editorialTone: 'Deporte, mente y rendimiento; factual, pedagógico y directo, sin sensacionalismo.',
    scenes: productionPackage.storyboard.map((scene) => ({
      id: scene.id, order: scene.order, scriptSegmentId: scene.scriptSegmentId, lockedNarration: scene.narration,
      visualDirection: scene.visualDirection, overlayText: scene.overlayText,
      restrictions: ['No modificar la narración aprobada.', 'No introducir nombres, fechas, cifras, citas ni conclusiones nuevas.', 'Mantener las citas dentro del área segura.'],
    })),
    verifiedClaims: claimIds.map((claimId) => ({
      claimId,
      approvedNarrationContexts: script.segments.filter((segment) => segment.claimIds.includes(claimId)).map((segment) => segment.narration),
      citationIds: [...new Set(script.citations.filter((citation) => citation.claimId === claimId).map((citation) => citation.id))],
    })),
    verifiedSources: script.citations.map((citation) => ({ citationId: citation.id, claimId: citation.claimId, sourceItemId: citation.sourceItemId, sourceUrl: citation.sourceUrl, spoken: citation.spoken, onScreen: citation.onScreen })),
    assetPolicy: {
      allowed: ['owned', 'generated', 'authorized_stock', 'compatible_license'],
      prohibited: ['Material deportivo televisivo o protegido sin licencia demostrable.', 'Imágenes, audio o fragmentos de videos de referencia.', 'Activos sin procedencia y licencia registradas.'],
      requireLicenseEvidence: true, referenceVideoUse: 'structure_rhythm_style_only',
    },
    approvalsRequired: ['scene_plan', 'asset_selection', 'impulso_final_review'],
    budget: { currency: 'USD', maximumMicros: 2_000_000, perActionApprovalMicros: 500_000, paidCallsAuthorized: false },
    provenancePolicy: { recordEveryAsset: true, recordProvidersAndModels: true, recordTransforms: true, secretsForbidden: true },
    editorialProhibitions: [
      'No volver a investigar ni reinterpretar hechos.', 'No alterar silenciosamente el guion aprobado.',
      'No copiar credenciales, tokens ni secretos.', 'No publicar automáticamente en ninguna plataforma.',
      'Toda variante de guion debe regresar a Impulso como una nueva ScriptVersion para revisión.',
    ],
    openMontage: { repository: OPENMONTAGE_REPOSITORY, commitSha: OPENMONTAGE_INSPECTED_COMMIT, pipeline: 'hybrid', executionMode: 'external_file_handoff' },
    createdAt: run.createdAt,
  };
}

function resultFields(manifest: VideoResultManifestV1, manifestSha256: string, manifestStorageKey: string, artifacts: OpenMontageStoredArtifact[]): Partial<OpenMontageHandoffRecord> {
  return {
    resultManifestContract: VIDEO_RESULT_MANIFEST_V1, resultManifestSha256: manifestSha256,
    resultManifestStorageKey: manifestStorageKey, renderer: manifest.openMontage.renderer,
    providers: manifest.providers, estimatedCostMicros: manifest.costs.estimatedMicros, actualCostMicros: manifest.costs.actualMicros,
    qaPassed: manifest.qa.passed, qaChecks: manifest.qa.checks, warnings: manifest.warnings,
    degradations: manifest.degradations, artifacts,
  };
}

function storageCategory(role: OpenMontageArtifactRole): 'renders' | 'subtitles' | 'previews' | 'manifests' | 'qa' {
  return ({ final_video: 'renders', captions: 'subtitles', thumbnail: 'previews', asset_manifest: 'manifests', qa_report: 'qa' } as const)[role];
}

function storageKind(role: OpenMontageArtifactRole): 'video' | 'subtitle' | 'image' | 'document' {
  return ({ final_video: 'video', captions: 'subtitle', thumbnail: 'image', asset_manifest: 'document', qa_report: 'document' } as const)[role];
}

function assertExtension(artifact: VideoResultArtifact): void {
  const extension = path.extname(artifact.path).toLowerCase();
  const allowed: Record<OpenMontageArtifactRole, string[]> = { final_video: ['.mp4'], captions: ['.srt'], thumbnail: ['.png', '.jpg', '.jpeg'], asset_manifest: ['.json'], qa_report: ['.json'] };
  if (!allowed[artifact.role].includes(extension)) throw handoffError('OPENMONTAGE_ARTIFACT_EXTENSION_INVALID', `Artifact ${artifact.role} has an incompatible extension`);
}

function assertUploadedMime(uploaded: string, artifact: VideoResultArtifact): void {
  const portableFallbacks = ['application/octet-stream'];
  const allowed: Record<OpenMontageArtifactRole, string[]> = {
    final_video: [artifact.mimeType, ...portableFallbacks],
    captions: [artifact.mimeType, 'text/plain', ...portableFallbacks],
    thumbnail: [artifact.mimeType, ...portableFallbacks],
    asset_manifest: [artifact.mimeType, 'text/json', 'text/plain', ...portableFallbacks],
    qa_report: [artifact.mimeType, 'text/json', 'text/plain', ...portableFallbacks],
  };
  if (!allowed[artifact.role].includes(uploaded.toLowerCase())) throw handoffError('OPENMONTAGE_ARTIFACT_MIME_MISMATCH', `Uploaded MIME for ${artifact.role} is incompatible with the manifest role`);
}

function assertScriptBinding(run: ProductionRunRecord, script: ScriptVersionRecord): void {
  if (run.scriptVersionId !== script.id || run.scriptImmutableHash !== script.immutableHash) throw handoffError('OPENMONTAGE_SCRIPT_HASH_MISMATCH', 'Production run no longer matches the immutable approved script');
}

function scopeOf(actor: ActorScope, profileId: string): ProductionScope {
  if (!actor.tenantId || !actor.userId || !profileId) throw handoffError('AUTHENTICATED_ACTOR_REQUIRED', 'Authenticated actor and profile scope are required');
  return { ...actor, profileId };
}

function requireRole(actor: ActorScope, role: string): void {
  if (!actor.roles.includes(role)) throw handoffError('REVIEW_ROLE_REQUIRED', `${role} role is required`);
}

function requireRun(runs: ProductionRunRecord[], graphRunId: string): ProductionRunRecord {
  const run = runs.find((record) => record.id === graphRunId);
  if (!run) throw handoffError('PRODUCTION_RUN_NOT_FOUND', 'Production run does not exist in actor scope');
  return run;
}

function requirePackage(packages: ProductionPackageRecord[], packageId?: string): ProductionPackageRecord {
  const productionPackage = packages.find((record) => record.id === packageId);
  if (!productionPackage) throw handoffError('PRODUCTION_PACKAGE_NOT_FOUND', 'Production package does not exist in actor scope');
  return productionPackage;
}

function requireHandoff(handoffs: OpenMontageHandoffRecord[], handoffId: string): OpenMontageHandoffRecord {
  const handoff = handoffs.find((record) => record.id === handoffId);
  if (!handoff) throw handoffError('OPENMONTAGE_EXPORT_REQUIRED', 'OpenMontage handoff record is missing');
  return handoff;
}

function sha256Text(value: string): string { return crypto.createHash('sha256').update(value, 'utf8').digest('hex'); }
function exportFileName(graphRunId: string): string { return `impulso-openmontage-${graphRunId}.video-brief.v1.json`; }
function handoffError(code: string, message: string, recoverable = false): GraphKernelError { return new GraphKernelError(code, message, recoverable); }
