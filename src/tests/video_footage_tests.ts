import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FFmpegService } from '../lib/video/ffmpeg';
import {
  FootageProcessingError,
  NativeFootageProcessingAdapter,
} from '../lib/video/footageAdapter';
import { VideoProjectRepository } from '../lib/video/repository';
import { runProcess } from '../lib/video/processRunner';
import { VideoAssetStorage } from '../lib/video/storage';
import { createVideoManifestFixture } from './video/fixtures';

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
  console.log(' RUNNING IMPULSO FOOTAGE ADAPTER TESTS  ');
  console.log('=========================================\n');

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-footage-'));
  const sourcePath = path.join(directory, 'wide-source.mp4');
  const storage = new VideoAssetStorage({
    rootPath: path.join(directory, 'storage'),
    id: (() => {
      let value = 0;
      return () => `artifact-${++value}`;
    })(),
    now: () => '2026-07-22T12:00:00.000Z',
  });
  const ffmpeg = new FFmpegService({ maxUploadBytes: 20 * 1024 * 1024, timeoutMs: 60_000 });
  const adapter = new NativeFootageProcessingAdapter(
    {
      temporaryDirectory: path.join(directory, 'temp'),
      id: (() => {
        let value = 0;
        return () => `footage-record-${++value}`;
      })(),
      now: () => '2026-07-22T12:00:01.000Z',
    },
    ffmpeg,
    storage,
  );

  try {
    await runProcess({
      command: 'ffmpeg',
      args: [
        '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
        'testsrc2=s=640x360:d=2:r=25', '-f', 'lavfi', '-i',
        'sine=frequency=440:duration=2:sample_rate=48000', '-shortest', '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', sourcePath,
      ],
      timeoutMs: 30_000,
    });
    const sourceInspection = await ffmpeg.validateMedia(sourcePath, 'video');
    const sourceArtifact = await storage.storeMedia({
      projectId: 'video-project-1',
      sceneId: 'scene-1',
      manifestVersion: 1,
      sourcePath,
      category: 'source-assets',
      kind: 'video',
      producingTool: 'test-fixture',
      mediaMetadata: sourceInspection.metadata,
      provenance: {
        kind: 'uploaded',
        sourceArtifactIds: [],
        synthetic: false,
        license: 'operator-confirmed-test-rights',
      },
    });
    const storedSourcePath = storage.resolveStorageKey('video-project-1', sourceArtifact.storageKey);
    const baseManifest = createVideoManifestFixture();
    const scene = {
      ...baseManifest.scenes[0],
      durationSeconds: 1,
      visualType: 'real_footage' as const,
    };

    await test('Adapter inspects footage and proposes timing-only candidate segments', async () => {
      const inspection = await adapter.inspect(storedSourcePath);
      assert.equal(inspection.metadata.width, 640);
      const candidates = await adapter.suggestSegments(storedSourcePath, 1);
      assert.equal(candidates.length, 3);
      assert.ok(candidates.every((candidate) => candidate.durationSeconds === 1));
      assert.ok(candidates.every((candidate) => candidate.rationale.includes('editor review')));
    });

    await test('Adapter rejects source footage without recorded rights', async () => {
      await assert.rejects(
        adapter.process({
          projectId: 'video-project-1',
          manifestVersion: 1,
          scene,
          format: { width: 360, height: 640, fps: 30 },
          sourceArtifact: {
            ...sourceArtifact,
            provenance: { ...sourceArtifact.provenance, license: undefined },
          },
          sourcePath: storedSourcePath,
        }),
        (error: unknown) =>
          error instanceof FootageProcessingError && error.code === 'RIGHTS_REQUIRED',
      );
    });

    await test('Adapter prepares footage with reproducible decision and operation records', async () => {
      const result = await adapter.process({
        projectId: 'video-project-1',
        manifestVersion: 1,
        scene,
        format: { width: 360, height: 640, fps: 30 },
        sourceArtifact,
        sourcePath: storedSourcePath,
      });
      assert.equal(result.artifact.mediaMetadata.width, 360);
      assert.equal(result.artifact.mediaMetadata.height, 640);
      assert.equal(result.decision.decisionType, 'automatic');
      assert.equal(result.decision.signals.semanticAnalysisPerformed, false);
      assert.deepEqual(result.operations.map((operation) => operation.operation), ['trim', 'crop']);
      assert.equal(result.operations[1].outputArtifactId, result.artifact.id);
      assert.equal(result.operations[1].outputChecksumSha256, result.artifact.checksumSha256);

      const manifest = createVideoManifestFixture({
        format: { ...baseManifest.format, width: 360, height: 640 },
      });
      const repository = new VideoProjectRepository({
        filePath: path.join(directory, 'projects.json'),
        id: () => 'repository-id',
        now: () => '2026-07-22T12:00:02.000Z',
      });
      const project = repository.create(manifest, {
        type: 'user', id: 'editor-1', role: 'editor',
      });
      const withSource = repository.addArtifact(project.id, sourceArtifact, project.revision);
      const persisted = repository.recordFootageProcessing(
        project.id,
        result,
        withSource.revision,
      );
      assert.equal(persisted.artifacts.length, 2);
      assert.equal(persisted.operations.length, 2);
      assert.equal(persisted.editDecisions.length, 1);
      assert.equal(repository.require(project.id).operations[0].status, 'completed');
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }

  console.log(`\nFootage adapter tests complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
