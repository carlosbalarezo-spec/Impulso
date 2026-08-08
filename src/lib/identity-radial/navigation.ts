import type {
  ProjectedRadialNode,
  RadialBreadcrumbItem,
  RadialNavigationEffect,
  RadialNavigationState,
} from './types';

export const ROOT_RADIAL_NAVIGATION: RadialNavigationState = { ringPath: [] };

export function selectRadialNode(
  root: ProjectedRadialNode,
  state: RadialNavigationState,
  nodeId: string,
): RadialNavigationEffect {
  const current = resolveCurrentRing(root, state.ringPath);
  const node = current.children?.find((child) => child.id === nodeId);
  if (!node) return { kind: 'navigate', state: ROOT_RADIAL_NAVIGATION };
  if (node.children?.length) {
    return { kind: 'navigate', state: { ringPath: [...state.ringPath, node.id] } };
  }
  return { kind: 'inspect', state: { ringPath: [...state.ringPath], inspectedNodeId: node.id } };
}

export function backRadialNavigation(state: RadialNavigationState): RadialNavigationState {
  if (state.inspectedNodeId) return { ringPath: [...state.ringPath] };
  return { ringPath: state.ringPath.slice(0, -1) };
}

export function resolveCurrentRing(root: ProjectedRadialNode, path: readonly string[]): ProjectedRadialNode {
  let current = root;
  for (const id of path) {
    const child = current.children?.find((item) => item.id === id);
    if (!child?.children?.length) return root;
    current = child;
  }
  return current;
}

export function findProjectedNode(root: ProjectedRadialNode, id: string): ProjectedRadialNode | undefined {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    const found = findProjectedNode(child, id);
    if (found) return found;
  }
  return undefined;
}

export function radialBreadcrumb(root: ProjectedRadialNode, state: RadialNavigationState): RadialBreadcrumbItem[] {
  const items: RadialBreadcrumbItem[] = [{ id: root.id, label: root.label, path: [], current: state.ringPath.length === 0 && !state.inspectedNodeId }];
  let current = root;
  state.ringPath.forEach((id, index) => {
    const child = current.children?.find((item) => item.id === id);
    if (!child) return;
    current = child;
    items.push({
      id: child.id,
      label: child.label,
      path: state.ringPath.slice(0, index + 1),
      current: index === state.ringPath.length - 1 && !state.inspectedNodeId,
    });
  });
  if (state.inspectedNodeId) {
    const inspected = findProjectedNode(root, state.inspectedNodeId);
    if (inspected) items.push({ id: inspected.id, label: inspected.label, path: [...state.ringPath], current: true });
  }
  return items;
}

export function serializeRadialLocation(state: RadialNavigationState, currentSearch = ''): string {
  const params = new URLSearchParams(currentSearch);
  if (state.ringPath.length) params.set('ring', state.ringPath.join('.'));
  else params.delete('ring');
  if (state.inspectedNodeId) params.set('inspect', state.inspectedNodeId);
  else params.delete('inspect');
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function parseRadialLocation(root: ProjectedRadialNode, search: string): RadialNavigationState {
  const params = new URLSearchParams(search);
  const rawPath = params.get('ring')?.split('.').filter(Boolean) ?? [];
  const ringPath: string[] = [];
  let current = root;
  for (const id of rawPath) {
    const child = current.children?.find((item) => item.id === id);
    if (!child?.children?.length) break;
    ringPath.push(id);
    current = child;
  }
  const inspectedNodeId = params.get('inspect') ?? undefined;
  const inspected = inspectedNodeId && current.children?.some((item) => item.id === inspectedNodeId && !item.children?.length)
    ? inspectedNodeId
    : undefined;
  return inspected ? { ringPath, inspectedNodeId: inspected } : { ringPath };
}
