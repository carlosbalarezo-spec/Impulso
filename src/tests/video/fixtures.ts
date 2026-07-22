import type { VideoProjectManifest } from '../../lib/video/types';

export function createVideoManifestFixture(
  overrides: Partial<VideoProjectManifest> = {},
): VideoProjectManifest {
  const timestamp = '2026-07-22T12:00:00.000Z';
  const base: VideoProjectManifest = {
    id: 'video-project-1',
    editorialPackageId: 'editorial-package-1',
    version: 1,
    title: 'La presión también se entrena',
    slug: 'la-presion-tambien-se-entrena',
    language: 'es-PE',
    format: {
      platform: 'instagram_reel',
      aspectRatio: '9:16',
      width: 1080,
      height: 1920,
      targetDurationSeconds: 30,
      fps: 30,
    },
    editorialStatus: 'draft',
    scenes: [
      {
        id: 'scene-1',
        order: 1,
        durationSeconds: 10,
        purpose: 'hook',
        narrationText: 'La presión no aparece solamente durante el partido.',
        onScreenText: ['La presión también se entrena'],
        visualType: 'motion_graphics',
        sourceIds: ['source-1'],
        assetTasks: [],
        transition: { type: 'fade', durationSeconds: 0.25 },
        safetyFlags: [],
      },
      {
        id: 'scene-2',
        order: 2,
        durationSeconds: 20,
        purpose: 'analysis',
        narrationText: 'Según la fuente verificada, preparar decisiones reduce la improvisación.',
        onScreenText: ['Preparar decisiones reduce la improvisación', 'Fuente: Ejemplo'],
        visualType: 'mixed',
        sourceIds: ['source-1'],
        assetTasks: [],
        safetyFlags: [],
      },
    ],
    sources: [
      {
        id: 'source-1',
        sourceName: 'Fuente Ejemplo',
        sourceUrl: 'https://example.com/report',
        sourceType: 'report',
        verificationStatus: 'source_verified',
        narrativeCitation: 'Según Fuente Ejemplo,',
        overlayCitation: 'Fuente: Fuente Ejemplo',
        capturedAt: timestamp,
      },
    ],
    narration: {
      language: 'es-PE',
      script:
        'La presión no aparece solamente durante el partido. Según la fuente verificada, preparar decisiones reduce la improvisación.',
    },
    globalVisualDirection: {
      brand: 'impulso',
      palette: ['#050816', '#34d399', '#f8fafc'],
      typography: ['Inter', 'Arial'],
      tone: 'editorial, claro y sobrio',
      syntheticMediaDisclosure: false,
    },
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  return { ...base, ...overrides };
}
