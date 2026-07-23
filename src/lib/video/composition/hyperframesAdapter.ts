import type { VideoProjectManifest } from '../types';
import type {
  CompositionAdapter,
  CompositionInput,
  CompositionRenderResult,
  CompositionValidationResult,
} from './types';

export class HyperFramesAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HyperFramesAdapterError';
  }
}

export class HyperFramesCompositionAdapter implements CompositionAdapter {
  readonly engine = 'hyperframes' as const;

  constructor(private readonly enabled: boolean) {}

  async validateConfiguration(): Promise<CompositionValidationResult> {
    return {
      valid: false,
      engine: this.engine,
      errors: this.enabled
        ? [
            'HyperFrames execution is blocked: no versioned @hyperframes/cli package is published in the verified registry.',
          ]
        : ['HyperFrames is disabled'],
      warnings: [
        'The adapter boundary is preserved and can be enabled after package, sandbox and API validation.',
      ],
    };
  }

  async validateProject(manifest: VideoProjectManifest): Promise<CompositionValidationResult> {
    const configuration = await this.validateConfiguration();
    const hasDeclaredScene = manifest.scenes.some((scene) =>
      scene.assetTasks.some((task) => task.type === 'hyperframes_composition'),
    );
    return {
      ...configuration,
      errors: [
        ...configuration.errors,
        ...(hasDeclaredScene ? [] : ['Manifest has no scene explicitly assigned to HyperFrames']),
      ],
    };
  }

  async render(input: CompositionInput): Promise<CompositionRenderResult> {
    void input;
    throw new HyperFramesAdapterError(
      'HyperFrames rendering is unavailable until a stable, installable package and sandbox are verified',
    );
  }
}
