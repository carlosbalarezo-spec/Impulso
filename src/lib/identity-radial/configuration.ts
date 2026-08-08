import type { IdentityDimension } from '../profile-anamnesis/types';
import type { IdentityRadialNodeConfig } from './types';

const dimension = (id: IdentityDimension, label: string, shortLabel?: string): IdentityRadialNodeConfig => ({
  id: `dimension-${id}`,
  label,
  shortLabel,
  kind: 'dimension',
  dimension: id,
});

export const IDENTITY_RADIAL_CONFIG: IdentityRadialNodeConfig = {
  id: 'identity',
  label: 'Identidad',
  kind: 'root',
  children: [
    {
      id: 'area-purpose',
      label: 'Propósito',
      kind: 'group',
      children: [
        dimension('purpose', 'Propósito'),
        dimension('underlyingImpulse', 'Impulso de fondo', 'Impulso'),
        dimension('mission', 'Misión'),
        dimension('vision', 'Visión'),
      ],
    },
    {
      id: 'area-audience',
      label: 'Audiencia',
      kind: 'group',
      children: [
        dimension('audienceTransformation', 'Transformación prometida', 'Transformación'),
        dimension('audienceSegments', 'Segmentos de audiencia', 'Segmentos'),
      ],
    },
    dimension('positioning', 'Posicionamiento', 'Posición'),
    {
      id: 'area-voice-narrative',
      label: 'Voz y narrativa',
      shortLabel: 'Voz + narrativa',
      kind: 'group',
      children: [
        dimension('voice', 'Voz'),
        dimension('toneBoundaries', 'Límites de tono', 'Tono'),
        dimension('narrativeTerritories', 'Territorios narrativos', 'Territorios'),
      ],
    },
    {
      id: 'area-principles-boundaries',
      label: 'Principios y límites',
      shortLabel: 'Principios + límites',
      kind: 'group',
      children: [
        dimension('values', 'Valores'),
        dimension('prohibitedThemes', 'Temas prohibidos', 'Temas límite'),
        dimension('editorialPrinciples', 'Principios editoriales', 'Principios'),
        dimension('sourcePolicy', 'Política de fuentes', 'Fuentes'),
        dimension('safetyConstraints', 'Restricciones de seguridad', 'Seguridad'),
      ],
    },
    {
      id: 'area-visual-identity',
      label: 'Identidad visual',
      shortLabel: 'Visual',
      kind: 'group',
      children: [
        dimension('visualIdentityBrief', 'Brief visual', 'Brief'),
        dimension('colorGuidance', 'Guía de color', 'Color'),
        dimension('typographyGuidance', 'Guía tipográfica', 'Tipografía'),
      ],
    },
    {
      id: 'area-review',
      label: 'Revisión',
      kind: 'group',
      children: [
        { id: 'review-draft', label: 'Borrador actual', shortLabel: 'Borrador', kind: 'review_detail', reviewDetail: 'review-draft' },
        { id: 'review-issues', label: 'Asuntos por resolver', shortLabel: 'Pendientes', kind: 'review_detail', reviewDetail: 'review-issues' },
        { id: 'review-versions', label: 'Versiones aprobadas', shortLabel: 'Versiones', kind: 'review_detail', reviewDetail: 'review-versions' },
      ],
    },
  ],
};

export function findRadialConfigNode(id: string, node: IdentityRadialNodeConfig = IDENTITY_RADIAL_CONFIG): IdentityRadialNodeConfig | undefined {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findRadialConfigNode(id, child);
    if (found) return found;
  }
  return undefined;
}

export function configuredIdentityDimensions(node: IdentityRadialNodeConfig = IDENTITY_RADIAL_CONFIG): IdentityDimension[] {
  const dimensions: IdentityDimension[] = [];
  if (node.dimension) dimensions.push(node.dimension);
  for (const child of node.children ?? []) dimensions.push(...configuredIdentityDimensions(child));
  return dimensions;
}
