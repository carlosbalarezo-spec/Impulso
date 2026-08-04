import type { JsonObject, JsonValue } from './types';
import { GraphKernelError } from './types';
import { cloneJson, isJsonObject } from './validation';

export interface FakeModelRequest {
  prompt: string;
  input?: JsonObject;
}

export interface FakeModelResponse {
  output: JsonValue;
  tokenUsage: number;
}

export interface FakeModelScript {
  output: JsonValue;
  tokenUsage?: number;
  failTimes?: number;
  delayMs?: number;
  malformed?: boolean;
}

export class DeterministicFakeModelAdapter {
  private readonly attemptsByPrompt = new Map<string, number>();

  constructor(private readonly scripts: Record<string, FakeModelScript>) {}

  async complete(request: FakeModelRequest, signal?: AbortSignal): Promise<FakeModelResponse> {
    const script = this.scripts[request.prompt];
    if (!script) {
      throw new GraphKernelError('FAKE_MODEL_SCRIPT_MISSING', `No fake model script for prompt ${request.prompt}`);
    }

    const attempt = (this.attemptsByPrompt.get(request.prompt) ?? 0) + 1;
    this.attemptsByPrompt.set(request.prompt, attempt);
    if (script.delayMs && script.delayMs > 0) await delay(script.delayMs, signal);
    if (script.failTimes && attempt <= script.failTimes) {
      throw new GraphKernelError('FAKE_MODEL_FAILURE', `Fake model failure for ${request.prompt}`, true);
    }
    if (script.malformed) {
      throw new GraphKernelError('FAKE_MODEL_MALFORMED', `Fake model returned malformed data for ${request.prompt}`);
    }

    return {
      output: cloneJson(script.output),
      tokenUsage: script.tokenUsage ?? JSON.stringify(script.output).length,
    };
  }

  attempts(prompt: string): number {
    return this.attemptsByPrompt.get(prompt) ?? 0;
  }
}

export interface FakeToolRequest {
  toolId: string;
  input?: JsonObject;
  idempotencyKey?: string;
}

export interface FakeToolResponse {
  output: JsonObject;
  cost?: number;
}

export class DeterministicFakeToolAdapter {
  private readonly responses = new Map<string, FakeToolResponse>();
  private readonly cachedByIdempotencyKey = new Map<string, FakeToolResponse>();
  private readonly callsByTool = new Map<string, number>();

  register(toolId: string, response: FakeToolResponse): void {
    this.responses.set(toolId, cloneJson(response));
  }

  async execute(request: FakeToolRequest): Promise<FakeToolResponse> {
    if (request.idempotencyKey && this.cachedByIdempotencyKey.has(request.idempotencyKey)) {
      return cloneJson(this.cachedByIdempotencyKey.get(request.idempotencyKey) as FakeToolResponse);
    }

    const response = this.responses.get(request.toolId);
    if (!response) {
      throw new GraphKernelError('FAKE_TOOL_MISSING', `No fake tool response for ${request.toolId}`);
    }
    if (!isJsonObject(response.output)) {
      throw new GraphKernelError('FAKE_TOOL_MALFORMED', `Fake tool returned malformed data for ${request.toolId}`);
    }

    this.callsByTool.set(request.toolId, (this.callsByTool.get(request.toolId) ?? 0) + 1);
    const cloned = cloneJson(response);
    if (request.idempotencyKey) this.cachedByIdempotencyKey.set(request.idempotencyKey, cloned);
    return cloneJson(cloned);
  }

  callCount(toolId: string): number {
    return this.callsByTool.get(toolId) ?? 0;
  }
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new GraphKernelError('OPERATION_ABORTED', 'Operation was aborted'));
      return;
    }
    const timeout = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timeout);
        reject(new GraphKernelError('OPERATION_ABORTED', 'Operation was aborted'));
      },
      { once: true },
    );
  });
}
