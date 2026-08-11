import type { RadialSectorGeometry } from './types';

export const RADIAL_VIEWBOX_SIZE = 600;

interface GeometryOptions {
  size?: number;
  innerRadius?: number;
  outerRadius?: number;
  gapDegrees?: number;
  startAngle?: number;
}

export function createRadialGeometry(ids: readonly string[], options: GeometryOptions = {}): RadialSectorGeometry[] {
  if (ids.length === 0) return [];
  const size = options.size ?? RADIAL_VIEWBOX_SIZE;
  const center = size / 2;
  const innerRadius = options.innerRadius ?? size * 0.225;
  const outerRadius = options.outerRadius ?? size * 0.45;
  const gapDegrees = Math.min(options.gapDegrees ?? 2.2, 18 / ids.length);
  const startAngle = options.startAngle ?? -90;
  const sectorAngle = 360 / ids.length;
  const labelRadius = innerRadius + ((outerRadius - innerRadius) * 0.57);

  return ids.map((id, index) => {
    const rawStart = startAngle + (index * sectorAngle);
    const rawEnd = rawStart + sectorAngle;
    const visibleStart = rawStart + (gapDegrees / 2);
    const visibleEnd = rawEnd - (gapDegrees / 2);
    const midAngle = rawStart + (sectorAngle / 2);
    const label = polar(center, center, labelRadius, midAngle);
    return {
      id,
      index,
      count: ids.length,
      startAngle: round(visibleStart),
      endAngle: round(visibleEnd),
      midAngle: round(midAngle),
      path: annularSectorPath(center, center, innerRadius, outerRadius, visibleStart, visibleEnd),
      labelX: round(label.x),
      labelY: round(label.y),
      labelRotation: 0,
    };
  });
}

export function radialPixelSize(viewportWidth: number): number {
  return Math.max(296, Math.min(620, viewportWidth - (viewportWidth < 640 ? 24 : 80)));
}

export function shortestAngularDelta(fromDegrees: number, toDegrees: number): number {
  const delta = ((toDegrees - fromDegrees + 540) % 360) - 180;
  return delta === -180 ? 180 : round(delta);
}

export function rotationForFocusedSector(count: number, index: number): number {
  if (!Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(index)) return 0;
  const normalizedIndex = ((index % count) + count) % count;
  const midAngle = -90 + ((normalizedIndex + 0.5) * (360 / count));
  return shortestAngularDelta(0, -midAngle);
}

function annularSectorPath(cx: number, cy: number, inner: number, outer: number, start: number, end: number): string {
  const outerStart = polar(cx, cy, outer, start);
  const outerEnd = polar(cx, cy, outer, end);
  const innerEnd = polar(cx, cy, inner, end);
  const innerStart = polar(cx, cy, inner, start);
  const largeArc = end - start > 180 ? 1 : 0;
  return [
    `M ${point(outerStart)}`,
    `A ${round(outer)} ${round(outer)} 0 ${largeArc} 1 ${point(outerEnd)}`,
    `L ${point(innerEnd)}`,
    `A ${round(inner)} ${round(inner)} 0 ${largeArc} 0 ${point(innerStart)}`,
    'Z',
  ].join(' ');
}

function polar(cx: number, cy: number, radius: number, angle: number): { x: number; y: number } {
  const radians = (angle * Math.PI) / 180;
  return { x: cx + (radius * Math.cos(radians)), y: cy + (radius * Math.sin(radians)) };
}

function point(value: { x: number; y: number }): string {
  return `${round(value.x)} ${round(value.y)}`;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
