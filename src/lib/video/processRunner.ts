import { spawn } from 'node:child_process';
import path from 'node:path';

export type ProcessFailureCode =
  | 'INVALID_COMMAND'
  | 'INVALID_ARGUMENT'
  | 'SPAWN_FAILED'
  | 'EXIT_NON_ZERO'
  | 'TIMED_OUT'
  | 'ABORTED'
  | 'OUTPUT_LIMIT_EXCEEDED';

export class ProcessExecutionError extends Error {
  constructor(
    public readonly code: ProcessFailureCode,
    message: string,
    public readonly result?: ProcessResult,
  ) {
    super(message);
    this.name = 'ProcessExecutionError';
  }
}

export interface ProcessRequest {
  command: string;
  args: readonly string[];
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  env?: Readonly<Record<string, string>>;
}

export interface ProcessResult {
  commandName: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

function validateRequest(request: ProcessRequest): void {
  if (!request.command.trim() || request.command.includes('\0')) {
    throw new ProcessExecutionError('INVALID_COMMAND', 'Process command is empty or invalid');
  }
  for (const argument of request.args) {
    if (argument.includes('\0')) {
      throw new ProcessExecutionError('INVALID_ARGUMENT', 'Process arguments cannot contain null bytes');
    }
    if (Buffer.byteLength(argument, 'utf8') > 32_768) {
      throw new ProcessExecutionError('INVALID_ARGUMENT', 'A process argument exceeded 32 KiB');
    }
  }
  if (request.cwd && !path.isAbsolute(request.cwd)) {
    throw new ProcessExecutionError('INVALID_ARGUMENT', 'Process cwd must be an absolute path');
  }
}

export async function runProcess(request: ProcessRequest): Promise<ProcessResult> {
  validateRequest(request);
  const timeoutMs = request.timeoutMs ?? 120_000;
  const maxOutputBytes = request.maxOutputBytes ?? 4 * 1024 * 1024;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new ProcessExecutionError('INVALID_ARGUMENT', 'Process timeout must be a positive integer');
  }
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes <= 0) {
    throw new ProcessExecutionError('INVALID_ARGUMENT', 'Process output limit must be a positive integer');
  }

  return await new Promise<ProcessResult>((resolve, reject) => {
    const startedAt = performance.now();
    const commandName = path.basename(request.command);
    let stdout: Buffer<ArrayBufferLike> = Buffer.alloc(0);
    let stderr: Buffer<ArrayBufferLike> = Buffer.alloc(0);
    let settled = false;
    let failureCode: ProcessFailureCode | undefined;

    const child = spawn(request.command, [...request.args], {
      cwd: request.cwd,
      env: request.env ? { ...process.env, ...request.env } : process.env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const result = (exitCode: number | null): ProcessResult => ({
      commandName,
      exitCode,
      stdout: stdout.toString('utf8'),
      stderr: stderr.toString('utf8'),
      durationMs: Math.round(performance.now() - startedAt),
    });

    const stop = (code: ProcessFailureCode): void => {
      if (settled || failureCode) return;
      failureCode = code;
      child.kill('SIGKILL');
    };

    const append = (
      current: Buffer<ArrayBufferLike>,
      chunk: Buffer<ArrayBufferLike>,
    ): Buffer<ArrayBufferLike> => {
      if (current.length + chunk.length > maxOutputBytes) {
        stop('OUTPUT_LIMIT_EXCEEDED');
        return current;
      }
      return Buffer.concat([current, chunk]);
    };

    child.stdout.on('data', (chunk: Buffer<ArrayBufferLike>) => {
      stdout = append(stdout, chunk);
    });
    child.stderr.on('data', (chunk: Buffer<ArrayBufferLike>) => {
      stderr = append(stderr, chunk);
    });

    const timer = setTimeout(() => stop('TIMED_OUT'), timeoutMs);
    const onAbort = (): void => stop('ABORTED');
    request.signal?.addEventListener('abort', onAbort, { once: true });
    if (request.signal?.aborted) onAbort();

    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
      reject(
        new ProcessExecutionError(
          'SPAWN_FAILED',
          `Unable to start ${commandName}: ${error.message}`,
          result(null),
        ),
      );
    });

    child.once('close', (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
      const completed = result(exitCode);
      if (failureCode) {
        reject(
          new ProcessExecutionError(
            failureCode,
            `${commandName} stopped: ${failureCode.toLowerCase()}`,
            completed,
          ),
        );
        return;
      }
      if (exitCode !== 0) {
        reject(
          new ProcessExecutionError(
            'EXIT_NON_ZERO',
            `${commandName} exited with code ${exitCode ?? 'unknown'}`,
            completed,
          ),
        );
        return;
      }
      resolve(completed);
    });
  });
}
