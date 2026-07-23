import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FFmpegService } from '../lib/video/ffmpeg';
import { VideoGovernanceService } from '../lib/video/governance';
import { VideoOrchestrationService } from '../lib/video/orchestrator';
import { VideoQAService } from '../lib/video/qa';
import { NativeVideoRenderService } from '../lib/video/renderService';
import { VideoProjectRepository } from '../lib/video/repository';
import { runProcess } from '../lib/video/processRunner';
import { VideoAssetStorage } from '../lib/video/storage';
import type { AssetReference, VideoProjectManifest } from '../lib/video/types';
import { createApprovedEditorialFixture } from './video/editorialFixtures';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>): Promise<void> {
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
  console.log('  RUNNING IMPULSO VIDEO END-TO-END TEST ');
  console.log('=========================================\n');

  await test('Approved editorial package produces a governed vertical export', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-video-e2e-'));
    const narrationPath = path.join(directory, 'narration.wav');
    const fixture = createApprovedEditorialFixture();
    let id = 0;
    const repository = new VideoProjectRepository({
      filePath: path.join(directory, 'projects.json'),
      id: () => `repository-${++id}`,
      now: () => '2026-07-22T13:00:00.000Z',
    });
    const storage = new VideoAssetStorage({
      rootPath: path.join(directory, 'storage'),
      id: () => `artifact-${++id}`,
      now: () => '2026-07-22T13:00:00.000Z',
    });
    const ffmpeg = new FFmpegService({ timeoutMs: 120_000 });
    const orchestrator = new VideoOrchestrationService(
      repository,
      (packageId) => packageId === fixture.editorialPackage.id ? fixture.editorialPackage : undefined,
      (candidateId) => candidateId === fixture.candidate.id ? fixture.candidate : undefined,
      [],
      { id: () => `orchestrator-${++id}`, now: () => '2026-07-22T13:00:00.000Z' },
    );
    const renderer = new NativeVideoRenderService(repository, storage, ffmpeg, {
      temporaryDirectory: path.join(directory, 'render-temp'),
      id: () => `render-record-${++id}`,
      now: () => '2026-07-22T13:01:00.000Z',
    });
    const qa = new VideoQAService(repository, storage, ffmpeg, {
      id: () => `qa-${++id}`,
      now: () => '2026-07-22T13:02:00.000Z',
    });
    const governance = new VideoGovernanceService(repository, {
      id: () => `governance-${++id}`,
      now: () => '2026-07-22T13:03:00.000Z',
    });

    try {
      await runProcess({
        command: 'ffmpeg',
        args: [
          '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
          '-f', 'lavfi', '-i', 'sine=frequency=520:duration=3:sample_rate=48000',
          '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'pcm_s16le', narrationPath,
        ],
        timeoutMs: 30_000,
      });
      let project = orchestrator.createProject({
        projectId: 'impulso-e2e-project',
        editorialPackageId: fixture.editorialPackage.id,
        duration: 30,
        actor: { type: 'user', id: 'editor-e2e', role: 'editor' },
        budget: { currency: 'USD', maximumAmount: 5 },
      });
      assert.equal(project.pipelineState, 'manifest_review');
      assert.equal(project.manifest.editorialPackageId, fixture.editorialPackage.id);

      const narrationInspection = await ffmpeg.validateMedia(narrationPath, 'audio');
      const narrationArtifact = await storage.storeMedia({
        projectId: project.id,
        manifestVersion: 2,
        sourcePath: narrationPath,
        category: 'audio',
        kind: 'audio',
        producingTool: 'e2e-fixture-narration',
        mediaMetadata: narrationInspection.metadata,
        originalFilename: 'narration.wav',
        provenance: {
          kind: 'uploaded',
          sourceArtifactIds: [],
          provider: 'local_fixture',
          synthetic: false,
          license: 'IMPULSO-owned test narration',
        },
      });
      project = repository.addArtifact(project.id, narrationArtifact, project.revision);
      const narrationReference: AssetReference = {
        artifactId: narrationArtifact.id,
        kind: 'audio',
        checksumSha256: narrationArtifact.checksumSha256,
        metadata: structuredClone(narrationArtifact.mediaMetadata),
      };
      const sceneDuration = 3 / project.manifest.scenes.length;
      let cursor = 0;
      const revisedManifest: VideoProjectManifest = {
        ...structuredClone(project.manifest),
        version: 2,
        format: {
          ...project.manifest.format,
          width: 360,
          height: 640,
          fps: 30,
          targetDurationSeconds: 3,
        },
        scenes: project.manifest.scenes.map((scene) => {
          const revised = {
            ...scene,
            startTimeSeconds: cursor,
            durationSeconds: sceneDuration,
          };
          cursor += sceneDuration;
          return revised;
        }),
        narration: { ...project.manifest.narration, asset: narrationReference },
        updatedAt: '2026-07-22T13:00:00.000Z',
      };
      project = orchestrator.reviseManifest(
        project.id,
        revisedManifest,
        { type: 'user', id: 'editor-e2e', role: 'editor' },
        project.revision,
      );
      project = orchestrator.approveProduction(
        project.id,
        { type: 'user', id: 'approver-e2e', role: 'approver' },
        project.revision,
      );
      project = orchestrator.planAssets(
        project.id,
        { type: 'process', id: 'orchestrator-e2e', role: 'orchestrator' },
        project.revision,
      );

      project = await renderer.render({
        projectId: project.id,
        mode: 'final',
        actor: { type: 'user', id: 'editor-e2e', role: 'editor' },
        expectedRevision: project.revision,
      });
      assert.equal(project.pipelineState, 'automated_qa');
      assert.equal(project.renderJobs.length, 1);
      assert.equal(project.renderJobs[0].status, 'completed');
      assert.equal(project.renderJobs[0].mode, 'final');
      assert.ok(project.renderJobs[0].evidence?.citationOverlays.length);
      assert.ok(project.renderJobs[0].evidence?.subtitleCues.length);
      assert.equal(project.operations.at(-1)?.operation, 'render');
      assert.equal(project.costs.at(-1)?.amountStatus, 'unknown');

      const renderArtifact = project.artifacts.find(
        (artifact) => artifact.id === project.renderJobs[0].outputArtifactId,
      );
      assert.ok(renderArtifact);
      const storedRenderPath = storage.resolveStorageKey(project.id, renderArtifact.storageKey);
      const finalInspection = await ffmpeg.validateMedia(storedRenderPath, 'video');
      assert.equal(finalInspection.metadata.width, 360);
      assert.equal(finalInspection.metadata.height, 640);
      assert.equal(finalInspection.metadata.hasAudio, true);

      const subtitleArtifact = project.artifacts.find((artifact) =>
        artifact.storageKey.includes('/subtitles/'),
      );
      assert.ok(subtitleArtifact);
      const subtitleText = fs.readFileSync(
        storage.resolveStorageKey(project.id, subtitleArtifact.storageKey),
        'utf8',
      );
      assert.ok(subtitleText.includes(fixture.editorialPackage.sourceCitation.overlayCitation));
      assert.ok(subtitleText.includes('[Events]'));

      project = await qa.run(project.id, project.renderJobs[0].id, project.revision);
      const failedChecks = project.qaReports[0].checks.filter((check) => check.status === 'failed');
      assert.equal(
        project.pipelineState,
        'human_review',
        JSON.stringify(failedChecks, null, 2),
      );
      assert.equal(project.qaReports[0].checks.some((check) => check.status === 'failed'), false);
      project = governance.approve({
        projectId: project.id,
        renderJobId: project.renderJobs[0].id,
        qaReportId: project.qaReports[0].id,
        reviewer: 'approver-e2e',
        reviewerRole: 'approver',
        notes: 'E2E editorial, citation, rights and media review complete.',
        expectedRevision: project.revision,
      });
      project = governance.exportApproved({
        projectId: project.id,
        exportedBy: 'admin-e2e',
        expectedRevision: project.revision,
      });
      assert.equal(project.pipelineState, 'exported');
      assert.equal(project.exports.length, 1);
      assert.equal(project.exports[0].renderChecksumSha256, renderArtifact.checksumSha256);
      assert.equal(project.humanReviews[0].manifestVersion, 2);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  console.log(`\nVideo end-to-end tests complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
