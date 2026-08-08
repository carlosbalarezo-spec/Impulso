import { IDENTITY_DIMENSIONS, type IdentityDimension, type IdentityField, type IdentityFieldStatus } from '../profile-anamnesis/types';
import { IDENTITY_RADIAL_CONFIG } from './configuration';
import type {
  IdentityProgressSummary,
  IdentityRadialNodeConfig,
  IdentityRadialProjection,
  IdentityRadialProjectionInput,
  ProjectedRadialNode,
  RadialNodeCounts,
  RadialStatus,
} from './types';

const EMPTY_COUNTS: RadialNodeCounts = {
  supported: 0,
  inference: 0,
  unresolved: 0,
  contradiction: 0,
  reviewRequired: 0,
  approved: 0,
};

export function projectIdentityRadial(input: IdentityRadialProjectionInput): IdentityRadialProjection {
  const progress = projectIdentityProgress(input);
  const root = projectNode(IDENTITY_RADIAL_CONFIG, input);
  return {
    root,
    progress,
    source: input.projection.draft
      ? 'draft'
      : input.projection.approvedIdentity
        ? 'approved_identity'
        : input.projection.session
          ? 'interview'
          : 'profile',
  };
}

export function projectIdentityProgress(input: IdentityRadialProjectionInput): IdentityProgressSummary {
  let supported = 0;
  let inferred = 0;
  let unresolved = 0;
  for (const dimension of IDENTITY_DIMENSIONS) {
    const status = basisForDimension(dimension, input);
    if (status === 'supported') supported += 1;
    else if (status === 'inference') inferred += 1;
    else unresolved += 1;
  }
  const contradictions = new Set(input.projection.contradictions
    .filter((item) => item.clarificationStatus !== 'resolved')
    .map((item) => item.dimension)).size;
  const covered = supported + inferred;
  return {
    total: IDENTITY_DIMENSIONS.length,
    covered,
    supported,
    inferred,
    unresolved,
    contradictions,
    reviewRequired: Boolean(input.projection.pendingReview?.gateId === 'identity_approval_gate'),
    approvedVersion: input.projection.approvedIdentity?.version,
    percentageWithBasis: Math.round((covered / IDENTITY_DIMENSIONS.length) * 100),
  };
}

function projectNode(config: IdentityRadialNodeConfig, input: IdentityRadialProjectionInput): ProjectedRadialNode {
  if (config.dimension) return projectDimensionNode(config, input);
  if (config.reviewDetail) return projectReviewDetail(config, input);
  const children = config.children?.map((child) => projectNode(child, input));
  const counts = children?.reduce((result, child) => addCounts(result, child.counts), { ...EMPTY_COUNTS }) ?? { ...EMPTY_COUNTS };
  const status = config.id === 'area-review'
    ? reviewStatus(input)
    : aggregateStatus(children ?? []);
  if (config.id === 'area-review') increment(counts, status);
  return {
    ...config,
    children,
    counts,
    status,
    accessibleStatus: statusDescription(status, counts),
  };
}

function projectDimensionNode(config: IdentityRadialNodeConfig, input: IdentityRadialProjectionInput): ProjectedRadialNode {
  const dimension = config.dimension!;
  const basisStatus = basisForDimension(dimension, input);
  const hasContradiction = input.projection.contradictions.some(
    (item) => item.dimension === dimension && item.clarificationStatus !== 'resolved',
  );
  const status: RadialStatus = hasContradiction
    ? 'contradiction'
    : input.projection.approvedIdentity && basisStatus !== 'unresolved'
      ? 'approved'
      : basisStatus;
  const counts = { ...EMPTY_COUNTS };
  increment(counts, status);
  return {
    ...withoutChildren(config),
    status,
    basisStatus,
    counts,
    accessibleStatus: status === 'approved'
      ? `Aprobado; base: ${basisLabel(basisStatus)}`
      : statusDescription(status, counts),
  };
}

function projectReviewDetail(config: IdentityRadialNodeConfig, input: IdentityRadialProjectionInput): ProjectedRadialNode {
  let status: RadialStatus;
  if (config.reviewDetail === 'review-draft') {
    status = input.projection.pendingReview?.gateId === 'identity_approval_gate'
      ? 'review_required'
      : input.projection.approvedIdentity
        ? 'approved'
        : input.projection.draft
          ? 'inference'
          : 'unresolved';
  } else if (config.reviewDetail === 'review-issues') {
    status = input.projection.contradictions.some((item) => item.clarificationStatus !== 'resolved')
      ? 'contradiction'
      : input.projection.gaps.some((item) => item.clarificationStatus !== 'resolved') || projectIdentityProgress(input).unresolved > 0
        ? 'unresolved'
        : 'supported';
  } else {
    status = input.versions.length > 0 ? 'approved' : 'unresolved';
  }
  const counts = { ...EMPTY_COUNTS };
  increment(counts, status);
  return { ...withoutChildren(config), status, counts, accessibleStatus: statusDescription(status, counts) };
}

function basisForDimension(dimension: IdentityDimension, input: IdentityRadialProjectionInput): IdentityFieldStatus {
  const identity = input.projection.draft?.identity ?? input.projection.approvedIdentity?.identity;
  const field = identity?.[dimension];
  if (isIdentityField(field)) return field.status;
  if (dimension === 'profileName') return 'supported';
  if (input.projection.gaps.some((item) => item.dimension === dimension && item.clarificationStatus !== 'resolved')) return 'unresolved';
  if (input.projection.hypotheses.some((item) => item.dimension === dimension && item.status !== 'rejected')) return 'inference';
  return 'unresolved';
}

function reviewStatus(input: IdentityRadialProjectionInput): RadialStatus {
  if (input.projection.pendingReview?.gateId === 'identity_approval_gate') return 'review_required';
  if (input.projection.contradictions.some((item) => item.clarificationStatus !== 'resolved')) return 'contradiction';
  if (input.projection.approvedIdentity) return 'approved';
  if (input.projection.draft) return 'inference';
  return 'unresolved';
}

function aggregateStatus(children: readonly ProjectedRadialNode[]): RadialStatus {
  if (children.some((child) => child.status === 'contradiction')) return 'contradiction';
  if (children.some((child) => child.status === 'review_required')) return 'review_required';
  if (children.some((child) => child.status === 'unresolved')) return 'unresolved';
  if (children.some((child) => child.status === 'inference')) return 'inference';
  if (children.length > 0 && children.every((child) => child.status === 'approved')) return 'approved';
  if (children.some((child) => child.status === 'supported')) return 'supported';
  return 'unresolved';
}

function addCounts(left: RadialNodeCounts, right: RadialNodeCounts): RadialNodeCounts {
  return {
    supported: left.supported + right.supported,
    inference: left.inference + right.inference,
    unresolved: left.unresolved + right.unresolved,
    contradiction: left.contradiction + right.contradiction,
    reviewRequired: left.reviewRequired + right.reviewRequired,
    approved: left.approved + right.approved,
  };
}

function increment(counts: RadialNodeCounts, status: RadialStatus): void {
  if (status === 'review_required') counts.reviewRequired += 1;
  else counts[status] += 1;
}

function statusDescription(status: RadialStatus, counts: RadialNodeCounts): string {
  const label: Record<RadialStatus, string> = {
    supported: 'Evidencia suficiente',
    inference: 'Inferencia',
    unresolved: 'Pendiente',
    contradiction: 'Contradicción',
    review_required: 'Revisión requerida',
    approved: 'Aprobado',
  };
  const total = counts.supported + counts.inference + counts.unresolved + counts.contradiction + counts.reviewRequired + counts.approved;
  return total > 1 ? `${label[status]}; ${total} elementos en esta área` : label[status];
}

function basisLabel(status: IdentityFieldStatus): string {
  return status === 'supported' ? 'evidencia suficiente' : status === 'inference' ? 'inferencia' : 'pendiente';
}

function isIdentityField(value: unknown): value is IdentityField<unknown> {
  return typeof value === 'object' && value !== null && 'status' in value && 'evidenceIds' in value;
}

function withoutChildren(config: IdentityRadialNodeConfig): Omit<IdentityRadialNodeConfig, 'children'> {
  const leaf = { ...config };
  delete leaf.children;
  return leaf;
}
