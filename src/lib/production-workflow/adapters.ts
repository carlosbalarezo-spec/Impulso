import type { ProductionAdapter, ProductionPackageDraft, ScriptVersionRecord } from './types';
import { stableId, stableHash } from './validation';

export class DeterministicProductionAdapter implements ProductionAdapter {
  readonly id = 'deterministic_production_adapter';

  buildPackage(script: ScriptVersionRecord): ProductionPackageDraft {
    const storyboard = script.segments.map((segment) => {
      const sceneId = stableId('scene', script.id, segment.id);
      const visualAssetId = stableId('asset', sceneId, 'visual');
      const overlayAssetId = stableId('asset', sceneId, 'overlay');
      return {
        id: sceneId,
        order: segment.order,
        scriptSegmentId: segment.id,
        narration: segment.narration,
        visualDirection: `Composición vertical sobria para ${segment.kind}; conservar contraste alto y jerarquía editorial.`,
        overlayText: segment.onScreenCitationIds.length > 0 ? 'Cita visible vinculada al guion aprobado' : segment.kind.toUpperCase(),
        spokenCitationIds: [...segment.spokenCitationIds],
        onScreenCitationIds: [...segment.onScreenCitationIds],
        assetIds: [visualAssetId, overlayAssetId],
      };
    });
    const assets = storyboard.flatMap((scene) => ([
      {
        id: scene.assetIds[0], sceneId: scene.id, kind: 'generated_visual' as const,
        description: `Visual principal para la escena ${scene.order}`,
        provenance: { source: 'script_version' as const, scriptVersionId: script.id, scriptSegmentId: scene.scriptSegmentId, generatedBy: this.id as 'deterministic_production_adapter' },
        rightsStatus: 'approved_for_use' as const,
        checksum: stableHash({ scriptVersionId: script.id, sceneId: scene.id, kind: 'generated_visual' }),
        disclosureRequired: true,
      },
      {
        id: scene.assetIds[1], sceneId: scene.id, kind: 'graphic_overlay' as const,
        description: `Overlay editorial para la escena ${scene.order}`,
        provenance: { source: 'script_version' as const, scriptVersionId: script.id, scriptSegmentId: scene.scriptSegmentId, generatedBy: this.id as 'deterministic_production_adapter' },
        rightsStatus: 'approved_for_use' as const,
        checksum: stableHash({ scriptVersionId: script.id, sceneId: scene.id, kind: 'graphic_overlay' }),
        disclosureRequired: false,
      },
    ]));
    return {
      title: script.title,
      storyboard,
      assets,
      brandTokens: ['impulso-wordmark', 'impulso-indigo', 'source-citation-safe-area'],
      requiredDisclosure: 'Visuales generados o asistidos por IA; contenido editorial revisado por una persona.',
    };
  }
}
