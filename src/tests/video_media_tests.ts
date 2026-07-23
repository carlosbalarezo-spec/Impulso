import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSafeConfigurationHealth, loadVideoConfig } from '../lib/video/config';
import { FFmpegService, MediaValidationError } from '../lib/video/ffmpeg';
import { ProcessExecutionError, runProcess } from '../lib/video/processRunner';
import { VideoAssetStorage, VideoStorageError, checksumFile } from '../lib/video/storage';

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
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-video-media-'));
const inputPath = path.join(directory, 'source.mp4');
const disguisedPath = path.join(directory, 'source.txt');
const invalidPath = path.join(directory, 'invalid.mp4');
const normalizedPath = path.join(directory, 'normalized.mp4');
const concatenatedPath = path.join(directory, 'concatenated.mp4');
const subtitledPath = path.join(directory, 'subtitled.mp4');
const subtitlePath = path.join(directory, 'captions.srt');
const thumbnailPath = path.join(directory, 'thumbnail.jpg');
const narrationPath = path.join(directory, 'narration.wav');
const musicPath = path.join(directory, 'music.wav');
const trimmedPath = path.join(directory, 'trimmed.mp4');
const croppedPath = path.join(directory, 'cropped.mp4');
const normalizedAudioPath = path.join(directory, 'audio-normalized.mp4');
const mixedPath = path.join(directory, 'audio-mixed.mp4');
const waveformPath = path.join(directory, 'waveform.png');
const storageRoot = path.join(directory, 'storage');
const ffmpeg = new FFmpegService({ maxUploadBytes: 20 * 1024 * 1024, timeoutMs: 60_000 });

console.log('=========================================');
console.log('    RUNNING IMPULSO VIDEO MEDIA TESTS    ');
console.log('=========================================\n');

try {
  await runProcess({
    command: 'ffmpeg',
    args: [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=#0f172a:s=320x240:d=1:r=25',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=1:sample_rate=48000',
      '-shortest',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      inputPath,
    ],
    timeoutMs: 30_000,
  });
  fs.copyFileSync(inputPath, disguisedPath);
  await Promise.all([
    runProcess({
      command: 'ffmpeg',
      args: [
        '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
        'sine=frequency=550:duration=1:sample_rate=48000', '-c:a', 'pcm_s16le', narrationPath,
      ],
      timeoutMs: 30_000,
    }),
    runProcess({
      command: 'ffmpeg',
      args: [
        '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
        'sine=frequency=220:duration=1:sample_rate=48000', '-c:a', 'pcm_s16le', musicPath,
      ],
      timeoutMs: 30_000,
    }),
  ]);
  fs.writeFileSync(invalidPath, 'not media', 'utf8');
  fs.writeFileSync(
    subtitlePath,
    '1\n00:00:00,000 --> 00:00:00,900\nLa presión también se entrena.\n',
    'utf8',
  );

  await test('Secure process runner executes without a shell and captures output', async () => {
    const result = await runProcess({
      command: process.execPath,
      args: ['-e', 'process.stdout.write(process.argv[1])', 'literal;not-a-command'],
      timeoutMs: 5_000,
    });
    assert.equal(result.stdout, 'literal;not-a-command');
    assert.equal(result.exitCode, 0);
  });

  await test('Secure process runner enforces timeout and null-byte validation', async () => {
    await assert.rejects(
      runProcess({
        command: process.execPath,
        args: ['-e', 'setTimeout(() => undefined, 5000)'],
        timeoutMs: 25,
      }),
      (error: unknown) => error instanceof ProcessExecutionError && error.code === 'TIMED_OUT',
    );
    await assert.rejects(
      runProcess({ command: process.execPath, args: ['bad\0argument'] }),
      (error: unknown) =>
        error instanceof ProcessExecutionError && error.code === 'INVALID_ARGUMENT',
    );
  });

  await test('FFmpeg and FFprobe availability is verified at runtime', async () => {
    const availability = await ffmpeg.checkAvailability();
    assert.equal(availability.ffmpeg.available, true);
    assert.equal(availability.ffprobe.available, true);
    assert.match(availability.ffmpeg.version ?? '', /^ffmpeg version/);
  });

  await test('Media validation trusts inspected content instead of filename extension', async () => {
    const inspection = await ffmpeg.validateMedia(disguisedPath, 'video');
    assert.equal(inspection.metadata.hasVideo, true);
    assert.equal(inspection.metadata.hasAudio, true);
    assert.equal(inspection.metadata.videoCodec, 'h264');

    await assert.rejects(
      ffmpeg.validateMedia(invalidPath, 'video'),
      (error: unknown) => error instanceof MediaValidationError && error.code === 'PROBE_FAILED',
    );
  });

  await test('Media validation enforces configured upload size limits', async () => {
    await assert.rejects(
      ffmpeg.validateMedia(inputPath, 'video', 10),
      (error: unknown) => error instanceof MediaValidationError && error.code === 'FILE_TOO_LARGE',
    );
  });

  await test('FFmpeg normalizes vertical output and creates deterministic metadata', async () => {
    const normalized = await ffmpeg.normalizeVideo(inputPath, normalizedPath, {
      width: 360,
      height: 640,
      fps: 30,
    });
    assert.equal(normalized.metadata.width, 360);
    assert.equal(normalized.metadata.height, 640);
    assert.equal(normalized.metadata.fps, 30);
    assert.equal(normalized.metadata.hasAudio, true);
    assert.equal(normalized.metadata.videoCodec, 'h264');
  });

  await test('FFmpeg concatenates normalized inputs and preserves audio', async () => {
    const concatenated = await ffmpeg.concatenate(
      [normalizedPath, normalizedPath],
      concatenatedPath,
    );
    assert.equal(concatenated.metadata.hasVideo, true);
    assert.equal(concatenated.metadata.hasAudio, true);
    assert.ok((concatenated.metadata.durationSeconds ?? 0) >= 1.8);
  });

  await test('FFmpeg trims and center-crops real footage to a vertical scene', async () => {
    const trimmed = await ffmpeg.trimVideo(inputPath, trimmedPath, 0.1, 0.7);
    assert.ok((trimmed.metadata.durationSeconds ?? 0) >= 0.65);
    const cropped = await ffmpeg.reframeVideo(
      trimmedPath,
      croppedPath,
      { width: 360, height: 640, fps: 30 },
      'crop',
    );
    assert.equal(cropped.metadata.width, 360);
    assert.equal(cropped.metadata.height, 640);
    assert.equal(cropped.metadata.fps, 30);
  });

  await test('Audio normalization, ducked mix and waveform extraction are operational', async () => {
    const normalizedAudio = await ffmpeg.normalizeAudio(inputPath, normalizedAudioPath);
    assert.equal(normalizedAudio.metadata.hasAudio, true);
    const mixed = await ffmpeg.mixAudio(
      normalizedPath,
      narrationPath,
      musicPath,
      mixedPath,
      { fadeInSeconds: 0.1, fadeOutSeconds: 0.1 },
    );
    assert.equal(mixed.metadata.hasVideo, true);
    assert.equal(mixed.metadata.hasAudio, true);
    const waveform = await ffmpeg.extractWaveform(narrationPath, waveformPath, 640, 120);
    assert.equal(waveform.metadata.mimeType, 'image/png');
    assert.equal(waveform.metadata.width, 640);
    assert.equal(waveform.metadata.height, 120);
  });

  await test('FFmpeg burns validated subtitles and extracts a thumbnail', async () => {
    const subtitled = await ffmpeg.burnSubtitles(
      normalizedPath,
      subtitlePath,
      subtitledPath,
    );
    assert.equal(subtitled.metadata.width, 360);
    const thumbnail = await ffmpeg.extractThumbnail(subtitledPath, thumbnailPath, 0.25);
    assert.equal(thumbnail.metadata.mimeType, 'image/jpeg');
    assert.equal(thumbnail.metadata.hasVideo, true);
  });

  await test('Project storage hashes artifacts and blocks traversal and cross-project access', async () => {
    let id = 0;
    const storage = new VideoAssetStorage({
      rootPath: storageRoot,
      id: () => `artifact-${++id}`,
      now: () => '2026-07-22T12:00:00.000Z',
    });
    const inspection = await ffmpeg.validateMedia(normalizedPath, 'video');
    const artifact = await storage.storeMedia({
      projectId: 'project-1',
      sceneId: 'scene-1',
      manifestVersion: 1,
      sourcePath: normalizedPath,
      category: 'source-assets',
      kind: 'video',
      producingTool: 'ffmpeg-6.1.1',
      mediaMetadata: inspection.metadata,
      originalFilename: '../../unsafe name.exe',
      provenance: {
        kind: 'uploaded',
        sourceArtifactIds: [],
        synthetic: false,
        license: 'operator-confirmed',
      },
    });

    const resolved = storage.resolveStorageKey('project-1', artifact.storageKey);
    assert.equal(artifact.checksumSha256, await checksumFile(resolved));
    assert.equal(artifact.checksumSha256.length, 64);
    assert.equal(artifact.originalFilename, 'unsafe-name.exe');
    assert.equal(artifact.mediaMetadata.sizeBytes, fs.statSync(resolved).size);

    assert.throws(
      () => storage.resolveStorageKey('project-2', artifact.storageKey),
      (error: unknown) =>
        error instanceof VideoStorageError && error.code === 'INVALID_STORAGE_KEY',
    );
    assert.throws(
      () => storage.resolveStorageKey('project-1', 'project-1/../project-2/file.mp4'),
      (error: unknown) =>
        error instanceof VideoStorageError && error.code === 'INVALID_STORAGE_KEY',
    );
  });

  await test('Configuration health never exposes provider credentials', async () => {
    const config = loadVideoConfig({
      ENABLE_EXTERNAL_VIDEO_GENERATION: 'true',
      AI_VIDEO_PROVIDER: 'seedance',
      AI_VIDEO_API_BASE_URL: 'https://api.example.test',
      AI_VIDEO_API_KEY: 'super-secret-token',
      IMPULSO_VIDEO_API_TOKEN: 'another-super-secret-token-value-123',
    });
    const serializedHealth = JSON.stringify(getSafeConfigurationHealth(config));
    assert.equal(serializedHealth.includes('super-secret-token'), false);
    assert.equal(serializedHealth.includes('another-super-secret-token-value-123'), false);
    assert.equal(getSafeConfigurationHealth(config).status, 'ready');
  });
} finally {
  fs.rmSync(directory, { recursive: true, force: true });
}

console.log(`\nVideo media tests complete: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
