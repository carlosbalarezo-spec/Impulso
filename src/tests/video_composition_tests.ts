import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { FFmpegService } from '../lib/video/ffmpeg';
import {
  HyperFramesCompositionAdapter,
  HyperFramesAdapterError,
} from '../lib/video/composition/hyperframesAdapter';
import {
  RemotionAdapterError,
  RemotionCompositionAdapter,
} from '../lib/video/composition/remotionAdapter';
import { selectCompositionEngine } from '../lib/video/composition/types';
import { VideoAssetStorage } from '../lib/video/storage';
import type { VideoProjectRecord } from '../lib/video/types';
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

function createProject(): VideoProjectRecord {
  const manifest = createVideoManifestFixture();
  return {
    id: manifest.id,
    revision: 1,
    manifest,
    pipelineState: 'assets_ready',
    artifacts: [],
    renderJobs: [],
    qaReports: [],
    costs: [],
    operations: [],
    editDecisions: [],
    humanReviews: [],
    exports: [],
    transitions: [],
    createdAt: manifest.createdAt,
    updatedAt: manifest.updatedAt,
  };
}

function createShortProject(): VideoProjectRecord {
  const project = createProject();
  const scene = { ...project.manifest.scenes[0], durationSeconds: 1 };
  return {
    ...project,
    manifest: {
      ...project.manifest,
      format: {
        ...project.manifest.format,
        width: 360,
        height: 640,
        fps: 30,
        targetDurationSeconds: 1,
      },
      scenes: [scene],
      narration: { ...project.manifest.narration, script: scene.narrationText },
    },
  };
}

function hostSupportsRemotionLoopbackServer(): boolean {
  try {
    os.networkInterfaces();
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  console.log('=========================================');
  console.log(' RUNNING IMPULSO VIDEO COMPOSITION TESTS ');
  console.log('=========================================\n');

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-video-composition-'));
  const storage = new VideoAssetStorage({ rootPath: path.join(directory, 'storage') });
  const ffmpeg = new FFmpegService({ timeoutMs: 60_000 });
  const validAdapter = new RemotionCompositionAdapter(
    {
      enabled: true,
      licenseAcknowledged: true,
      temporaryDirectory: path.join(directory, 'render-temp'),
      rootDirectory: process.cwd(),
    },
    storage,
    ffmpeg,
  );

  try {
    await test('Engine selection follows declared scene capabilities', async () => {
      const manifest = createVideoManifestFixture();
      assert.equal(selectCompositionEngine(manifest.scenes[0]), 'remotion');
      assert.equal(
        selectCompositionEngine({ ...manifest.scenes[0], visualType: 'real_footage' }),
        'ffmpeg',
      );
      assert.equal(
        selectCompositionEngine({
          ...manifest.scenes[0],
          assetTasks: [
            {
              id: 'hyper-task',
              sceneId: manifest.scenes[0].id,
              type: 'hyperframes_composition',
              status: 'ready',
              input: {},
              dependencyTaskIds: [],
              retryCount: 0,
              createdAt: manifest.createdAt,
              updatedAt: manifest.updatedAt,
            },
          ],
        }),
        'hyperframes',
      );
    });

    await test('Remotion configuration requires enablement and license acknowledgement', async () => {
      const disabled = new RemotionCompositionAdapter(
        {
          enabled: false,
          licenseAcknowledged: false,
          temporaryDirectory: path.join(directory, 'disabled-temp'),
        },
        storage,
        ffmpeg,
      );
      const validation = await disabled.validateConfiguration();
      assert.equal(validation.valid, false);
      assert.ok(validation.errors.some((error) => error.includes('disabled')));
      assert.ok(validation.errors.some((error) => error.includes('license')));
    });

    await test('Remotion reports package and host capability validation explicitly', async () => {
      const configuration = await validAdapter.validateConfiguration();
      assert.equal(configuration.valid, hostSupportsRemotionLoopbackServer());
      assert.ok(configuration.warnings.some((warning) => warning.includes('browser')));
      if (!hostSupportsRemotionLoopbackServer()) {
        assert.ok(
          configuration.errors.some((error) => error.includes('network interfaces')),
        );
      }
      const project = await validAdapter.validateProject(createVideoManifestFixture());
      assert.equal(project.valid, true);
    });

    await test('Remotion rejects non-local media URLs before opening a browser', async () => {
      await assert.rejects(
        validAdapter.render({
          project: createProject(),
          renderJobId: 'render-job-1',
          outputCategory: 'previews',
          mode: 'preview',
          sceneAssetUrls: { 'scene-1': 'https://untrusted.example/video.mp4' },
        }),
        (error: unknown) =>
          error instanceof RemotionAdapterError && error.code === 'UNSAFE_ASSET_URL',
      );
    });

    await test('Remotion composition bundles from the pinned entry point', async () => {
      const outputDirectory = path.join(directory, 'bundle');
      const serveUrl = await bundle({
        entryPoint: path.join(process.cwd(), 'remotion/index.ts'),
        outDir: outputDirectory,
        rootDir: process.cwd(),
        publicDir: null,
        enableCaching: false,
        onSymlinkDetected: (symlinkPath) => {
          throw new Error(`Unexpected symlink: ${symlinkPath}`);
        },
      });
      assert.equal(path.resolve(serveUrl), path.resolve(outputDirectory));
      assert.equal(fs.existsSync(path.join(outputDirectory, 'index.html')), true);
      assert.ok(fs.readdirSync(outputDirectory).some((name) => name.endsWith('.js')));
    });

    await test('Remotion renders a real preview or reports the exact host requirement', async () => {
      if (!hostSupportsRemotionLoopbackServer()) {
        await assert.rejects(
          validAdapter.render({
            project: createShortProject(),
            renderJobId: 'render-job-real',
            outputCategory: 'previews',
            mode: 'preview',
          }),
          (error: unknown) =>
            error instanceof RemotionAdapterError && error.code === 'CONFIGURATION_REQUIRED',
        );
        return;
      }
      const result = await validAdapter.render({
        project: createShortProject(),
        renderJobId: 'render-job-real',
        outputCategory: 'previews',
        mode: 'preview',
      });
      assert.equal(result.engine, 'remotion');
      assert.equal(result.artifact.mediaMetadata.width, 360);
      assert.equal(result.artifact.mediaMetadata.height, 640);
      assert.ok((result.artifact.mediaMetadata.durationSeconds ?? 0) >= 0.9);
      assert.equal(result.artifact.checksumSha256.length, 64);
      const artifactPath = storage.resolveStorageKey(
        result.artifact.projectId,
        result.artifact.storageKey,
      );
      assert.equal(fs.existsSync(artifactPath), true);
    });

    await test('HyperFrames remains a formal, non-executing adapter', async () => {
      const adapter = new HyperFramesCompositionAdapter(true);
      const validation = await adapter.validateConfiguration();
      assert.equal(validation.valid, false);
      assert.ok(validation.errors.some((error) => error.includes('no versioned')));
      await assert.rejects(
        adapter.render({
          project: createProject(),
          renderJobId: 'render-job-2',
          outputCategory: 'previews',
          mode: 'preview',
        }),
        HyperFramesAdapterError,
      );
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }

  console.log(`\nVideo composition tests complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
