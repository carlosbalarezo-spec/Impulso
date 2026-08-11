import type {
  CurrentInterviewProjection,
  IdentityDimension,
  IdentityFieldStatus,
  IdentityVersionRecord,
} from '../profile-anamnesis/types';

export type RadialStatus =
  | 'supported'
  | 'inference'
  | 'unresolved'
  | 'contradiction'
  | 'review_required'
  | 'approved';

export type RadialNodeKind = 'root' | 'group' | 'dimension' | 'review_detail';

export type ReviewDetailId = 'review-draft' | 'review-issues' | 'review-versions';

export interface IdentityRadialNodeConfig {
  id: string;
  label: string;
  shortLabel?: string;
  kind: RadialNodeKind;
  dimension?: IdentityDimension;
  reviewDetail?: ReviewDetailId;
  children?: readonly IdentityRadialNodeConfig[];
}

export interface RadialNodeCounts {
  supported: number;
  inference: number;
  unresolved: number;
  contradiction: number;
  reviewRequired: number;
  approved: number;
}

export interface ProjectedRadialNode extends Omit<IdentityRadialNodeConfig, 'children'> {
  status: RadialStatus;
  basisStatus?: IdentityFieldStatus;
  accessibleStatus: string;
  counts: RadialNodeCounts;
  children?: readonly ProjectedRadialNode[];
}

export interface IdentityProgressSummary {
  total: number;
  covered: number;
  supported: number;
  inferred: number;
  unresolved: number;
  contradictions: number;
  reviewRequired: boolean;
  approvedVersion?: number;
  percentageWithBasis: number;
}

export interface IdentityRadialProjection {
  root: ProjectedRadialNode;
  progress: IdentityProgressSummary;
  source: 'approved_identity' | 'draft' | 'interview' | 'profile';
}

export interface IdentityRadialProjectionInput {
  projection: CurrentInterviewProjection;
  versions: readonly IdentityVersionRecord[];
}

export interface RadialNavigationState {
  ringPath: string[];
  inspectedNodeId?: string;
  focusPath?: string[];
}

export interface RadialBreadcrumbItem {
  id: string;
  label: string;
  path: string[];
  current: boolean;
}

export type RadialNavigationEffect =
  | { kind: 'navigate'; state: RadialNavigationState }
  | { kind: 'inspect'; state: RadialNavigationState };

export interface RadialSectorGeometry {
  id: string;
  index: number;
  count: number;
  startAngle: number;
  endAngle: number;
  midAngle: number;
  path: string;
  labelX: number;
  labelY: number;
  labelRotation: 0;
}
