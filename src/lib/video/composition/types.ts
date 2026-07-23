import type { VideoArtifact, VideoProjectManifest, VideoProjectRecord, VideoScene } from '../types';

export type CompositionEngine = 'remotion' | 'hyperframes' | 'ffmpeg';

export interface CompositionValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  engine: CompositionEngine;
}

export interface CompositionInput {
  project: VideoProjectRecord;
  renderJobId: string;
  outputCategory: 'previews' | 'renders';
  mode: 'preview' | 'final';
  sceneAssetUrls?: Record<string, string>;
  signal?: AbortSignal;
}

export interface CompositionRenderResult {
  engine: CompositionEngine;
  artifact: VideoArtifact;
  durationMs: number;
  logs: string[];
}

export interface CompositionAdapter {
  readonly engine: CompositionEngine;
  validateConfiguration(): Promise<CompositionValidationResult>;
  validateProject(manifest: VideoProjectManifest): Promise<CompositionValidationResult>;
  render(input: CompositionInput): Promise<CompositionRenderResult>;
}

export function selectCompositionEngine(scene: VideoScene): CompositionEngine {
  if (scene.assetTasks.some((task) => task.type === 'hyperframes_composition')) {
    return 'hyperframes';
  }
  if (
    scene.visualType === 'motion_graphics' ||
    scene.visualType === 'data_visualization' ||
    scene.visualType === 'talking_head' ||
    scene.visualType === 'mixed' ||
    scene.assetTasks.some((task) => task.type === 'remotion_composition')
  ) {
    return 'remotion';
  }
  return 'ffmpeg';
}
