import type {
  PipelineState,
  StateTransition,
  TransitionContext,
  VideoEditorialStatus,
  VideoProjectManifest,
  VideoProjectRecord,
} from './types';

export class InvalidVideoTransitionError extends Error {
  constructor(
    public readonly from: PipelineState,
    public readonly to: PipelineState,
  ) {
    super(`Invalid video project transition: ${from} -> ${to}`);
    this.name = 'InvalidVideoTransitionError';
  }
}

const TRANSITIONS: Readonly<Record<PipelineState, readonly PipelineState[]>> = {
  editorial_ready: ['manifest_draft', 'rejected', 'cancelled'],
  manifest_draft: ['manifest_review', 'rejected', 'cancelled'],
  manifest_review: ['approved_for_production', 'manifest_draft', 'rejected', 'cancelled'],
  approved_for_production: ['asset_planning', 'cancelled'],
  asset_planning: [
    'awaiting_external_assets',
    'assets_ready',
    'configuration_required',
    'provider_unavailable',
    'manual_asset_required',
    'asset_generation_failed',
    'cancelled',
  ],
  awaiting_external_assets: [
    'assets_ready',
    'configuration_required',
    'provider_unavailable',
    'manual_asset_required',
    'asset_generation_failed',
    'cancelled',
  ],
  assets_ready: ['composing', 'asset_planning', 'cancelled'],
  composing: ['rendering', 'composition_failed', 'cancelled'],
  rendering: ['automated_qa', 'render_failed', 'cancelled'],
  automated_qa: ['human_review', 'qa_failed', 'cancelled'],
  human_review: ['approved', 'qa_failed', 'rejected', 'composing', 'cancelled'],
  approved: ['exported', 'rejected'],
  exported: [],
  configuration_required: [
    'asset_planning',
    'awaiting_external_assets',
    'manual_asset_required',
    'cancelled',
  ],
  provider_unavailable: ['asset_planning', 'manual_asset_required', 'cancelled'],
  manual_asset_required: [
    'asset_planning',
    'awaiting_external_assets',
    'assets_ready',
    'cancelled',
  ],
  asset_generation_failed: ['asset_planning', 'awaiting_external_assets', 'cancelled'],
  composition_failed: ['assets_ready', 'composing', 'cancelled'],
  render_failed: ['composing', 'rendering', 'cancelled'],
  qa_failed: ['composing', 'rendering', 'human_review', 'rejected', 'cancelled'],
  rejected: ['manifest_draft', 'cancelled'],
  cancelled: [],
};

const EDITORIAL_STATUS_BY_PIPELINE_STATE: Readonly<
  Partial<Record<PipelineState, VideoEditorialStatus>>
> = {
  editorial_ready: 'draft',
  manifest_draft: 'draft',
  manifest_review: 'script_review',
  approved_for_production: 'approved_for_production',
  asset_planning: 'in_production',
  awaiting_external_assets: 'in_production',
  assets_ready: 'in_production',
  composing: 'in_production',
  rendering: 'in_production',
  automated_qa: 'qa_review',
  qa_failed: 'qa_review',
  human_review: 'human_review',
  approved: 'approved',
  exported: 'approved',
  rejected: 'rejected',
};

export function getAllowedTransitions(state: PipelineState): readonly PipelineState[] {
  return TRANSITIONS[state];
}

export function canTransition(from: PipelineState, to: PipelineState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transitionVideoProject(
  project: VideoProjectRecord,
  to: PipelineState,
  context: TransitionContext,
  options: { now?: () => string; id?: () => string } = {},
): VideoProjectRecord {
  if (!canTransition(project.pipelineState, to)) {
    throw new InvalidVideoTransitionError(project.pipelineState, to);
  }
  if (!context.actor.id.trim()) {
    throw new Error('A state transition requires a non-empty actor ID');
  }
  if (!context.reason.trim()) {
    throw new Error('A state transition requires a non-empty reason');
  }

  const timestamp = (options.now ?? (() => new Date().toISOString()))();
  const id = (options.id ?? (() => crypto.randomUUID()))();
  const transition: StateTransition = {
    id,
    projectId: project.id,
    previousState: project.pipelineState,
    newState: to,
    actor: { ...context.actor },
    timestamp,
    reason: context.reason.trim(),
    relatedArtifactId: context.relatedArtifactId,
    logs: [...(context.logs ?? [])],
  };
  const editorialStatus = EDITORIAL_STATUS_BY_PIPELINE_STATE[to];

  return {
    ...project,
    revision: project.revision + 1,
    pipelineState: to,
    manifest: {
      ...project.manifest,
      editorialStatus: editorialStatus ?? project.manifest.editorialStatus,
      updatedAt: timestamp,
    },
    transitions: [...project.transitions, transition],
    updatedAt: timestamp,
  };
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const ASPECT_RATIO_VALUES: Record<VideoProjectManifest['format']['aspectRatio'], number> = {
  '9:16': 9 / 16,
  '16:9': 16 / 9,
  '1:1': 1,
  '4:5': 4 / 5,
};

export function validateVideoManifest(manifest: VideoProjectManifest): ManifestValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!manifest.id.trim()) errors.push('Manifest ID is required');
  if (!manifest.editorialPackageId.trim()) errors.push('Editorial package ID is required');
  if (!Number.isInteger(manifest.version) || manifest.version < 1) {
    errors.push('Manifest version must be a positive integer');
  }
  if (!manifest.title.trim()) errors.push('Title is required');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.slug)) {
    errors.push('Slug must contain lowercase letters, numbers and single hyphens');
  }
  if (!manifest.language.trim()) errors.push('Language is required');
  if (manifest.format.width <= 0 || manifest.format.height <= 0) {
    errors.push('Video dimensions must be positive');
  }
  if (manifest.format.fps <= 0 || manifest.format.fps > 120) {
    errors.push('Frame rate must be between 1 and 120 fps');
  }
  if (manifest.format.targetDurationSeconds <= 0) {
    errors.push('Target duration must be positive');
  }

  const expectedRatio = ASPECT_RATIO_VALUES[manifest.format.aspectRatio];
  const actualRatio = manifest.format.width / manifest.format.height;
  if (Number.isFinite(actualRatio) && Math.abs(actualRatio - expectedRatio) > 0.02) {
    errors.push('Video dimensions do not match the declared aspect ratio');
  }

  if (manifest.sources.length === 0) {
    errors.push('At least one source citation is required');
  }
  const sourceIds = new Set<string>();
  for (const source of manifest.sources) {
    if (sourceIds.has(source.id)) errors.push(`Duplicate source ID: ${source.id}`);
    sourceIds.add(source.id);
    if (!source.narrativeCitation.trim() || !source.overlayCitation.trim()) {
      errors.push(`Source ${source.id} requires narrative and overlay citations`);
    }
    if (source.verificationStatus !== 'source_verified') {
      warnings.push(`Source ${source.id} is not source_verified`);
    }
  }

  if (manifest.scenes.length === 0) errors.push('At least one scene is required');
  const sceneIds = new Set<string>();
  const taskIds = new Set<string>();
  const sortedOrders = manifest.scenes.map((scene) => scene.order).sort((a, b) => a - b);
  sortedOrders.forEach((order, index) => {
    if (order !== index + 1) errors.push('Scene order must be contiguous and start at 1');
  });

  for (const scene of manifest.scenes) {
    if (sceneIds.has(scene.id)) errors.push(`Duplicate scene ID: ${scene.id}`);
    sceneIds.add(scene.id);
    if (scene.durationSeconds <= 0) errors.push(`Scene ${scene.id} must have positive duration`);
    if (!scene.narrationText.trim()) warnings.push(`Scene ${scene.id} has no narration text`);
    for (const sourceId of scene.sourceIds) {
      if (!sourceIds.has(sourceId)) errors.push(`Scene ${scene.id} references unknown source ${sourceId}`);
    }
    for (const task of scene.assetTasks) {
      if (taskIds.has(task.id)) errors.push(`Duplicate asset task ID: ${task.id}`);
      taskIds.add(task.id);
      if (task.sceneId !== scene.id) errors.push(`Task ${task.id} has a mismatched scene ID`);
      if (task.retryCount < 0) errors.push(`Task ${task.id} has a negative retry count`);
    }
  }

  for (const scene of manifest.scenes) {
    for (const task of scene.assetTasks) {
      for (const dependencyId of task.dependencyTaskIds) {
        if (!taskIds.has(dependencyId)) {
          errors.push(`Task ${task.id} references unknown dependency ${dependencyId}`);
        }
        if (dependencyId === task.id) errors.push(`Task ${task.id} cannot depend on itself`);
      }
    }
  }

  const sceneDuration = manifest.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
  const durationTolerance = Math.max(1, manifest.format.targetDurationSeconds * 0.1);
  if (Math.abs(sceneDuration - manifest.format.targetDurationSeconds) > durationTolerance) {
    warnings.push('Total scene duration differs from the target by more than 10%');
  }

  if (manifest.narration.script.trim().length === 0) {
    errors.push('Narration script is required');
  }

  return { valid: errors.length === 0, errors, warnings };
}
