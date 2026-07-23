import { randomUUID } from 'node:crypto';
import type { SeedancePromptDocument } from './prompts';
import type { AssetReference, VideoAspectRatio } from './types';

export interface ProviderCapabilities {
  provider: string;
  asynchronous: boolean;
  supportedAspectRatios: VideoAspectRatio[];
  minimumDurationSeconds: number;
  maximumDurationSeconds?: number;
  acceptsTextPrompt: boolean;
  supportsManualImport: boolean;
}

export interface ConfigurationStatus {
  status: 'ready' | 'configuration_required' | 'provider_unavailable';
  issues: string[];
  manualImportAvailable: boolean;
}

export interface VideoGenerationInput {
  projectId: string;
  sceneId: string;
  assetTaskId: string;
  manifestVersion: number;
  expectedProjectRevision: number;
  prompt: SeedancePromptDocument;
}

export type ExternalGenerationState =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'manual_action_required'
  | 'configuration_required'
  | 'provider_unavailable';

export interface ExternalGenerationTask {
  id: string;
  provider: string;
  projectId: string;
  sceneId: string;
  assetTaskId: string;
  status: ExternalGenerationState;
  createdAt: string;
  updatedAt: string;
  providerReference?: string;
  errorCode?: string;
  message?: string;
}

export interface ExternalGenerationStatus extends ExternalGenerationTask {
  progressPercent?: number;
}

export interface VideoGenerationAdapter {
  getCapabilities(): Promise<ProviderCapabilities>;
  validateConfiguration(): Promise<ConfigurationStatus>;
  createGenerationTask(input: VideoGenerationInput): Promise<ExternalGenerationTask>;
  getTaskStatus(taskId: string): Promise<ExternalGenerationStatus>;
  retrieveAsset(taskId: string): Promise<AssetReference>;
}

export class ProviderAdapterError extends Error {
  constructor(
    public readonly code:
      | 'CONFIGURATION_REQUIRED'
      | 'PROVIDER_UNAVAILABLE'
      | 'TASK_NOT_FOUND'
      | 'TASK_NOT_COMPLETE'
      | 'TEST_ONLY',
    message: string,
  ) {
    super(message);
    this.name = 'ProviderAdapterError';
  }
}

export class SeedanceVideoGenerationAdapter implements VideoGenerationAdapter {
  constructor(
    private readonly configuration: {
      enabled: boolean;
      apiBaseUrl?: string;
      apiKey?: string;
    },
  ) {}

  async getCapabilities(): Promise<ProviderCapabilities> {
    return {
      provider: 'seedance',
      asynchronous: true,
      supportedAspectRatios: ['9:16', '16:9', '1:1'],
      minimumDurationSeconds: 1,
      acceptsTextPrompt: true,
      supportsManualImport: true,
    };
  }

  async validateConfiguration(): Promise<ConfigurationStatus> {
    const issues: string[] = [];
    if (!this.configuration.enabled) issues.push('External video generation is disabled');
    if (!this.configuration.apiBaseUrl) issues.push('AI_VIDEO_API_BASE_URL is not configured');
    if (!this.configuration.apiKey) issues.push('AI_VIDEO_API_KEY is not configured');
    if (issues.length > 0) {
      return { status: 'configuration_required', issues, manualImportAvailable: true };
    }
    return {
      status: 'provider_unavailable',
      issues: [
        'No stable official Seedance API contract has been verified for this build; automated calls are blocked.',
      ],
      manualImportAvailable: true,
    };
  }

  async createGenerationTask(input: VideoGenerationInput): Promise<ExternalGenerationTask> {
    void input;
    const status = await this.validateConfiguration();
    throw new ProviderAdapterError(
      status.status === 'configuration_required'
        ? 'CONFIGURATION_REQUIRED'
        : 'PROVIDER_UNAVAILABLE',
      `${status.issues.join('; ')} Use the manual import adapter.`,
    );
  }

  async getTaskStatus(taskId: string): Promise<ExternalGenerationStatus> {
    void taskId;
    throw new ProviderAdapterError(
      'PROVIDER_UNAVAILABLE',
      'Seedance task polling is disabled because no verified API contract is configured',
    );
  }

  async retrieveAsset(taskId: string): Promise<AssetReference> {
    void taskId;
    throw new ProviderAdapterError(
      'PROVIDER_UNAVAILABLE',
      'Seedance asset retrieval is disabled; use validated manual import',
    );
  }
}

export class TestVideoGenerationAdapter implements VideoGenerationAdapter {
  private readonly tasks = new Map<
    string,
    { task: ExternalGenerationTask; asset?: AssetReference }
  >();

  constructor(
    environment: string | undefined = process.env.NODE_ENV,
    private readonly id: () => string = randomUUID,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {
    if (environment !== 'test') {
      throw new ProviderAdapterError('TEST_ONLY', 'Test provider adapter cannot run outside tests');
    }
  }

  async getCapabilities(): Promise<ProviderCapabilities> {
    return {
      provider: 'test',
      asynchronous: true,
      supportedAspectRatios: ['9:16', '16:9', '1:1', '4:5'],
      minimumDurationSeconds: 1,
      acceptsTextPrompt: true,
      supportsManualImport: false,
    };
  }

  async validateConfiguration(): Promise<ConfigurationStatus> {
    return { status: 'ready', issues: [], manualImportAvailable: false };
  }

  async createGenerationTask(input: VideoGenerationInput): Promise<ExternalGenerationTask> {
    const timestamp = this.now();
    const task: ExternalGenerationTask = {
      id: this.id(),
      provider: 'test',
      projectId: input.projectId,
      sceneId: input.sceneId,
      assetTaskId: input.assetTaskId,
      status: 'running',
      createdAt: timestamp,
      updatedAt: timestamp,
      providerReference: `test:${input.assetTaskId}`,
    };
    this.tasks.set(task.id, { task });
    return structuredClone(task);
  }

  async getTaskStatus(taskId: string): Promise<ExternalGenerationStatus> {
    const record = this.tasks.get(taskId);
    if (!record) throw new ProviderAdapterError('TASK_NOT_FOUND', `Test task not found: ${taskId}`);
    return {
      ...structuredClone(record.task),
      progressPercent: record.task.status === 'completed' ? 100 : 50,
    };
  }

  async retrieveAsset(taskId: string): Promise<AssetReference> {
    const record = this.tasks.get(taskId);
    if (!record) throw new ProviderAdapterError('TASK_NOT_FOUND', `Test task not found: ${taskId}`);
    if (record.task.status !== 'completed' || !record.asset) {
      throw new ProviderAdapterError('TASK_NOT_COMPLETE', `Test task is not complete: ${taskId}`);
    }
    return structuredClone(record.asset);
  }

  complete(taskId: string, asset: AssetReference): void {
    const record = this.tasks.get(taskId);
    if (!record) throw new ProviderAdapterError('TASK_NOT_FOUND', `Test task not found: ${taskId}`);
    record.task = { ...record.task, status: 'completed', updatedAt: this.now() };
    record.asset = structuredClone(asset);
  }
}
