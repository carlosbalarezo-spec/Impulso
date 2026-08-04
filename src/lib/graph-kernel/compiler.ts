import type {
  CapabilityDefinition,
  CompiledGraph,
  EdgeDefinition,
  GraphDefinition,
  KernelValueSchema,
  NodeDefinition,
  PolicyDecision,
} from './types';
import { GraphValidationError } from './types';
import { CapabilityRegistry } from './registry';
import { assertGraphDefinitionShape } from './validation';

export function compileGraph(
  definition: GraphDefinition,
  capabilityRegistry?: CapabilityRegistry,
): CompiledGraph {
  assertGraphDefinitionShape(definition);

  const issues: string[] = [];
  const nodesById = new Map<string, NodeDefinition>();
  const edgesByFrom = new Map<string, EdgeDefinition[]>();
  const edgesByTo = new Map<string, EdgeDefinition[]>();
  const terminalNodeIds = new Set(definition.terminalNodeIds);
  const policyDecisions: PolicyDecision[] = [];

  for (const node of definition.nodes) {
    if (nodesById.has(node.id)) issues.push(`Duplicate node ID: ${node.id}`);
    nodesById.set(node.id, node);
  }

  if (!nodesById.has(definition.entryNodeId)) {
    issues.push(`Entry node does not exist: ${definition.entryNodeId}`);
  }

  for (const terminalNodeId of definition.terminalNodeIds) {
    if (!nodesById.has(terminalNodeId)) issues.push(`Terminal node does not exist: ${terminalNodeId}`);
  }

  const edgeIds = new Set<string>();
  for (const edge of definition.edges) {
    if (edgeIds.has(edge.id)) issues.push(`Duplicate edge ID: ${edge.id}`);
    edgeIds.add(edge.id);
    if (!nodesById.has(edge.from)) issues.push(`Edge ${edge.id} references unknown from node ${edge.from}`);
    if (!nodesById.has(edge.to)) issues.push(`Edge ${edge.id} references unknown to node ${edge.to}`);
    if (edge.from === edge.to && !definition.allowCycles) {
      issues.push(`Self edge ${edge.id} requires allowCycles`);
    }
    const fromNode = nodesById.get(edge.from);
    const toNode = nodesById.get(edge.to);
    if (fromNode?.outputSchema && toNode?.inputSchema && !schemasCompatible(fromNode.outputSchema, toNode.inputSchema)) {
      issues.push(`Schema mismatch on edge ${edge.id}: ${edge.from} output is incompatible with ${edge.to} input`);
    }
    addEdge(edgesByFrom, edge.from, edge);
    addEdge(edgesByTo, edge.to, edge);
  }

  sortEdgeMap(edgesByFrom);
  sortEdgeMap(edgesByTo);

  const entryNode = nodesById.get(definition.entryNodeId);
  if (entryNode?.inputSchema && !schemasCompatible(definition.inputSchema, entryNode.inputSchema)) {
    issues.push(`Schema mismatch from graph input to entry node ${entryNode.id}`);
  }

  for (const terminalNodeId of terminalNodeIds) {
    if ((edgesByFrom.get(terminalNodeId) ?? []).length > 0) {
      issues.push(`Terminal node ${terminalNodeId} cannot have outgoing edges`);
    }
  }

  for (const node of nodesById.values()) {
    if (node.kind === 'join') {
      validateJoinNode(node, nodesById, edgesByTo.get(node.id) ?? [], issues);
    }
    if (node.kind === 'human_review' && !node.reviewGateId) {
      issues.push(`Human review node ${node.id} requires reviewGateId`);
    }
    if (node.capabilityId && capabilityRegistry) {
      const decision = capabilityRegistry.evaluateNode(node);
      policyDecisions.push(decision);
      if (!decision.allowed) issues.push(decision.reason);
      validateCapabilityContract(node, capabilityRegistry.get(node.capabilityId), issues);
    }
  }

  const reachable = findReachable(definition.entryNodeId, edgesByFrom);
  for (const nodeId of nodesById.keys()) {
    if (!reachable.has(nodeId)) issues.push(`Node ${nodeId} is not reachable from entry`);
  }

  if (!definition.allowCycles) {
    const cycle = findCycle(definition.entryNodeId, edgesByFrom);
    if (cycle) issues.push(`Graph contains a cycle: ${cycle.join(' -> ')}`);
  }

  for (const nodeId of nodesById.keys()) {
    if (!terminalNodeIds.has(nodeId) && !canReachTerminal(nodeId, edgesByFrom, terminalNodeIds)) {
      issues.push(`Node ${nodeId} cannot reach a terminal node`);
    }
  }

  if (issues.length > 0) throw new GraphValidationError(issues);

  return {
    definition,
    nodesById,
    edgesByFrom,
    edgesByTo,
    terminalNodeIds,
    policyDecisions,
  };
}

function addEdge(map: Map<string, EdgeDefinition[]>, key: string, edge: EdgeDefinition): void {
  const edges = map.get(key) ?? [];
  edges.push(edge);
  map.set(key, edges);
}

function sortEdgeMap(map: Map<string, EdgeDefinition[]>): void {
  for (const edges of map.values()) {
    edges.sort(compareEdges);
  }
}

function compareEdges(left: EdgeDefinition, right: EdgeDefinition): number {
  return (
    (left.order ?? Number.MAX_SAFE_INTEGER) - (right.order ?? Number.MAX_SAFE_INTEGER) ||
    left.to.localeCompare(right.to) ||
    left.id.localeCompare(right.id)
  );
}

function validateJoinNode(
  node: NodeDefinition,
  nodesById: Map<string, NodeDefinition>,
  incomingEdges: EdgeDefinition[],
  issues: string[],
): void {
  if (!node.join) {
    issues.push(`Join node ${node.id} requires a join policy`);
    return;
  }
  if (incomingEdges.length < 2) {
    issues.push(`Join node ${node.id} requires at least two incoming edges`);
  }
  for (const sourceNodeId of node.join.waitFor) {
    if (!nodesById.has(sourceNodeId)) issues.push(`Join ${node.id} waits for unknown node ${sourceNodeId}`);
  }
}

function validateCapabilityContract(
  node: NodeDefinition,
  capability: CapabilityDefinition | undefined,
  issues: string[],
): void {
  if (!capability) return;
  if (capability.inputSchema && !node.inputSchema) {
    issues.push(`Node ${node.id} must declare inputSchema for capability ${capability.id}`);
  }
  if (capability.outputSchema && !node.outputSchema) {
    issues.push(`Node ${node.id} must declare outputSchema for capability ${capability.id}`);
  }
}

function schemasCompatible(producer: KernelValueSchema, consumer: KernelValueSchema): boolean {
  if (producer.kind === 'any' || consumer.kind === 'any') return true;
  if (producer.kind !== consumer.kind) return false;

  if (producer.kind === 'array' && consumer.items && producer.items) {
    return schemasCompatible(producer.items, consumer.items);
  }

  if (producer.kind === 'object') {
    const producerProperties = producer.properties ?? {};
    const consumerProperties = consumer.properties ?? {};
    for (const requiredKey of consumer.required ?? []) {
      if (!producerProperties[requiredKey]) return false;
    }
    for (const [key, consumerChild] of Object.entries(consumerProperties)) {
      const producerChild = producerProperties[key];
      if (producerChild && !schemasCompatible(producerChild, consumerChild)) return false;
    }
  }

  if (consumer.enum) {
    if (!producer.enum) return false;
    return consumer.enum.every((consumerValue) => (
      producer.enum?.some((producerValue) => JSON.stringify(producerValue) === JSON.stringify(consumerValue))
    ));
  }

  if (consumer.kind === 'literal') {
    return JSON.stringify(producer.literal) === JSON.stringify(consumer.literal);
  }

  return true;
}

function findReachable(entryNodeId: string, edgesByFrom: Map<string, EdgeDefinition[]>): Set<string> {
  const reachable = new Set<string>();
  const pending = [entryNodeId];
  while (pending.length > 0) {
    const nodeId = pending.shift() as string;
    if (reachable.has(nodeId)) continue;
    reachable.add(nodeId);
    for (const edge of edgesByFrom.get(nodeId) ?? []) {
      pending.push(edge.to);
    }
  }
  return reachable;
}

function findCycle(
  entryNodeId: string,
  edgesByFrom: Map<string, EdgeDefinition[]>,
): string[] | undefined {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const visit = (nodeId: string): string[] | undefined => {
    if (visiting.has(nodeId)) {
      const start = stack.indexOf(nodeId);
      return [...stack.slice(start), nodeId];
    }
    if (visited.has(nodeId)) return undefined;
    visiting.add(nodeId);
    stack.push(nodeId);
    for (const edge of edgesByFrom.get(nodeId) ?? []) {
      const cycle = visit(edge.to);
      if (cycle) return cycle;
    }
    stack.pop();
    visiting.delete(nodeId);
    visited.add(nodeId);
    return undefined;
  };

  return visit(entryNodeId);
}

function canReachTerminal(
  startNodeId: string,
  edgesByFrom: Map<string, EdgeDefinition[]>,
  terminalNodeIds: Set<string>,
): boolean {
  const visited = new Set<string>();
  const pending = [startNodeId];
  while (pending.length > 0) {
    const nodeId = pending.shift() as string;
    if (terminalNodeIds.has(nodeId)) return true;
    if (visited.has(nodeId)) continue;
    visited.add(nodeId);
    for (const edge of edgesByFrom.get(nodeId) ?? []) pending.push(edge.to);
  }
  return false;
}
