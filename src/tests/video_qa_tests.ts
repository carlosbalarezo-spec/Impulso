import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FFmpegService } from '../lib/video/ffmpeg';
import { VideoGovernanceError, VideoGovernanceService } from '../lib/video/governance';
import { sha256SceneEditorialPlan, sha256Text } from '../lib/video/integrity';
import { evaluateAutomatedQA, VideoQAService } from '../lib/video/qa';
import { VideoProjectRepository } from '../lib/video/repository';
import { runProcess } from '../lib/video/processRunner';
import { checksumFile, VideoAssetStorage } from '../lib/video/storage';
import type { PipelineState, RenderEvidence, RenderJob } from '../lib/video/types';
import { createVideoManifestFixture } from './video/fixtures';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log(`✓ [PASS] ${name}`);
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`✗ [FAIL] ${name}`);
    console.error(error instanceof Error ? error.stack : error);
  }
}

async function main(): Promise<void> {
  console.log('=========================================');
  console.log('      RUNNING IMPULSO VIDEO QA TESTS    ');
  console.log('=========================================\n');

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-video-qa-'));
  const renderPath = path.join(directory, 'render.mp4');
  let recordId = 0;
  const repository = new VideoProjectRepository({
    filePath: path.join(directory, 'projects.json'),
    id: () => `repository-${++recordId}`,
    now: () => '2026-07-22T12:00:00.000Z',
  });
  const storage = new VideoAssetStorage({
    rootPath: path.join(directory, 'storage'),
    id: () => 'render-artifact-1',
    now: () => '2026-07-22T12:00:00.000Z',
  });
  const ffmpeg = new FFmpegService({ timeoutMs: 60_000 });

  try {
    await runProcess({
      command: 'ffmpeg',
      args: [
        '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', 'testsrc2=s=360x640:d=2:r=30',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2:sample_rate=48000',
        '-shortest', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', renderPath,
      ],
      timeoutMs: 30_000,
    });
    const base = createVideoManifestFixture();
    const scenes = base.scenes.map((scene, index) => ({
      ...scene,
      durationSeconds: 1,
      startTimeSeconds: index,
      assetTasks: [],
      safetyFlags: [],
    }));
    const manifest = createVideoManifestFixture({
      format: {
        ...base.format,
        width: 360,
        height: 640,
        targetDurationSeconds: 2,
        fps: 30,
      },
      scenes,
      narration: { ...base.narration, script: scenes.map((scene) => scene.narrationText).join(' ') },
    });
    let project = repository.create(manifest, {
      type: 'user', id: 'editor-1', role: 'editor',
    });
    const inspection = await ffmpeg.validateMedia(renderPath, 'video');
    const artifact = await storage.storeMedia({
      projectId: project.id,
      manifestVersion: manifest.version,
      sourcePath: renderPath,
      category: 'renders',
      kind: 'video',
      producingTool: 'ffmpeg-e2e-fixture',
      mediaMetadata: inspection.metadata,
      originalFilename: 'render.mp4',
      provenance: {
        kind: 'derived',
        sourceArtifactIds: [],
        provider: 'ffmpeg',
        synthetic: false,
        license: 'IMPULSO-owned test fixture',
      },
    });
    project = repository.addArtifact(project.id, artifact, project.revision);
    const evidence: RenderEvidence = {
      narrationScriptSha256: sha256Text(manifest.narration.script),
      sceneManifestSha256: sha256SceneEditorialPlan(manifest.scenes),
      subtitleCues: manifest.scenes.map((scene, index) => ({
        sceneId: scene.id,
        startSeconds: index,
        endSeconds: index + 1,
        textSha256: sha256Text(scene.narrationText),
      })),
      citationOverlays: manifest.scenes.flatMap((scene, index) =>
        scene.sourceIds.map((sourceId) => ({
          sceneId: scene.id,
          sourceId,
          startSeconds: index,
          endSeconds: index + 1,
          textSha256: sha256Text(
            manifest.sources.find((source) => source.id === sourceId)?.overlayCitation ?? '',
          ),
        })),
      ),
      syntheticDisclosureRendered: false,
    };
    const renderJob: RenderJob = {
      id: 'render-job-1',
      projectId: project.id,
      manifestVersion: manifest.version,
      inputAssetHashes: {},
      renderEngine: 'ffmpeg',
      mode: 'final',
      configuration: {
        width: 360, height: 640, fps: 30, codec: 'h264', crf: 20, audioCodec: 'aac',
      },
      status: 'completed',
      startedAt: '2026-07-22T12:00:00.000Z',
      completedAt: '2026-07-22T12:00:01.000Z',
      logs: ['fixture render complete'],
      outputArtifactId: artifact.id,
      checksumSha256: artifact.checksumSha256,
      retryCount: 0,
      evidence,
      createdAt: '2026-07-22T12:00:00.000Z',
      updatedAt: '2026-07-22T12:00:01.000Z',
    };
    project = repository.addRenderJob(project.id, renderJob, project.revision);
    const pathToQA: PipelineState[] = [
      'manifest_draft', 'manifest_review', 'approved_for_production', 'asset_planning',
      'assets_ready', 'composing', 'rendering', 'automated_qa',
    ];
    for (const state of pathToQA) {
      project = repository.transition(
        project.id,
        state,
        {
          actor: { type: 'process', id: 'test-orchestrator', role: 'orchestrator' },
          reason: `Fixture transition to ${state}`,
        },
        project.revision,
      );
    }

    await test('FFmpeg quality analysis returns audio, black and freeze measurements', async () => {
      const quality = await ffmpeg.analyzeQuality(renderPath);
      assert.ok(quality.integratedLufs !== undefined);
      assert.ok(quality.maximumVolumeDb !== undefined);
      assert.equal(quality.blackDurationSeconds, 0);
      assert.equal(quality.frozenDurationSeconds, 0);
    });

    await test('QA fails independently when visible citation evidence is missing', async () => {
      const quality = await ffmpeg.analyzeQuality(renderPath);
      const report = evaluateAutomatedQA({
        project,
        renderJob: { ...renderJob, evidence: { ...evidence, citationOverlays: [] } },
        artifact,
        actualChecksumSha256: await checksumFile(
          storage.resolveStorageKey(project.id, artifact.storageKey),
        ),
        inspection,
        quality,
        id: 'qa-tampered',
        now: '2026-07-22T12:01:00.000Z',
      });
      assert.equal(
        report.checks.find((check) => check.name === 'citation_visibility')?.status,
        'failed',
      );
      assert.equal(report.status, 'failed');
    });

    await test('Real media passes automated QA into the mandatory human-review gate', async () => {
      const qa = new VideoQAService(repository, storage, ffmpeg, {
        id: () => 'qa-report-1',
        now: () => '2026-07-22T12:02:00.000Z',
      });
      project = await qa.run(project.id, renderJob.id, project.revision);
      assert.equal(project.pipelineState, 'human_review');
      assert.equal(project.qaReports.length, 1);
      assert.equal(project.qaReports[0].status, 'needs_human_review');
      assert.equal(project.qaReports[0].checks.some((check) => check.status === 'failed'), false);
    });

    await test('Human approval is checksum-bound and export is impossible beforehand', () => {
      const governance = new VideoGovernanceService(repository, {
        id: (() => {
          let value = 0;
          return () => `governance-${++value}`;
        })(),
        now: () => '2026-07-22T12:03:00.000Z',
      });
      assert.throws(
        () => governance.approve({
          projectId: project.id,
          renderJobId: renderJob.id,
          qaReportId: project.qaReports[0].id,
          reviewer: 'approver-1',
          reviewerRole: 'approver',
          notes: '',
          expectedRevision: project.revision,
        }),
        (error: unknown) =>
          error instanceof VideoGovernanceError && error.code === 'REVIEW_NOT_ALLOWED',
      );
      project = governance.approve({
        projectId: project.id,
        renderJobId: renderJob.id,
        qaReportId: project.qaReports[0].id,
        reviewer: 'approver-1',
        reviewerRole: 'approver',
        notes: 'Citations, wording, rights and visual integrity reviewed.',
        expectedRevision: project.revision,
      });
      assert.equal(project.pipelineState, 'approved');
      assert.equal(project.humanReviews[0].renderChecksumSha256, artifact.checksumSha256);
      project = governance.exportApproved({
        projectId: project.id,
        exportedBy: 'admin-1',
        expectedRevision: project.revision,
      });
      assert.equal(project.pipelineState, 'exported');
      assert.equal(project.exports[0].renderChecksumSha256, artifact.checksumSha256);
      assert.match(project.exports[0].filename, /^[a-z0-9-]+-v1-[a-f0-9]{12}\.mp4$/);
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }

  console.log(`\nVideo QA tests complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
