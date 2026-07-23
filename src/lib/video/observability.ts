import type { VideoProjectRecord } from './types';

export interface VideoLogEntry {
  timestamp: string;
  level: 'info' | 'warning' | 'error';
  event: string;
  projectId: string;
  pipelineStage: string;
  taskId?: string;
  sceneId?: string;
  provider?: string;
  durationMs?: number;
  retryCount?: number;
  errorCode?: string;
  artifactId?: string;
}

export interface VideoOperationalMetrics {
  projectCount: number;
  generationTaskCount: number;
  failedTaskCount: number;
  retryCount: number;
  manualInterventionCount: number;
  qaFailureCounts: Record<string, number>;
  knownEstimatedCost: number;
  knownActualCost: number;
  totalGeneratedSeconds: number;
  storageBytes: number;
}

export function createVideoLogEntry(
  input: Omit<VideoLogEntry, 'timestamp'> & { timestamp?: string },
): VideoLogEntry {
  return { ...input, timestamp: input.timestamp ?? new Date().toISOString() };
}

export function computeVideoOperationalMetrics(
  projects: readonly VideoProjectRecord[],
): VideoOperationalMetrics {
  const tasks = projects.flatMap((project) =>
    project.manifest.scenes.flatMap((scene) => scene.assetTasks),
  );
  const qaFailureCounts: Record<string, number> = {};
  for (const project of projects) {
    for (const report of project.qaReports) {
      for (const check of report.checks.filter((item) => item.status === 'failed')) {
        qaFailureCounts[check.name] = (qaFailureCounts[check.name] ?? 0) + 1;
      }
    }
  }
  return {
    projectCount: projects.length,
    generationTaskCount: tasks.filter((task) => task.type === 'external_video_generation').length,
    failedTaskCount: tasks.filter((task) => task.status === 'failed').length,
    retryCount: tasks.reduce((sum, task) => sum + task.retryCount, 0),
    manualInterventionCount: tasks.filter((task) => task.status === 'manual_action_required').length,
    qaFailureCounts,
    knownEstimatedCost: projects.flatMap((project) => project.costs)
      .reduce((sum, cost) => sum + (cost.estimatedCost ?? 0), 0),
    knownActualCost: projects.flatMap((project) => project.costs)
      .reduce((sum, cost) => sum + (cost.actualCost ?? 0), 0),
    totalGeneratedSeconds: projects.flatMap((project) => project.artifacts)
      .filter((artifact) => artifact.provenance.kind === 'generated')
      .reduce((sum, artifact) => sum + (artifact.mediaMetadata.durationSeconds ?? 0), 0),
    storageBytes: projects.flatMap((project) => project.artifacts)
      .reduce((sum, artifact) => sum + (artifact.mediaMetadata.sizeBytes ?? 0), 0),
  };
}
