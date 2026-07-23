import { createHash } from 'node:crypto';
import type { VideoScene } from './types';

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256Text(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function sha256Value(value: unknown): string {
  return sha256Text(stableStringify(value));
}

/**
 * Hashes the approved editorial scene plan while excluding task execution state.
 * Status, outputs, retries and timestamps are mutable orchestration telemetry and
 * must not invalidate evidence produced from the same approved scene content.
 */
export function sha256SceneEditorialPlan(scenes: VideoScene[]): string {
  return sha256Value(scenes.map((scene) => ({
    id: scene.id,
    order: scene.order,
    startTimeSeconds: scene.startTimeSeconds,
    durationSeconds: scene.durationSeconds,
    purpose: scene.purpose,
    narrationText: scene.narrationText,
    onScreenText: scene.onScreenText,
    visualType: scene.visualType,
    sourceIds: scene.sourceIds,
    assetTasks: scene.assetTasks.map((task) => ({
      id: task.id,
      sceneId: task.sceneId,
      type: task.type,
      provider: task.provider,
      input: task.input,
      dependencyTaskIds: task.dependencyTaskIds,
    })),
    transition: scene.transition,
    safetyFlags: scene.safetyFlags,
  })));
}
