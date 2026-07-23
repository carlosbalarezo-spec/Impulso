import type { VideoProjectManifest } from '../src/lib/video/types';

export type ImpulseVideoProps = Record<string, unknown> & {
  manifest: VideoProjectManifest;
  sceneAssetUrls?: Record<string, string>;
  showSafeAreas?: boolean;
  renderMode?: 'preview' | 'final';
};
