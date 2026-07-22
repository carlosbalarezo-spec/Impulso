import type { AssetTask, VideoProjectRecord, VideoScene } from './types';

export interface LocatedAssetTask {
  scene: VideoScene;
  task: AssetTask;
}

export function findAssetTask(
  project: VideoProjectRecord,
  taskId: string,
): LocatedAssetTask | undefined {
  for (const scene of project.manifest.scenes) {
    const task = scene.assetTasks.find((item) => item.id === taskId);
    if (task) return { scene, task };
  }
  return undefined;
}

export function updateAssetTask(
  project: VideoProjectRecord,
  taskId: string,
  updater: (task: AssetTask, scene: VideoScene) => AssetTask,
): VideoProjectRecord {
  let matches = 0;
  const scenes = project.manifest.scenes.map((scene) => ({
    ...scene,
    assetTasks: scene.assetTasks.map((task) => {
      if (task.id !== taskId) return task;
      matches += 1;
      return updater(structuredClone(task), structuredClone(scene));
    }),
  }));
  if (matches === 0) throw new Error(`Asset task not found: ${taskId}`);
  if (matches > 1) throw new Error(`Asset task ID is not unique: ${taskId}`);
  return {
    ...project,
    manifest: { ...project.manifest, scenes },
  };
}
