import type {
  CapabilityDefinition,
  NodeDefinition,
  NodeHandler,
  PolicyDecision,
} from './types';
import { GraphKernelError } from './types';

export class NodeRegistry {
  private readonly nodeHandlers = new Map<string, NodeHandler>();
  private readonly capabilityHandlers = new Map<string, NodeHandler>();

  registerNode(nodeId: string, handler: NodeHandler): void {
    if (this.nodeHandlers.has(nodeId)) {
      throw new GraphKernelError('DUPLICATE_NODE_HANDLER', `Handler already registered for node ${nodeId}`);
    }
    this.nodeHandlers.set(nodeId, handler);
  }

  registerCapability(capabilityId: string, handler: NodeHandler): void {
    if (this.capabilityHandlers.has(capabilityId)) {
      throw new GraphKernelError(
        'DUPLICATE_CAPABILITY_HANDLER',
        `Handler already registered for capability ${capabilityId}`,
      );
    }
    this.capabilityHandlers.set(capabilityId, handler);
  }

  resolve(node: NodeDefinition): NodeHandler | undefined {
    return this.nodeHandlers.get(node.id) ?? (
      node.capabilityId ? this.capabilityHandlers.get(node.capabilityId) : undefined
    );
  }
}

export class CapabilityRegistry {
  private readonly capabilities = new Map<string, CapabilityDefinition>();
  private readonly prohibitedToolIds = new Set<string>();

  register(capability: CapabilityDefinition): void {
    if (this.capabilities.has(capability.id)) {
      throw new GraphKernelError('DUPLICATE_CAPABILITY', `Capability already registered: ${capability.id}`);
    }
    this.capabilities.set(capability.id, capability);
  }

  prohibitTool(toolId: string): void {
    this.prohibitedToolIds.add(toolId);
  }

  get(capabilityId: string): CapabilityDefinition | undefined {
    return this.capabilities.get(capabilityId);
  }

  evaluateNode(node: NodeDefinition): PolicyDecision {
    if (!node.capabilityId) {
      return {
        subjectId: node.id,
        allowed: true,
        code: 'NO_CAPABILITY_REQUIRED',
        reason: 'Node does not require a capability',
      };
    }

    const capability = this.capabilities.get(node.capabilityId);
    if (!capability) {
      return {
        subjectId: node.capabilityId,
        allowed: false,
        code: 'CAPABILITY_NOT_REGISTERED',
        reason: `Capability ${node.capabilityId} is not registered`,
      };
    }

    if (capability.prohibited) {
      return {
        subjectId: capability.id,
        allowed: false,
        code: 'CAPABILITY_PROHIBITED',
        reason: `Capability ${capability.id} is prohibited`,
      };
    }

    if (capability.allowedNodeKinds && !capability.allowedNodeKinds.includes(node.kind)) {
      return {
        subjectId: capability.id,
        allowed: false,
        code: 'CAPABILITY_KIND_MISMATCH',
        reason: `Capability ${capability.id} cannot be used by ${node.kind} nodes`,
      };
    }

    if (capability.requiresIdempotencyKey && !node.idempotencyKeyPath) {
      return {
        subjectId: capability.id,
        allowed: false,
        code: 'IDEMPOTENCY_REQUIRED',
        reason: `Capability ${capability.id} requires an idempotency key path`,
      };
    }

    for (const toolId of capability.allowedTools ?? []) {
      if (this.prohibitedToolIds.has(toolId)) {
        return {
          subjectId: toolId,
          allowed: false,
          code: 'TOOL_PROHIBITED',
          reason: `Tool ${toolId} is prohibited`,
        };
      }
    }

    return {
      subjectId: capability.id,
      allowed: true,
      code: 'CAPABILITY_ALLOWED',
      reason: `Capability ${capability.id} is allowed`,
    };
  }
}
