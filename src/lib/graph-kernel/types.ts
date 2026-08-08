export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];

export interface JsonObject {
  [key: string]: JsonValue;
}

export type KernelSchemaKind =
  | 'any'
  | 'array'
  | 'boolean'
  | 'literal'
  | 'null'
  | 'number'
  | 'object'
  | 'string';

export interface KernelValueSchema {
  kind: KernelSchemaKind;
  properties?: Record<string, KernelValueSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: KernelValueSchema;
  literal?: JsonValue;
  enum?: JsonValue[];
}

export type NodeKind =
  | 'branch'
  | 'deterministic'
  | 'human_review'
  | 'join'
  | 'model'
  | 'terminal'
  | 'tool';

export type FailureBehavior = 'continue' | 'fail_graph' | 'retry' | 'suspend';

export interface RetryPolicy {
  maxAttempts: number;
  initialBackoffMs: number;
  maxBackoffMs?: number;
  backoffMultiplier?: number;
}

export interface TimeoutPolicy {
  timeoutMs: number;
  onTimeout: 'fail_graph' | 'retry' | 'suspend';
}

export interface BudgetPolicy {
  maxTokens?: number;
  maxCost?: number;
  currency?: string;
  warningRatio?: number;
  onExceeded: 'fail_graph' | 'suspend';
}

export interface JoinPolicy {
  waitFor: string[];
  strategy: 'all' | 'any';
  onBranchFailure: 'continue' | 'fail_graph';
}

export interface GraphModelPolicy {
  minimumCapabilities: string[];
  minimumReasoningLevel: 'economy' | 'balanced' | 'deep' | 'maximum';
  maximumCostMicros: string;
  structuredOutputSchemaId: string;
  fallbackPolicy: 'disabled' | 'explicit_only';
}

export interface NodeDefinition {
  id: string;
  kind: NodeKind;
  purpose: string;
  capabilityId?: string;
  inputSchema?: KernelValueSchema;
  outputSchema?: KernelValueSchema;
  allowedStateMutations?: string[];
  retryPolicy?: RetryPolicy;
  timeoutPolicy?: TimeoutPolicy;
  budgetPolicy?: BudgetPolicy;
  modelPolicy?: GraphModelPolicy;
  failureBehavior?: FailureBehavior;
  reviewGateId?: string;
  requiredReviewRole?: string;
  join?: JoinPolicy;
  idempotencyKeyPath?: string;
  repeatable?: boolean;
  reviewActions?: ReviewAction[];
  allowedReviewRoles?: string[];
  resumeOnActions?: ReviewAction[];
}

export type CapabilityKind = 'deterministic' | 'human_review' | 'model' | 'tool';

export interface CapabilityDefinition {
  id: string;
  kind: CapabilityKind;
  purpose: string;
  inputSchema?: KernelValueSchema;
  outputSchema?: KernelValueSchema;
  allowedNodeKinds?: NodeKind[];
  allowedTools?: string[];
  sideEffecting?: boolean;
  requiresIdempotencyKey?: boolean;
  budgetPolicy?: BudgetPolicy;
  prohibited?: boolean;
}

export type ConditionOperator =
  | 'equals'
  | 'exists'
  | 'falsy'
  | 'in'
  | 'not_equals'
  | 'not_exists'
  | 'truthy';

export interface EdgeCondition {
  source: 'output' | 'review' | 'state';
  path: string;
  operator: ConditionOperator;
  value?: JsonValue;
  values?: JsonValue[];
}

export interface EdgeDefinition {
  id: string;
  from: string;
  to: string;
  condition?: EdgeCondition;
  order?: number;
}

export interface GraphDefinition {
  id: string;
  version: string;
  purpose: string;
  inputSchema: KernelValueSchema;
  stateSchema: KernelValueSchema;
  outputSchema: KernelValueSchema;
  nodes: NodeDefinition[];
  edges: EdgeDefinition[];
  entryNodeId: string;
  terminalNodeIds: string[];
  budgetPolicy?: BudgetPolicy;
  retryPolicy?: RetryPolicy;
  timeoutPolicy?: TimeoutPolicy;
  allowCycles?: boolean;
}

export interface CompiledGraph {
  definition: GraphDefinition;
  nodesById: ReadonlyMap<string, NodeDefinition>;
  edgesByFrom: ReadonlyMap<string, EdgeDefinition[]>;
  edgesByTo: ReadonlyMap<string, EdgeDefinition[]>;
  terminalNodeIds: ReadonlySet<string>;
  policyDecisions: PolicyDecision[];
}

export type StatePatchOperation = 'add' | 'append' | 'remove' | 'replace';

export interface StatePatch {
  op: StatePatchOperation;
  path: string;
  value?: JsonValue;
  expectedRevision?: number;
}

export interface GraphState {
  schemaVersion: string;
  revision: number;
  data: JsonObject;
}

export type GraphRunStatus =
  | 'cancelled'
  | 'completed'
  | 'created'
  | 'failed'
  | 'running'
  | 'suspended';

export type ReviewAction =
  | 'approve'
  | 'cancel'
  | 'edit_and_approve'
  | 'reject'
  | 'request_revision';

export interface ReviewTask {
  id: string;
  graphRunId: string;
  nodeId: string;
  nodeRunId?: string;
  executionOrdinal?: number;
  gateId: string;
  status: 'approved' | 'cancelled' | 'pending' | 'rejected' | 'revision_requested' | 'revision_resolved';
  availableActions: ReviewAction[];
  requiredRole?: string;
  payload: JsonObject;
  createdAt: string;
  resolvedAt?: string;
}

export interface ReviewDecision {
  taskId: string;
  nodeId?: string;
  executionOrdinal?: number;
  action: ReviewAction;
  reviewerId: string;
  reviewerRole?: string;
  notes?: string;
  payload?: JsonObject;
}

export interface BudgetUsage {
  tokens: number;
  cost: number;
  currency?: string;
  warningKeys: string[];
  exceeded: boolean;
}

export interface SideEffectRecord {
  key: string;
  description: string;
  payload?: JsonObject;
}

export interface NodeExecutionContext {
  graphRunId: string;
  nodeId: string;
  attempt: number;
  state: GraphState;
  input: JsonValue;
  signal: AbortSignal;
  now: () => string;
  recordModelCall: (callId: string, payload: JsonObject) => void;
  recordToolCall: (callId: string, payload: JsonObject) => void;
  recordTrace: (name: string, payload?: JsonObject) => void;
}

export interface NodeExecutionResult {
  output?: JsonValue;
  patches?: StatePatch[];
  sideEffects?: SideEffectRecord[];
  tokenUsage?: number;
  cost?: number;
  review?: {
    payload: JsonObject;
    availableActions?: ReviewAction[];
    requiredRole?: string;
  };
  trace?: JsonObject;
}

export type NodeHandler =
  (context: NodeExecutionContext) => NodeExecutionResult | Promise<NodeExecutionResult>;

export type ExecutionEventType =
  | 'budget_exceeded'
  | 'budget_warning'
  | 'checkpoint_created'
  | 'checkpoint_restored'
  | 'graph_run_cancelled'
  | 'graph_run_completed'
  | 'graph_run_created'
  | 'graph_run_failed'
  | 'graph_run_resumed'
  | 'graph_run_started'
  | 'graph_run_suspended'
  | 'model_call_completed'
  | 'node_completed'
  | 'node_failed'
  | 'node_retry_scheduled'
  | 'node_scheduled'
  | 'node_started'
  | 'policy_decision'
  | 'review_task_created'
  | 'review_task_resolved'
  | 'side_effect_recorded'
  | 'state_patch_applied'
  | 'tool_call_completed'
  | 'trace_recorded';

export interface ExecutionEvent {
  id: string;
  graphRunId: string;
  graphId: string;
  graphVersion: string;
  correlationId: string;
  causationId?: string;
  type: ExecutionEventType;
  sequence: number;
  occurredAt: string;
  nodeId?: string;
  nodeRunId?: string;
  attempt?: number;
  payload: JsonObject;
}

export interface GraphCheckpoint {
  id: string;
  graphRunId: string;
  graphId: string;
  sequence: number;
  status: GraphRunStatus;
  state: GraphState;
  completedNodeIds: string[];
  outputByNodeId: Record<string, JsonValue>;
  pendingReviews: ReviewTask[];
  reviewDecisions: ReviewDecision[];
  sideEffectKeys: string[];
  budget: BudgetUsage;
  executionCountByNodeId?: Record<string, number>;
  consumedReviewTaskIds?: string[];
  nextNodeId?: string;
  nextInput?: JsonValue;
  createdAt: string;
}

export interface PolicyDecision {
  subjectId: string;
  allowed: boolean;
  code: string;
  reason: string;
}

export interface GraphRunSnapshot {
  graphRunId: string;
  graphId: string;
  status: GraphRunStatus;
  state: GraphState;
  completedNodeIds: string[];
  pendingReviews: ReviewTask[];
  budget: BudgetUsage;
  output?: JsonValue;
  events: ExecutionEvent[];
}

export interface GraphRuntimeOptions {
  graphRunId?: string;
  initialState?: JsonObject;
  now?: () => string;
  id?: (prefix: string) => string;
  maxSteps?: number;
  tenantId?: string;
  profileId?: string;
}

export class GraphKernelError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly recoverable = false,
    public readonly details: JsonObject = {},
  ) {
    super(message);
    this.name = 'GraphKernelError';
  }
}

export class GraphValidationError extends GraphKernelError {
  constructor(public readonly issues: string[]) {
    super('GRAPH_VALIDATION_FAILED', issues.join('; '), false, { issues });
    this.name = 'GraphValidationError';
  }
}
