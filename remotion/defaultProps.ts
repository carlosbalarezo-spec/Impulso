import type { VideoProjectManifest } from '../src/lib/video/types';
import type { ImpulseVideoProps } from './types';

const timestamp = '2026-07-22T00:00:00.000Z';

export const defaultManifest: VideoProjectManifest = {
  id: 'remotion-default-project',
  editorialPackageId: 'remotion-default-package',
  version: 1,
  title: 'La presión también se entrena',
  slug: 'la-presion-tambien-se-entrena',
  language: 'es-PE',
  format: {
    platform: 'instagram_reel',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    targetDurationSeconds: 6,
    fps: 30,
  },
  editorialStatus: 'approved_for_production',
  scenes: [
    {
      id: 'default-scene',
      order: 1,
      durationSeconds: 6,
      purpose: 'hook',
      narrationText: 'La presión también se entrena cuando preparamos decisiones.',
      onScreenText: ['LA PRESIÓN', 'TAMBIÉN SE ENTRENA'],
      visualType: 'motion_graphics',
      sourceIds: ['default-source'],
      assetTasks: [],
      safetyFlags: [],
    },
  ],
  sources: [
    {
      id: 'default-source',
      sourceName: 'IMPULSO',
      sourceType: 'editorial',
      verificationStatus: 'source_verified',
      narrativeCitation: 'Según el análisis editorial de IMPULSO,',
      overlayCitation: 'Fuente: IMPULSO',
      capturedAt: timestamp,
    },
  ],
  narration: {
    language: 'es-PE',
    script: 'La presión también se entrena cuando preparamos decisiones.',
  },
  globalVisualDirection: {
    brand: 'impulso',
    palette: ['#050816', '#10b981', '#f8fafc'],
    typography: ['Inter', 'Arial'],
    tone: 'editorial y sobrio',
    syntheticMediaDisclosure: false,
  },
  createdAt: timestamp,
  updatedAt: timestamp,
};

export const defaultImpulseVideoProps: ImpulseVideoProps = {
  manifest: defaultManifest,
  sceneAssetUrls: {},
  showSafeAreas: false,
  renderMode: 'preview',
};
