import fs from 'node:fs';
import path from 'node:path';
import { runProcess, type ProcessResult } from './processRunner';
import type { MediaMetadata, VideoFormat } from './types';

type ExpectedMediaKind = 'video' | 'audio' | 'image';

export type MediaValidationErrorCode =
  | 'FILE_NOT_FOUND'
  | 'INVALID_FILE'
  | 'FILE_TOO_LARGE'
  | 'PROBE_FAILED'
  | 'UNSUPPORTED_CONTAINER'
  | 'UNSUPPORTED_CODEC'
  | 'EXPECTED_STREAM_MISSING'
  | 'INVALID_OUTPUT_PATH';

export class MediaValidationError extends Error {
  constructor(
    public readonly code: MediaValidationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'MediaValidationError';
  }
}

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  channels?: number;
}

interface ProbeDocument {
  streams?: ProbeStream[];
  format?: {
    format_name?: string;
    duration?: string;
    size?: string;
  };
}

export interface FootageInspection {
  metadata: MediaMetadata;
  formatName: string;
  videoStreamCount: number;
  audioStreamCount: number;
  warnings: string[];
}

export interface MediaQualityAnalysis {
  integratedLufs?: number;
  truePeakDb?: number;
  maximumVolumeDb?: number;
  silenceDurationSeconds: number;
  blackDurationSeconds: number;
  frozenDurationSeconds: number;
}

export interface FFmpegServiceOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  maxUploadBytes?: number;
  timeoutMs?: number;
}

const ALLOWED_VIDEO_CODECS = new Set(['h264', 'hevc', 'vp8', 'vp9', 'av1', 'prores', 'mjpeg']);
const ALLOWED_AUDIO_CODECS = new Set([
  'aac',
  'mp3',
  'opus',
  'vorbis',
  'flac',
  'pcm_s16le',
  'pcm_s24le',
  'pcm_f32le',
]);
const ALLOWED_IMAGE_CODECS = new Set(['png', 'mjpeg', 'jpeg2000', 'webp']);
const ALLOWED_CONTAINERS = new Set([
  'mov',
  'mp4',
  'm4a',
  '3gp',
  '3g2',
  'mj2',
  'matroska',
  'webm',
  'avi',
  'mpegts',
  'wav',
  'mp3',
  'flac',
  'ogg',
  'image2',
  'png_pipe',
  'jpeg_pipe',
  'webp_pipe',
]);

function parseNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseFrameRate(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const [numeratorText, denominatorText] = value.split('/');
  const numerator = Number(numeratorText);
  const denominator = Number(denominatorText ?? '1');
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return undefined;
  }
  const fps = numerator / denominator;
  return fps > 0 ? Math.round(fps * 1000) / 1000 : undefined;
}

function lastRegexNumber(text: string, expression: RegExp): number | undefined {
  let result: number | undefined;
  for (const match of text.matchAll(expression)) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed)) result = parsed;
  }
  return result;
}

function sumRegexNumbers(text: string, expression: RegExp): number {
  let result = 0;
  for (const match of text.matchAll(expression)) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed)) result += parsed;
  }
  return Math.round(result * 1000) / 1000;
}

function inferMimeType(formatName: string, stream: ProbeStream | undefined): string | undefined {
  if (stream?.codec_type === 'video' && stream.width && stream.height) {
    if (stream.codec_name === 'png') return 'image/png';
    if (stream.codec_name === 'mjpeg' || stream.codec_name === 'jpeg2000') return 'image/jpeg';
    if (stream.codec_name === 'webp') return 'image/webp';
  }
  if (formatName.includes('webm')) return 'video/webm';
  if (formatName.includes('mp4') || formatName.includes('mov')) return 'video/mp4';
  if (formatName.includes('wav')) return 'audio/wav';
  if (formatName.includes('mp3')) return 'audio/mpeg';
  if (formatName.includes('ogg')) return 'audio/ogg';
  return undefined;
}

function assertAbsoluteRegularFile(filePath: string): fs.Stats {
  if (!path.isAbsolute(filePath)) {
    throw new MediaValidationError('INVALID_FILE', 'Media path must be absolute');
  }
  let stats: fs.Stats;
  try {
    stats = fs.lstatSync(filePath);
  } catch {
    throw new MediaValidationError('FILE_NOT_FOUND', 'Media file does not exist');
  }
  if (!stats.isFile() || stats.isSymbolicLink() || stats.size === 0) {
    throw new MediaValidationError('INVALID_FILE', 'Media must be a non-empty regular file');
  }
  return stats;
}

function prepareOutputPath(outputPath: string): void {
  if (!path.isAbsolute(outputPath)) {
    throw new MediaValidationError('INVALID_OUTPUT_PATH', 'Media output path must be absolute');
  }
  if (fs.existsSync(outputPath)) {
    const outputStats = fs.lstatSync(outputPath);
    if (outputStats.isSymbolicLink() || !outputStats.isFile()) {
      throw new MediaValidationError(
        'INVALID_OUTPUT_PATH',
        'Existing media output must be a regular file',
      );
    }
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true, mode: 0o700 });
}

function assertFiniteRange(
  value: number,
  minimum: number,
  maximum: number,
  label: string,
): void {
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    throw new MediaValidationError(
      'INVALID_FILE',
      `${label} must be between ${minimum} and ${maximum}`,
    );
  }
}

function escapeSubtitleFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/,/g, '\\,')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

export class FFmpegService {
  private readonly ffmpegPath: string;
  private readonly ffprobePath: string;
  private readonly maxUploadBytes: number;
  private readonly timeoutMs: number;

  constructor(options: FFmpegServiceOptions = {}) {
    this.ffmpegPath = options.ffmpegPath ?? 'ffmpeg';
    this.ffprobePath = options.ffprobePath ?? 'ffprobe';
    this.maxUploadBytes = options.maxUploadBytes ?? 200 * 1024 * 1024;
    this.timeoutMs = options.timeoutMs ?? 180_000;
  }

  async checkAvailability(): Promise<{
    ffmpeg: { available: boolean; version?: string };
    ffprobe: { available: boolean; version?: string };
  }> {
    const check = async (command: string): Promise<{ available: boolean; version?: string }> => {
      try {
        const result = await runProcess({ command, args: ['-version'], timeoutMs: 10_000 });
        return { available: true, version: result.stdout.split('\n')[0]?.trim() };
      } catch {
        return { available: false };
      }
    };
    const [ffmpeg, ffprobe] = await Promise.all([
      check(this.ffmpegPath),
      check(this.ffprobePath),
    ]);
    return { ffmpeg, ffprobe };
  }

  async inspect(filePath: string): Promise<FootageInspection> {
    const stats = assertAbsoluteRegularFile(filePath);
    let result: ProcessResult;
    try {
      result = await runProcess({
        command: this.ffprobePath,
        args: [
          '-v',
          'error',
          '-show_format',
          '-show_streams',
          '-of',
          'json',
          filePath,
        ],
        timeoutMs: Math.min(this.timeoutMs, 30_000),
        maxOutputBytes: 2 * 1024 * 1024,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown FFprobe failure';
      throw new MediaValidationError('PROBE_FAILED', `FFprobe could not inspect media: ${message}`);
    }

    let document: ProbeDocument;
    try {
      document = JSON.parse(result.stdout) as ProbeDocument;
    } catch {
      throw new MediaValidationError('PROBE_FAILED', 'FFprobe returned invalid JSON');
    }
    const streams = Array.isArray(document.streams) ? document.streams : [];
    const videoStreams = streams.filter((stream) => stream.codec_type === 'video');
    const audioStreams = streams.filter((stream) => stream.codec_type === 'audio');
    const primaryVideo = videoStreams[0];
    const primaryAudio = audioStreams[0];
    const formatName = document.format?.format_name ?? '';
    const warnings: string[] = [];
    if (videoStreams.length > 1) warnings.push('Multiple video streams detected; only the first is used');
    if (audioStreams.length > 1) warnings.push('Multiple audio streams detected; only the first is used');

    return {
      metadata: {
        container: formatName,
        mimeType: inferMimeType(formatName, primaryVideo ?? primaryAudio),
        sizeBytes: stats.size,
        durationSeconds: parseNumber(document.format?.duration) ?? parseNumber(primaryVideo?.duration),
        width: primaryVideo?.width,
        height: primaryVideo?.height,
        fps: parseFrameRate(primaryVideo?.avg_frame_rate ?? primaryVideo?.r_frame_rate),
        videoCodec: primaryVideo?.codec_name,
        audioCodec: primaryAudio?.codec_name,
        hasVideo: videoStreams.length > 0,
        hasAudio: audioStreams.length > 0,
      },
      formatName,
      videoStreamCount: videoStreams.length,
      audioStreamCount: audioStreams.length,
      warnings,
    };
  }

  async validateMedia(
    filePath: string,
    expectedKind: ExpectedMediaKind,
    maxBytes = this.maxUploadBytes,
  ): Promise<FootageInspection> {
    const stats = assertAbsoluteRegularFile(filePath);
    if (stats.size > maxBytes) {
      throw new MediaValidationError(
        'FILE_TOO_LARGE',
        `Media exceeds the configured ${maxBytes}-byte upload limit`,
      );
    }
    const inspection = await this.inspect(filePath);
    const containerParts = inspection.formatName.split(',');
    if (!containerParts.some((container) => ALLOWED_CONTAINERS.has(container))) {
      throw new MediaValidationError(
        'UNSUPPORTED_CONTAINER',
        `Unsupported media container: ${inspection.formatName || 'unknown'}`,
      );
    }

    const { metadata } = inspection;
    if (expectedKind === 'video') {
      if (!metadata.hasVideo || !metadata.width || !metadata.height || !metadata.durationSeconds) {
        throw new MediaValidationError('EXPECTED_STREAM_MISSING', 'A timed video stream is required');
      }
      if (!metadata.videoCodec || !ALLOWED_VIDEO_CODECS.has(metadata.videoCodec)) {
        throw new MediaValidationError(
          'UNSUPPORTED_CODEC',
          `Unsupported video codec: ${metadata.videoCodec ?? 'unknown'}`,
        );
      }
    } else if (expectedKind === 'audio') {
      if (!metadata.hasAudio) {
        throw new MediaValidationError('EXPECTED_STREAM_MISSING', 'An audio stream is required');
      }
      if (!metadata.audioCodec || !ALLOWED_AUDIO_CODECS.has(metadata.audioCodec)) {
        throw new MediaValidationError(
          'UNSUPPORTED_CODEC',
          `Unsupported audio codec: ${metadata.audioCodec ?? 'unknown'}`,
        );
      }
    } else {
      if (!metadata.hasVideo || metadata.hasAudio) {
        throw new MediaValidationError('EXPECTED_STREAM_MISSING', 'A still image stream is required');
      }
      if (!metadata.videoCodec || !ALLOWED_IMAGE_CODECS.has(metadata.videoCodec)) {
        throw new MediaValidationError(
          'UNSUPPORTED_CODEC',
          `Unsupported image codec: ${metadata.videoCodec ?? 'unknown'}`,
        );
      }
    }
    return inspection;
  }

  async normalizeVideo(
    inputPath: string,
    outputPath: string,
    format: Pick<VideoFormat, 'width' | 'height' | 'fps'>,
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    const input = await this.validateMedia(inputPath, 'video');
    prepareOutputPath(outputPath);
    const videoFilter = [
      `scale=${format.width}:${format.height}:force_original_aspect_ratio=decrease`,
      `pad=${format.width}:${format.height}:(ow-iw)/2:(oh-ih)/2:color=black`,
      'setsar=1',
      `fps=${format.fps}`,
    ].join(',');
    const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath];

    if (input.metadata.hasAudio) {
      args.push(
        '-map',
        '0:v:0',
        '-map',
        '0:a:0',
        '-vf',
        videoFilter,
        '-af',
        'aresample=48000',
      );
    } else {
      args.push(
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=48000',
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-vf',
        videoFilter,
        '-t',
        String(input.metadata.durationSeconds),
        '-shortest',
      );
    }
    args.push(
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      outputPath,
    );
    await runProcess({
      command: this.ffmpegPath,
      args,
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, 'video');
  }

  async createProxy(
    inputPath: string,
    outputPath: string,
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    return await this.normalizeVideo(
      inputPath,
      outputPath,
      { width: 540, height: 960, fps: 24 },
      signal,
    );
  }

  async renderBrandedCanvas(
    outputPath: string,
    format: Pick<VideoFormat, 'width' | 'height' | 'fps'>,
    durationSeconds: number,
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    for (const [label, value] of Object.entries({
      width: format.width,
      height: format.height,
      fps: format.fps,
    })) {
      assertFiniteRange(value, 1, label === 'fps' ? 120 : 8192, `Canvas ${label}`);
    }
    assertFiniteRange(durationSeconds, 0.5, 6 * 60 * 60, 'Canvas duration');
    prepareOutputPath(outputPath);
    const gradient = [
      `s=${Math.round(format.width)}x${Math.round(format.height)}`,
      `r=${format.fps}`,
      `d=${durationSeconds}`,
      'c0=0x050816',
      'c1=0x312e81',
      'c2=0x065f46',
      'n=3',
      'speed=1',
      'type=spiral',
    ].join(':');
    await runProcess({
      command: this.ffmpegPath,
      args: [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        `gradients=${gradient}`,
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=48000',
        '-t',
        String(durationSeconds),
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-movflags',
        '+faststart',
        '-shortest',
        outputPath,
      ],
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, 'video');
  }

  async trimVideo(
    inputPath: string,
    outputPath: string,
    inPointSeconds: number,
    durationSeconds: number,
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    const input = await this.validateMedia(inputPath, 'video');
    assertFiniteRange(inPointSeconds, 0, 24 * 60 * 60, 'Trim in-point');
    assertFiniteRange(durationSeconds, 0.04, 6 * 60 * 60, 'Trim duration');
    const sourceDuration = input.metadata.durationSeconds ?? 0;
    if (inPointSeconds + durationSeconds > sourceDuration + 0.05) {
      throw new MediaValidationError('INVALID_FILE', 'Trim range exceeds source duration');
    }
    prepareOutputPath(outputPath);
    const args = [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-ss',
      String(inPointSeconds),
      '-i',
      inputPath,
    ];
    if (!input.metadata.hasAudio) {
      args.push(
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=48000',
      );
    }
    args.push(
      '-t',
      String(durationSeconds),
      '-map',
      '0:v:0',
      '-map',
      input.metadata.hasAudio ? '0:a:0' : '1:a:0',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-ar',
      '48000',
      '-movflags',
      '+faststart',
      '-shortest',
      outputPath,
    );
    await runProcess({
      command: this.ffmpegPath,
      args,
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, 'video');
  }

  async reframeVideo(
    inputPath: string,
    outputPath: string,
    format: Pick<VideoFormat, 'width' | 'height' | 'fps'>,
    mode: 'crop' | 'fit' = 'crop',
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    await this.validateMedia(inputPath, 'video');
    for (const [label, value] of Object.entries(format)) {
      assertFiniteRange(value, 1, label === 'fps' ? 120 : 8192, `Output ${label}`);
    }
    prepareOutputPath(outputPath);
    const framingFilter = mode === 'crop'
      ? [
          `scale=${format.width}:${format.height}:force_original_aspect_ratio=increase`,
          `crop=${format.width}:${format.height}`,
        ]
      : [
          `scale=${format.width}:${format.height}:force_original_aspect_ratio=decrease`,
          `pad=${format.width}:${format.height}:(ow-iw)/2:(oh-ih)/2:color=black`,
        ];
    const videoFilter = [...framingFilter, 'setsar=1', `fps=${format.fps}`].join(',');
    await runProcess({
      command: this.ffmpegPath,
      args: [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        inputPath,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        videoFilter,
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-ar',
        '48000',
        '-movflags',
        '+faststart',
        outputPath,
      ],
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, 'video');
  }

  async normalizeAudio(
    inputPath: string,
    outputPath: string,
    targetLufs = -16,
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    assertFiniteRange(targetLufs, -30, -5, 'Target loudness');
    const inspected = await this.inspect(inputPath);
    if (!inspected.metadata.hasAudio) {
      throw new MediaValidationError('EXPECTED_STREAM_MISSING', 'Audio normalization requires audio');
    }
    await this.validateMedia(inputPath, inspected.metadata.hasVideo ? 'video' : 'audio');
    prepareOutputPath(outputPath);
    const args = [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      inputPath,
    ];
    if (inspected.metadata.hasVideo) args.push('-map', '0:v:0', '-c:v', 'copy');
    args.push(
      '-map',
      '0:a:0',
      '-af',
      `loudnorm=I=${targetLufs}:TP=-1.5:LRA=11`,
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      outputPath,
    );
    await runProcess({
      command: this.ffmpegPath,
      args,
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, inspected.metadata.hasVideo ? 'video' : 'audio');
  }

  async mixAudio(
    videoPath: string,
    narrationPath: string,
    musicPath: string | undefined,
    outputPath: string,
    options: {
      targetLufs?: number;
      narrationGain?: number;
      musicGain?: number;
      fadeInSeconds?: number;
      fadeOutSeconds?: number;
    } = {},
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    const video = await this.validateMedia(videoPath, 'video');
    const narration = await this.validateMedia(narrationPath, 'audio');
    if (musicPath) await this.validateMedia(musicPath, 'audio');
    const targetLufs = options.targetLufs ?? -16;
    const narrationGain = options.narrationGain ?? 1;
    const musicGain = options.musicGain ?? 0.2;
    const fadeIn = options.fadeInSeconds ?? 0;
    const fadeOut = options.fadeOutSeconds ?? 0;
    assertFiniteRange(targetLufs, -30, -5, 'Target loudness');
    assertFiniteRange(narrationGain, 0, 4, 'Narration gain');
    assertFiniteRange(musicGain, 0, 2, 'Music gain');
    assertFiniteRange(fadeIn, 0, 30, 'Fade-in duration');
    assertFiniteRange(fadeOut, 0, 30, 'Fade-out duration');
    const duration = Math.min(
      video.metadata.durationSeconds ?? 0,
      narration.metadata.durationSeconds ?? Number.POSITIVE_INFINITY,
    );
    if (duration <= 0) {
      throw new MediaValidationError('INVALID_FILE', 'Audio mix has no usable duration');
    }
    if (fadeIn + fadeOut > duration) {
      throw new MediaValidationError('INVALID_FILE', 'Audio fades exceed the mix duration');
    }
    const narrationFilters = [
      `volume=${narrationGain}`,
      ...(fadeIn > 0 ? [`afade=t=in:st=0:d=${fadeIn}`] : []),
      ...(fadeOut > 0 ? [`afade=t=out:st=${Math.max(0, duration - fadeOut)}:d=${fadeOut}`] : []),
    ].join(',');
    const filter = musicPath
      ? [
          `[1:a]${narrationFilters},asplit=2[narrmix][narrside]`,
          `[2:a]volume=${musicGain}[music]`,
          '[music][narrside]sidechaincompress=threshold=0.015:ratio=8:attack=20:release=400[ducked]',
          `[narrmix][ducked]amix=inputs=2:duration=first:normalize=0,loudnorm=I=${targetLufs}:TP=-1.5:LRA=11[audio]`,
        ].join(';')
      : `[1:a]${narrationFilters},loudnorm=I=${targetLufs}:TP=-1.5:LRA=11[audio]`;
    prepareOutputPath(outputPath);
    const args = [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      videoPath,
      '-i',
      narrationPath,
    ];
    if (musicPath) args.push('-stream_loop', '-1', '-i', musicPath);
    args.push(
      '-filter_complex',
      filter,
      '-map',
      '0:v:0',
      '-map',
      '[audio]',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-t',
      String(duration),
      '-movflags',
      '+faststart',
      outputPath,
    );
    await runProcess({
      command: this.ffmpegPath,
      args,
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, 'video');
  }

  async extractWaveform(
    inputPath: string,
    outputPath: string,
    width = 1200,
    height = 240,
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    const inspected = await this.inspect(inputPath);
    if (!inspected.metadata.hasAudio) {
      throw new MediaValidationError('EXPECTED_STREAM_MISSING', 'Waveform extraction requires audio');
    }
    await this.validateMedia(inputPath, inspected.metadata.hasVideo ? 'video' : 'audio');
    assertFiniteRange(width, 64, 4096, 'Waveform width');
    assertFiniteRange(height, 32, 2048, 'Waveform height');
    prepareOutputPath(outputPath);
    await runProcess({
      command: this.ffmpegPath,
      args: [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        inputPath,
        '-filter_complex',
        `showwavespic=s=${Math.round(width)}x${Math.round(height)}:colors=#34d399`,
        '-frames:v',
        '1',
        outputPath,
      ],
      timeoutMs: Math.min(this.timeoutMs, 30_000),
      maxOutputBytes: 4 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, 'image', 20 * 1024 * 1024);
  }

  async analyzeQuality(
    inputPath: string,
    signal?: AbortSignal,
  ): Promise<MediaQualityAnalysis> {
    const inspection = await this.validateMedia(inputPath, 'video');
    const videoAnalysis = runProcess({
      command: this.ffmpegPath,
      args: [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'info',
        '-i',
        inputPath,
        '-map',
        '0:v:0',
        '-an',
        '-vf',
        'blackdetect=d=0.2:pix_th=0.10,freezedetect=n=-50dB:d=0.5',
        '-f',
        'null',
        '-',
      ],
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    const audioAnalysis = inspection.metadata.hasAudio
      ? runProcess({
          command: this.ffmpegPath,
          args: [
            '-nostdin',
            '-hide_banner',
            '-loglevel',
            'info',
            '-i',
            inputPath,
            '-map',
            '0:a:0',
            '-vn',
            '-af',
            'ebur128=peak=true,silencedetect=noise=-50dB:d=0.5,volumedetect',
            '-f',
            'null',
            '-',
          ],
          timeoutMs: this.timeoutMs,
          maxOutputBytes: 8 * 1024 * 1024,
          signal,
        })
      : Promise.resolve(undefined);
    const [video, audio] = await Promise.all([videoAnalysis, audioAnalysis]);
    return {
      integratedLufs: audio
        ? lastRegexNumber(audio.stderr, /\bI:\s*(-?\d+(?:\.\d+)?)\s+LUFS/g)
        : undefined,
      truePeakDb: audio
        ? lastRegexNumber(audio.stderr, /\bPeak:\s*(-?\d+(?:\.\d+)?)\s+dBFS/g)
        : undefined,
      maximumVolumeDb: audio
        ? lastRegexNumber(audio.stderr, /max_volume:\s*(-?\d+(?:\.\d+)?)\s+dB/g)
        : undefined,
      silenceDurationSeconds: audio
        ? sumRegexNumbers(audio.stderr, /silence_duration:\s*(\d+(?:\.\d+)?)/g)
        : 0,
      blackDurationSeconds: sumRegexNumbers(
        video.stderr,
        /black_duration:(\d+(?:\.\d+)?)/g,
      ),
      frozenDurationSeconds: sumRegexNumbers(
        video.stderr,
        /freeze_duration:\s*(\d+(?:\.\d+)?)/g,
      ),
    };
  }

  async concatenate(
    inputPaths: readonly string[],
    outputPath: string,
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    if (inputPaths.length < 1 || inputPaths.length > 50) {
      throw new MediaValidationError('INVALID_FILE', 'Concatenation requires between 1 and 50 inputs');
    }
    const inspections = await Promise.all(
      inputPaths.map((inputPath) => this.validateMedia(inputPath, 'video')),
    );
    if (inspections.some((inspection) => !inspection.metadata.hasAudio)) {
      throw new MediaValidationError(
        'EXPECTED_STREAM_MISSING',
        'All concatenation inputs must contain normalized audio',
      );
    }
    prepareOutputPath(outputPath);
    const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y'];
    for (const inputPath of inputPaths) args.push('-i', inputPath);
    const streams = inputPaths.map((_, index) => `[${index}:v:0][${index}:a:0]`).join('');
    args.push(
      '-filter_complex',
      `${streams}concat=n=${inputPaths.length}:v=1:a=1[v][a]`,
      '-map',
      '[v]',
      '-map',
      '[a]',
      '-c:v',
      'libx264',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-movflags',
      '+faststart',
      outputPath,
    );
    await runProcess({
      command: this.ffmpegPath,
      args,
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, 'video');
  }

  async burnSubtitles(
    inputPath: string,
    subtitlePath: string,
    outputPath: string,
    signal?: AbortSignal,
  ): Promise<FootageInspection> {
    await this.validateMedia(inputPath, 'video');
    const subtitleStats = assertAbsoluteRegularFile(subtitlePath);
    if (subtitleStats.size > 2 * 1024 * 1024) {
      throw new MediaValidationError('FILE_TOO_LARGE', 'Subtitle file exceeds 2 MiB');
    }
    const subtitleText = fs.readFileSync(subtitlePath, 'utf8');
    if (subtitleText.includes('\0')) {
      throw new MediaValidationError('INVALID_FILE', 'Subtitle file contains null bytes');
    }
    prepareOutputPath(outputPath);
    await runProcess({
      command: this.ffmpegPath,
      args: [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        inputPath,
        '-vf',
        `subtitles=filename='${escapeSubtitleFilterPath(subtitlePath)}'`,
        '-c:v',
        'libx264',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'copy',
        outputPath,
      ],
      timeoutMs: this.timeoutMs,
      maxOutputBytes: 8 * 1024 * 1024,
      signal,
    });
    return await this.validateMedia(outputPath, 'video');
  }

  async extractThumbnail(
    inputPath: string,
    outputPath: string,
    atSeconds = 0,
  ): Promise<FootageInspection> {
    await this.validateMedia(inputPath, 'video');
    if (!Number.isFinite(atSeconds) || atSeconds < 0) {
      throw new MediaValidationError('INVALID_FILE', 'Thumbnail timestamp must be non-negative');
    }
    prepareOutputPath(outputPath);
    await runProcess({
      command: this.ffmpegPath,
      args: [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-ss',
        String(atSeconds),
        '-i',
        inputPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=360:-2',
        '-q:v',
        '2',
        outputPath,
      ],
      timeoutMs: Math.min(this.timeoutMs, 30_000),
      maxOutputBytes: 4 * 1024 * 1024,
    });
    return await this.validateMedia(outputPath, 'image', 20 * 1024 * 1024);
  }
}
