import type { Candidate, EditorialPackage, ScriptSetVariant } from '../db';
import type {
  AssetTask,
  VideoProjectManifest,
  VideoScene,
} from './types';

export type SupportedScriptDuration = 30 | 60 | 90;

export class ManifestBuildError extends Error {
  constructor(
    public readonly code:
      | 'PACKAGE_NOT_APPROVED'
      | 'CANDIDATE_MISMATCH'
      | 'COMPLIANCE_BLOCKED'
      | 'SOURCE_INCOMPLETE'
      | 'INVALID_INPUT',
    message: string,
  ) {
    super(message);
    this.name = 'ManifestBuildError';
  }
}

function slugify(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'video-impulso';
}

function selectedScript(pkg: EditorialPackage, duration: SupportedScriptDuration): ScriptSetVariant {
  if (duration === 30) return pkg.scripts.s30;
  if (duration === 60) return pkg.scripts.s60;
  return pkg.scripts.s90;
}

function allocateDurations(parts: readonly string[], totalSeconds: number): number[] {
  const weights = parts.map((part) => Math.max(1, part.trim().length));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const allocated = weights.map((weight) =>
    Math.max(1, Math.round((totalSeconds * weight / weightTotal) * 10) / 10),
  );
  const difference = Math.round((totalSeconds - allocated.reduce((sum, value) => sum + value, 0)) * 10) / 10;
  allocated[allocated.length - 1] = Math.max(1, allocated[allocated.length - 1] + difference);
  const correction = totalSeconds - allocated.reduce((sum, value) => sum + value, 0);
  allocated[allocated.length - 1] += correction;
  return allocated;
}

function createTask(
  sceneId: string,
  suffix: string,
  type: AssetTask['type'],
  input: Record<string, unknown>,
  dependencyTaskIds: string[],
  status: AssetTask['status'],
  timestamp: string,
): AssetTask {
  return {
    id: `${sceneId}-${suffix}`,
    sceneId,
    type,
    status,
    input,
    dependencyTaskIds,
    retryCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function toCapturedAt(candidate: Candidate, fallback: string): string {
  const candidateValue = candidate.sourcePublishedAt || candidate.ingestedAt || candidate.date;
  const parsed = new Date(candidateValue);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString();
}

export function buildVideoManifestFromEditorial(input: {
  projectId: string;
  editorialPackage: EditorialPackage;
  candidate: Candidate;
  duration: SupportedScriptDuration;
  now?: string;
}): VideoProjectManifest {
  const { editorialPackage: pkg, candidate } = input;
  const timestamp = input.now ?? new Date().toISOString();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(input.projectId)) {
    throw new ManifestBuildError('INVALID_INPUT', 'Project ID is invalid');
  }
  if (pkg.status !== 'approved' || candidate.status !== 'approved') {
    throw new ManifestBuildError(
      'PACKAGE_NOT_APPROVED',
      'Only an approved editorial package and candidate can enter video production',
    );
  }
  if (pkg.candidateId !== candidate.id) {
    throw new ManifestBuildError('CANDIDATE_MISMATCH', 'Editorial package candidate does not match');
  }
  if (!pkg.complianceResult.passed) {
    throw new ManifestBuildError('COMPLIANCE_BLOCKED', 'Editorial compliance must pass');
  }
  const citation = pkg.sourceCitation;
  if (
    !citation?.sourceName.trim() ||
    !citation.narrativeCitation.trim() ||
    !citation.overlayCitation.trim() ||
    !citation.sourceUrl?.trim()
  ) {
    throw new ManifestBuildError(
      'SOURCE_INCOMPLETE',
      'Approved package requires source name, URL, narrative citation and overlay citation',
    );
  }

  const script = selectedScript(pkg, input.duration);
  const parts = [
    script.hook,
    script.context,
    script.centralComment,
    script.example,
    script.closure,
    script.cta,
  ].map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new ManifestBuildError('INVALID_INPUT', 'Approved script has no usable text');
  }
  const durations = allocateDurations(parts, input.duration);
  const purposes: VideoScene['purpose'][] = [
    'hook', 'context', 'analysis', 'evidence', 'conclusion', 'call_to_action',
  ];
  const visualTypes: VideoScene['visualType'][] = [
    'motion_graphics', 'image', 'talking_head', 'mixed', 'motion_graphics', 'motion_graphics',
  ];
  let startTimeSeconds = 0;
  const scenes = parts.map((narrationText, index): VideoScene => {
    const sceneId = `scene-${String(index + 1).padStart(2, '0')}`;
    const subtitleTaskId = `${sceneId}-subtitle`;
    const citationTaskId = `${sceneId}-citation`;
    const onScreenText = index === 0
      ? [pkg.overlayPlan.visibleTitle]
      : index === parts.length - 1
        ? [script.cta]
        : [pkg.overlayPlan.largeText];
    const scene: VideoScene = {
      id: sceneId,
      order: index + 1,
      startTimeSeconds,
      durationSeconds: durations[index],
      purpose: purposes[index] ?? 'analysis',
      narrationText,
      onScreenText: [...new Set(onScreenText.filter(Boolean))],
      visualType: visualTypes[index] ?? 'mixed',
      sourceIds: ['source-01'],
      assetTasks: [
        createTask(
          sceneId,
          'subtitle',
          'subtitle',
          { text: narrationText, language: candidate.language },
          [],
          'ready',
          timestamp,
        ),
        createTask(
          sceneId,
          'citation',
          'citation_overlay',
          { sourceId: 'source-01', text: citation.overlayCitation },
          [],
          'ready',
          timestamp,
        ),
        createTask(
          sceneId,
          'composition',
          'remotion_composition',
          { template: 'ImpulseVerticalVideo' },
          [subtitleTaskId, citationTaskId],
          'pending',
          timestamp,
        ),
      ],
      transition: index < parts.length - 1
        ? { type: 'fade', durationSeconds: 0.2 }
        : { type: 'none', durationSeconds: 0 },
      safetyFlags: [],
    };
    startTimeSeconds += durations[index];
    return scene;
  });

  return {
    id: input.projectId,
    editorialPackageId: pkg.id,
    version: 1,
    title: pkg.overlayPlan.visibleTitle || candidate.title,
    slug: slugify(candidate.title),
    language: candidate.language.toLowerCase(),
    format: {
      platform: 'instagram_reel',
      aspectRatio: '9:16',
      width: 1080,
      height: 1920,
      targetDurationSeconds: input.duration,
      fps: 30,
    },
    editorialStatus: 'draft',
    scenes,
    sources: [{
      id: 'source-01',
      sourceName: citation.sourceName,
      sourceUrl: citation.sourceUrl,
      sourceType: citation.sourceType,
      verificationStatus: citation.verificationStatus,
      narrativeCitation: citation.narrativeCitation,
      overlayCitation: citation.overlayCitation,
      capturedAt: toCapturedAt(candidate, timestamp),
    }],
    narration: {
      language: candidate.language.toLowerCase(),
      script: parts.join(' '),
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
}
