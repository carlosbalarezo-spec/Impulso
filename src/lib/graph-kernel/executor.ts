import type {
  BudgetPolicy,
  BudgetUsage,
  CompiledGraph,
  EdgeDefinition,
  ExecutionEvent,
  ExecutionEventType,
  GraphCheckpoint,
  GraphRunSnapshot,
  GraphRunStatus,
  GraphRuntimeOptions,
  GraphState,
  JsonObject,
  JsonValue,
  NodeDefinition,
  NodeExecutionContext,
  NodeExecutionResult,
  ReviewAction,
  ReviewDecision,
  ReviewTask,
  SideEffectRecord,
  StatePatch,
} from './types';
import { GraphKernelError } from './types';
import { createExecutionEvent, payloadOf } from './events';
import { NodeRegistry } from './registry';
import { applyStatePatch, createGraphState, readJsonPointer } from './state';
import {
  CheckpointStore,
  EventStore,
  InMemoryCheckpointStore,
  InMemoryEventStore,
  checkpointToJson,
  outputMapToRecord,
} from './stores';
import { assertKernelValue, cloneJson, isJsonObject } from './validation';

interface MutableRun {
  graphRunId: string;
  graphId: string;
  status: GraphRunStatus;
  state: GraphState;
  completedNodeIds: Set<string>;
  outputByNodeId: Map<string, JsonValue>;
  pendingReviews: Map<string, ReviewTask>;
  reviewDecisions: Map<string, ReviewDecision>;
  sideEffectKeys: Set<string>;
  budget: BudgetUsage;
  activeControllers: Set<AbortController>;
  output?: JsonValue;
  nextNodeId?: string;
  nextInput?: JsonValue;
  now: () => string;
  id: (prefix: string) => string;
  maxSteps: number;
  steps: number;
  executionCountByNodeId: Map<string, number>;
  consumedReviewTaskIds: Set<string>;
}

interface BranchArrival {
  joinNodeId: string;
  fromNodeId: string;
  input: JsonValue;
}

export class GraphExecutor {
  private readonly activeRuns = new Map<string, MutableRun>();
  private readonly eventStore: EventStore;
  private readonly checkpointStore: CheckpointStore;

  constructor(
    private readonly graph: CompiledGraph,
    private readonly handlers: NodeRegistry,
    stores: {
      events?: EventStore;
      checkpoints?: CheckpointStore;
    } = {},
  ) {
    this.eventStore = stores.events ?? new InMemoryEventStore();
    this.checkpointStore = stores.checkpoints ?? new InMemoryCheckpointStore();
  }

  async start(input: JsonValue, options: GraphRuntimeOptions = {}): Promise<GraphRunSnapshot> {
    assertKernelValue(this.graph.definition.inputSchema, input, 'input');
    const graphRunId = options.graphRunId ?? (options.id ?? defaultId)('run');
    const existingRun = this.activeRuns.get(graphRunId);
    if (existingRun) return this.snapshot(existingRun);

    const initialState = createGraphState(
      this.graph.definition.version,
      options.initialState ?? inputToState(input),
      this.graph.definition.stateSchema,
    );
    const run: MutableRun = {
      graphRunId,
      graphId: this.graph.definition.id,
      status: 'created',
      state: initialState,
      completedNodeIds: new Set(),
      outputByNodeId: new Map(),
      pendingReviews: new Map(),
      reviewDecisions: new Map(),
      sideEffectKeys: new Set(),
      budget: {
        tokens: 0,
        cost: 0,
        currency: this.graph.definition.budgetPolicy?.currency,
        warningKeys: [],
        exceeded: false,
      },
      activeControllers: new Set(),
      now: options.now ?? defaultNow,
      id: options.id ?? defaultId,
      maxSteps: options.maxSteps ?? 500,
      steps: 0,
      executionCountByNodeId: new Map(),
      consumedReviewTaskIds: new Set(),
    };
    this.activeRuns.set(graphRunId, run);

    this.appendEvent(run, 'graph_run_created', {
      input,
      tenantId: options.tenantId,
      profileId: options.profileId,
    });
    this.appendEvent(run, 'graph_run_started', { entryNodeId: this.graph.definition.entryNodeId });
    for (const decision of this.graph.policyDecisions) {
      this.appendEvent(run, 'policy_decision', {
        subjectId: decision.subjectId,
        allowed: decision.allowed,
        code: decision.code,
        reason: decision.reason,
      });
    }
    run.status = 'running';

    await this.drain(run, this.graph.definition.entryNodeId, input);
    return this.snapshot(run);
  }

  async resume(graphRunId: string, options: GraphRuntimeOptions = {}): Promise<GraphRunSnapshot> {
    const run = this.activeRuns.get(graphRunId) ?? this.restoreRun(graphRunId, options);
    if (run.status !== 'suspended') {
      return this.snapshot(run);
    }
    if (!run.nextNodeId || run.nextInput === undefined) {
      throw new GraphKernelError('RESUME_TARGET_MISSING', `Run ${graphRunId} has no resume target`);
    }
    run.status = 'running';
    this.appendEvent(run, 'graph_run_resumed', { nextNodeId: run.nextNodeId });
    await this.drain(run, run.nextNodeId, run.nextInput);
    return this.snapshot(run);
  }

  async resolveReview(
    graphRunId: string,
    taskId: string,
    decision: Omit<ReviewDecision, 'taskId'>,
    options: GraphRuntimeOptions = {},
  ): Promise<GraphRunSnapshot> {
    const run = this.activeRuns.get(graphRunId) ?? this.restoreRun(graphRunId, options);
    const task = run.pendingReviews.get(taskId);
    if (!task) throw new GraphKernelError('REVIEW_TASK_NOT_FOUND', `Review task ${taskId} is not pending`);
    if (!task.availableActions.includes(decision.action)) {
      throw new GraphKernelError('REVIEW_ACTION_NOT_ALLOWED', `Action ${decision.action} is not allowed`);
    }
    if (task.requiredRole && decision.reviewerRole !== task.requiredRole) {
      throw new GraphKernelError('REVIEW_ROLE_REQUIRED', `Review task ${taskId} requires role ${task.requiredRole}`);
    }

    const reviewNode = this.requireNode(task.nodeId);
    const resumesAfterDecision = reviewNode.resumeOnActions?.includes(decision.action) ?? false;
    const fullDecision: ReviewDecision = {
      ...decision,
      taskId,
      nodeId: task.nodeId,
      executionOrdinal: task.executionOrdinal,
      payload: decision.payload ? cloneJson(decision.payload) : undefined,
    };
    const resolvedTask: ReviewTask = {
      ...task,
      status: decision.action === 'request_revision' && resumesAfterDecision
        ? 'revision_resolved'
        : reviewStatusFromAction(decision.action),
      resolvedAt: run.now(),
    };
    run.pendingReviews.delete(taskId);
    this.appendEvent(run, 'review_task_resolved', {
      task: taskToPayload(resolvedTask),
      decision: reviewDecisionToPayload(fullDecision),
    }, task.nodeId, undefined, task.nodeRunId);

    if (decision.action === 'request_revision' && !resumesAfterDecision) {
      run.pendingReviews.set(taskId, { ...resolvedTask, status: 'revision_requested' });
      run.status = 'suspended';
      this.appendEvent(run, 'graph_run_suspended', { reason: 'review_revision_requested', taskId }, task.nodeId);
      this.saveCheckpoint(run);
      return this.snapshot(run);
    }

    run.reviewDecisions.set(task.nodeId, fullDecision);

    if (decision.action === 'reject') {
      this.failGraph(run, task.nodeId, 'review_rejected', 'Human review rejected the run');
      return this.snapshot(run);
    }

    if (decision.action === 'cancel') {
      run.status = 'cancelled';
      this.appendEvent(run, 'graph_run_cancelled', { reason: 'review_cancelled', taskId }, task.nodeId);
      this.saveCheckpoint(run);
      return this.snapshot(run);
    }

    run.status = 'running';
    this.appendEvent(run, 'graph_run_resumed', { taskId, nodeId: task.nodeId }, task.nodeId);
    await this.drain(run, task.nodeId, reviewDecisionInput(fullDecision));
    return this.snapshot(run);
  }

  cancel(graphRunId: string, reason: string, options: GraphRuntimeOptions = {}): GraphRunSnapshot {
    const run = this.activeRuns.get(graphRunId) ?? this.restoreRun(graphRunId, options);
    if (['completed', 'failed', 'cancelled'].includes(run.status)) return this.snapshot(run);
    run.status = 'cancelled';
    for (const controller of run.activeControllers) controller.abort();
    this.appendEvent(run, 'graph_run_cancelled', { reason });
    this.saveCheckpoint(run);
    return this.snapshot(run);
  }

  events(graphRunId: string): ExecutionEvent[] {
    return this.eventStore.list(graphRunId);
  }

  checkpoints(graphRunId: string): GraphCheckpoint[] {
    return this.checkpointStore.list(graphRunId);
  }

  private async drain(run: MutableRun, startNodeId: string, input: JsonValue): Promise<void> {
    let currentNodeId: string | undefined = startNodeId;
    let currentInput = input;

    while (currentNodeId && run.status === 'running') {
      this.assertStepLimit(run);
      const node = this.requireNode(currentNodeId);
      const output = await this.executeNode(run, node, currentInput);
      if (run.status !== 'running') return;

      if (this.graph.terminalNodeIds.has(node.id)) {
        this.completeGraph(run, output);
        return;
      }

      const edges = this.selectEdges(node, output, run);
      if (edges.length === 0) {
        this.failGraph(run, node.id, 'route_not_found', `Node ${node.id} has no matching outgoing edge`);
        return;
      }

      if (edges.length > 1) {
        if (node.kind !== 'branch') {
          this.failGraph(run, node.id, 'multiple_matching_edges', `Node ${node.id} selected multiple outgoing edges`);
          return;
        }
        const continuation = await this.executeParallelBranches(run, edges, output);
        if (run.status !== 'running') return;
        if (!continuation) return;
        currentNodeId = continuation.nextNodeId;
        currentInput = continuation.nextInput;
        continue;
      }

      currentNodeId = edges[0].to;
      currentInput = output;
    }
  }

  private async executeParallelBranches(
    run: MutableRun,
    edges: EdgeDefinition[],
    input: JsonValue,
  ): Promise<{ nextNodeId: string; nextInput: JsonValue } | undefined> {
    const arrivals: BranchArrival[] = [];
    for (const edge of edges) {
      const arrival = await this.drainUntilJoin(run, edge.to, input);
      if (run.status !== 'running') return undefined;
      arrivals.push(arrival);
    }

    const joinNodeIds = new Set(arrivals.map((arrival) => arrival.joinNodeId));
    if (joinNodeIds.size !== 1) {
      this.failGraph(run, undefined, 'join_mismatch', 'Parallel branches did not converge on a single join');
      return undefined;
    }

    const joinNodeId = arrivals[0].joinNodeId;
    const joinNode = this.requireNode(joinNodeId);
    if (joinNode.kind !== 'join' || !joinNode.join) {
      this.failGraph(run, joinNodeId, 'join_policy_missing', `Node ${joinNodeId} is not a configured join`);
      return undefined;
    }

    const arrivedFrom = arrivals.map((arrival) => arrival.fromNodeId).sort();
    const missing = joinNode.join.waitFor.filter((nodeId) => !arrivedFrom.includes(nodeId));
    if (joinNode.join.strategy === 'all' && missing.length > 0) {
      this.failGraph(run, joinNode.id, 'join_wait_not_satisfied', `Join ${joinNode.id} is missing ${missing.join(', ')}`);
      return undefined;
    }
    if (
      joinNode.join.onBranchFailure === 'fail_graph' &&
      arrivals.some((arrival) => isJsonObject(arrival.input) && arrival.input.branchFailed === true)
    ) {
      this.failGraph(run, joinNode.id, 'join_branch_failed', `Join ${joinNode.id} received a failed branch`);
      return undefined;
    }

    const joinInput = payloadOf({
      branches: arrivals.map((arrival) => ({
        fromNodeId: arrival.fromNodeId,
        input: arrival.input,
      })),
    });
    const joinOutput = await this.executeNode(run, joinNode, joinInput);
    if (run.status !== 'running') return undefined;
    if (this.graph.terminalNodeIds.has(joinNode.id)) {
      this.completeGraph(run, joinOutput);
      return undefined;
    }

    const nextEdges = this.selectEdges(joinNode, joinOutput, run);
    if (nextEdges.length !== 1) {
      this.failGraph(run, joinNode.id, 'join_route_invalid', `Join ${joinNode.id} must select exactly one outgoing edge`);
      return undefined;
    }

    return {
      nextNodeId: nextEdges[0].to,
      nextInput: joinOutput,
    };
  }

  private async drainUntilJoin(
    run: MutableRun,
    startNodeId: string,
    input: JsonValue,
  ): Promise<BranchArrival> {
    let currentNodeId = startNodeId;
    let currentInput = input;
    let previousNodeId = startNodeId;

    while (run.status === 'running') {
      this.assertStepLimit(run);
      const node = this.requireNode(currentNodeId);
      if (node.kind === 'join') {
        return {
          joinNodeId: node.id,
          fromNodeId: previousNodeId,
          input: currentInput,
        };
      }

      const output = await this.executeNode(run, node, currentInput);
      if (run.status !== 'running') {
        return { joinNodeId: currentNodeId, fromNodeId: node.id, input: output };
      }
      previousNodeId = node.id;
      const edges = this.selectEdges(node, output, run);
      if (edges.length !== 1) {
        this.failGraph(run, node.id, 'branch_route_invalid', `Branch node ${node.id} must select one edge before a join`);
        return { joinNodeId: currentNodeId, fromNodeId: node.id, input: output };
      }
      currentNodeId = edges[0].to;
      currentInput = output;
    }

    return { joinNodeId: currentNodeId, fromNodeId: previousNodeId, input: currentInput };
  }

  private async executeNode(
    run: MutableRun,
    node: NodeDefinition,
    input: JsonValue,
  ): Promise<JsonValue> {
    if (run.completedNodeIds.has(node.id) && !node.repeatable) {
      return cloneJson(run.outputByNodeId.get(node.id) ?? input);
    }

    const existingReviewDecision = node.kind === 'human_review'
      ? run.reviewDecisions.get(node.id)
      : undefined;
    const resumesReviewExecution = existingReviewDecision !== undefined &&
      !run.consumedReviewTaskIds.has(existingReviewDecision.taskId);
    if (!resumesReviewExecution) {
      run.executionCountByNodeId.set(node.id, (run.executionCountByNodeId.get(node.id) ?? 0) + 1);
    }

    if (node.inputSchema) assertKernelValue(node.inputSchema, input, `node ${node.id} input`);
    this.appendEvent(run, 'node_scheduled', { input }, node.id);

    const retryPolicy = node.retryPolicy ?? this.graph.definition.retryPolicy;
    const maxAttempts = retryPolicy ? retryPolicy.maxAttempts + 1 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      run.activeControllers.add(controller);
      try {
        this.appendEvent(run, 'node_started', { input }, node.id, attempt);
        const result = await this.runNodeHandler(run, node, input, attempt, controller);
        if (run.status !== 'running') return result.output ?? input;
        const output = result.output ?? input;
        if (node.outputSchema) assertKernelValue(node.outputSchema, output, `node ${node.id} output`);
        this.applyNodeResult(run, node, result);
        run.completedNodeIds.add(node.id);
        run.outputByNodeId.set(node.id, cloneJson(output));
        this.appendEvent(run, 'node_completed', {
          output,
          tokenUsage: result.tokenUsage ?? 0,
          cost: result.cost ?? 0,
        }, node.id, attempt);
        this.saveCheckpoint(run);
        return output;
      } catch (error) {
        controller.abort();
        const kernelError = toKernelError(error);
        const canRetry = kernelError.recoverable && attempt < maxAttempts;
        this.appendEvent(run, 'node_failed', {
          code: kernelError.code,
          message: kernelError.message,
          recoverable: kernelError.recoverable,
        }, node.id, attempt);
        if (run.status !== 'running') {
          this.saveCheckpoint(run);
          return input;
        }
        if (canRetry) {
          const delayMs = retryDelayMs(retryPolicy, attempt);
          this.appendEvent(run, 'node_retry_scheduled', {
            attempt: attempt + 1,
            delayMs,
            code: kernelError.code,
          }, node.id, attempt);
          continue;
        }
        if (node.failureBehavior === 'continue') {
          const output = payloadOf({
            branchFailed: true,
            code: kernelError.code,
            message: kernelError.message,
          });
          run.completedNodeIds.add(node.id);
          run.outputByNodeId.set(node.id, output);
          this.appendEvent(run, 'policy_decision', {
            subjectId: node.id,
            allowed: true,
            code: 'NODE_FAILURE_CONTINUED',
            reason: `Node ${node.id} failure was converted to branch output`,
          }, node.id);
          this.saveCheckpoint(run);
          return output;
        }
        if (node.failureBehavior === 'suspend') {
          run.status = 'suspended';
          run.nextNodeId = node.id;
          run.nextInput = input;
          this.appendEvent(run, 'graph_run_suspended', {
            reason: 'node_failure',
            code: kernelError.code,
          }, node.id);
          this.saveCheckpoint(run);
          return input;
        }
        this.failGraph(run, node.id, kernelError.code, kernelError.message);
        return input;
      } finally {
        run.activeControllers.delete(controller);
      }
    }

    throw new GraphKernelError('UNREACHABLE_RETRY_STATE', `Retry loop exhausted for ${node.id}`);
  }

  private async runNodeHandler(
    run: MutableRun,
    node: NodeDefinition,
    input: JsonValue,
    attempt: number,
    controller: AbortController,
  ): Promise<NodeExecutionResult> {
    if (node.kind === 'human_review') {
      return this.runHumanReviewNode(run, node, input);
    }

    const handler = this.handlers.resolve(node);
    if (!handler) {
      if (node.kind === 'branch' || node.kind === 'join' || node.kind === 'terminal') {
        return { output: input };
      }
      throw new GraphKernelError('NODE_HANDLER_MISSING', `No handler registered for node ${node.id}`);
    }

    const timeoutPolicy = node.timeoutPolicy ?? this.graph.definition.timeoutPolicy;
    const context = this.createExecutionContext(run, node, input, attempt, controller.signal);
    const execution = Promise.resolve(handler(context));
    if (!timeoutPolicy || timeoutPolicy.timeoutMs === 0) return execution;

    return withTimeout(execution, timeoutPolicy.timeoutMs, () => {
      controller.abort();
      const recoverable = timeoutPolicy.onTimeout === 'retry';
      throw new GraphKernelError('NODE_TIMEOUT', `Node ${node.id} timed out after ${timeoutPolicy.timeoutMs}ms`, recoverable);
    });
  }

  private runHumanReviewNode(
    run: MutableRun,
    node: NodeDefinition,
    input: JsonValue,
  ): NodeExecutionResult {
    const existingDecision = run.reviewDecisions.get(node.id);
    if (existingDecision && !run.consumedReviewTaskIds.has(existingDecision.taskId)) {
      run.consumedReviewTaskIds.add(existingDecision.taskId);
      return { output: reviewDecisionInput(existingDecision) };
    }

    if (existingDecision) run.reviewDecisions.delete(node.id);

    const handler = this.handlers.resolve(node);
    if (handler) {
      throw new GraphKernelError('HUMAN_REVIEW_HANDLER_UNSUPPORTED', 'Human review nodes use declarative review tasks');
    }

    const payload = inputToPayload(input);
    const configuredActions = node.reviewActions ?? ['approve', 'reject', 'request_revision', 'cancel'];
    const availableActions = reviewActionsFromInput(payload, configuredActions);
    const requiredRole = reviewRoleFromInput(payload, node.requiredReviewRole, node.allowedReviewRoles);
    const executionOrdinal = run.executionCountByNodeId.get(node.id) ?? 1;
    const task: ReviewTask = {
      id: run.id('review'),
      graphRunId: run.graphRunId,
      nodeId: node.id,
      nodeRunId: this.nodeRunId(run, node.id, 1),
      executionOrdinal,
      gateId: reviewGateFromInput(payload, node.reviewGateId ?? node.id),
      status: 'pending',
      availableActions,
      requiredRole,
      payload,
      createdAt: run.now(),
    };
    run.pendingReviews.set(task.id, task);
    run.status = 'suspended';
    run.nextNodeId = node.id;
    run.nextInput = input;
    this.appendEvent(run, 'review_task_created', { task: taskToPayload(task) }, node.id);
    this.appendEvent(run, 'graph_run_suspended', { reason: 'human_review', taskId: task.id }, node.id);
    this.saveCheckpoint(run);
    return { output: input };
  }

  private applyNodeResult(
    run: MutableRun,
    node: NodeDefinition,
    result: NodeExecutionResult,
  ): void {
    this.recordCosts(run, node, result);
    for (const sideEffect of result.sideEffects ?? []) {
      this.recordSideEffect(run, node, sideEffect);
    }
    for (const patch of result.patches ?? []) {
      run.state = applyStatePatch(run.state, patch, {
        allowedPaths: node.allowedStateMutations ?? [],
        schema: this.graph.definition.stateSchema,
        schemaVersion: this.graph.definition.version,
      });
      this.appendEvent(run, 'state_patch_applied', {
        patch: statePatchToPayload(patch),
        stateRevision: run.state.revision,
      }, node.id);
    }
    if (result.trace) this.appendEvent(run, 'trace_recorded', result.trace, node.id);
  }

  private recordCosts(run: MutableRun, node: NodeDefinition, result: NodeExecutionResult): void {
    run.budget.tokens += result.tokenUsage ?? 0;
    run.budget.cost += result.cost ?? 0;
    const graphPolicy = this.graph.definition.budgetPolicy;
    const nodePolicy = node.budgetPolicy;
    const policies = [graphPolicy, nodePolicy].filter((policy): policy is BudgetPolicy => policy !== undefined);

    for (const policy of policies) {
      const warningRatio = policy.warningRatio ?? 0.8;
      if (
        policy.maxTokens !== undefined &&
        run.budget.tokens >= policy.maxTokens * warningRatio &&
        !run.budget.warningKeys.includes('tokens')
      ) {
        run.budget.warningKeys.push('tokens');
        this.appendEvent(run, 'budget_warning', { dimension: 'tokens', value: run.budget.tokens, limit: policy.maxTokens }, node.id);
      }
      if (
        policy.maxCost !== undefined &&
        run.budget.cost >= policy.maxCost * warningRatio &&
        !run.budget.warningKeys.includes('cost')
      ) {
        run.budget.warningKeys.push('cost');
        this.appendEvent(run, 'budget_warning', { dimension: 'cost', value: run.budget.cost, limit: policy.maxCost }, node.id);
      }
      if (policy.maxTokens !== undefined && run.budget.tokens > policy.maxTokens) {
        this.exceedBudget(run, node, policy, 'tokens', run.budget.tokens, policy.maxTokens);
      }
      if (policy.maxCost !== undefined && run.budget.cost > policy.maxCost) {
        this.exceedBudget(run, node, policy, 'cost', run.budget.cost, policy.maxCost);
      }
    }
  }

  private exceedBudget(
    run: MutableRun,
    node: NodeDefinition,
    policy: BudgetPolicy,
    dimension: 'cost' | 'tokens',
    value: number,
    limit: number,
  ): void {
    run.budget.exceeded = true;
    this.appendEvent(run, 'budget_exceeded', { dimension, value, limit }, node.id);
    if (policy.onExceeded === 'suspend') {
      run.status = 'suspended';
      run.nextNodeId = node.id;
      this.appendEvent(run, 'graph_run_suspended', { reason: 'budget_exceeded', dimension }, node.id);
      throw new GraphKernelError('BUDGET_EXCEEDED', `${dimension} budget exceeded`, false);
    }
    run.status = 'failed';
    this.appendEvent(run, 'graph_run_failed', {
      code: 'BUDGET_EXCEEDED',
      message: `${dimension} budget exceeded`,
    }, node.id);
    throw new GraphKernelError('BUDGET_EXCEEDED', `${dimension} budget exceeded`, false);
  }

  private recordSideEffect(run: MutableRun, node: NodeDefinition, sideEffect: SideEffectRecord): void {
    if (run.sideEffectKeys.has(sideEffect.key)) {
      this.appendEvent(run, 'policy_decision', {
        subjectId: sideEffect.key,
        allowed: false,
        code: 'DUPLICATE_SIDE_EFFECT_PREVENTED',
        reason: `Side effect ${sideEffect.key} was already recorded`,
      }, node.id);
      return;
    }
    run.sideEffectKeys.add(sideEffect.key);
    this.appendEvent(run, 'side_effect_recorded', {
      key: sideEffect.key,
      description: sideEffect.description,
      payload: sideEffect.payload ?? {},
    }, node.id);
  }

  private createExecutionContext(
    run: MutableRun,
    node: NodeDefinition,
    input: JsonValue,
    attempt: number,
    signal: AbortSignal,
  ): NodeExecutionContext {
    return {
      graphRunId: run.graphRunId,
      nodeId: node.id,
      attempt,
      state: cloneJson(run.state),
      input: cloneJson(input),
      signal,
      now: run.now,
      recordModelCall: (callId, payload) => this.appendEvent(run, 'model_call_completed', { callId, ...payload }, node.id, attempt),
      recordToolCall: (callId, payload) => this.appendEvent(run, 'tool_call_completed', { callId, ...payload }, node.id, attempt),
      recordTrace: (name, payload) => this.appendEvent(run, 'trace_recorded', { name, ...(payload ?? {}) }, node.id, attempt),
    };
  }

  private selectEdges(node: NodeDefinition, output: JsonValue, run: MutableRun): EdgeDefinition[] {
    return (this.graph.edgesByFrom.get(node.id) ?? []).filter((edge) => {
      if (!edge.condition) return true;
      return evaluateCondition(edge.condition, output, run);
    });
  }

  private completeGraph(run: MutableRun, output: JsonValue): void {
    assertKernelValue(this.graph.definition.outputSchema, output, 'graph output');
    run.output = cloneJson(output);
    run.status = 'completed';
    this.appendEvent(run, 'graph_run_completed', { output });
    this.saveCheckpoint(run);
  }

  private failGraph(
    run: MutableRun,
    nodeId: string | undefined,
    code: string,
    message: string,
  ): void {
    if (['failed', 'completed', 'cancelled'].includes(run.status)) return;
    run.status = 'failed';
    this.appendEvent(run, 'graph_run_failed', { code, message }, nodeId);
    this.saveCheckpoint(run);
  }

  private saveCheckpoint(run: MutableRun): void {
    this.appendEvent(run, 'checkpoint_created', { status: run.status, stateRevision: run.state.revision });
    const checkpoint: GraphCheckpoint = {
      id: run.id('checkpoint'),
      graphRunId: run.graphRunId,
      graphId: run.graphId,
      sequence: this.eventStore.lastSequence(run.graphRunId),
      status: run.status,
      state: cloneJson(run.state),
      completedNodeIds: [...run.completedNodeIds].sort(),
      outputByNodeId: outputMapToRecord(run.outputByNodeId),
      pendingReviews: [...run.pendingReviews.values()].map((task) => cloneJson(task)),
      reviewDecisions: [...run.reviewDecisions.values()].map((decision) => cloneJson(decision)),
      sideEffectKeys: [...run.sideEffectKeys].sort(),
      budget: cloneJson(run.budget),
      executionCountByNodeId: Object.fromEntries(run.executionCountByNodeId),
      consumedReviewTaskIds: [...run.consumedReviewTaskIds].sort(),
      createdAt: run.now(),
    };
    if (run.nextNodeId !== undefined) checkpoint.nextNodeId = run.nextNodeId;
    if (run.nextInput !== undefined) checkpoint.nextInput = cloneJson(run.nextInput);
    this.checkpointStore.save(checkpoint);
  }

  private restoreRun(graphRunId: string, options: GraphRuntimeOptions): MutableRun {
    const checkpoint = this.checkpointStore.latest(graphRunId);
    if (!checkpoint) throw new GraphKernelError('CHECKPOINT_NOT_FOUND', `No checkpoint exists for run ${graphRunId}`);
    if (checkpoint.graphId !== this.graph.definition.id) {
      throw new GraphKernelError(
        'CHECKPOINT_GRAPH_MISMATCH',
        `Checkpoint graph ${checkpoint.graphId} does not match ${this.graph.definition.id}`,
      );
    }
    if (checkpoint.state.schemaVersion !== this.graph.definition.version) {
      throw new GraphKernelError(
        'CHECKPOINT_GRAPH_VERSION_MISMATCH',
        `Checkpoint schema version ${checkpoint.state.schemaVersion} does not match ${this.graph.definition.version}`,
      );
    }
    try {
      assertKernelValue(this.graph.definition.stateSchema, checkpoint.state.data, 'checkpoint state');
    } catch (error) {
      if (error instanceof GraphKernelError) {
        throw new GraphKernelError('CORRUPTED_CHECKPOINT', error.message, false, error.details);
      }
      throw error;
    }
    const run: MutableRun = {
      graphRunId,
      graphId: checkpoint.graphId,
      status: checkpoint.status,
      state: cloneJson(checkpoint.state),
      completedNodeIds: new Set(checkpoint.completedNodeIds),
      outputByNodeId: new Map(Object.entries(checkpoint.outputByNodeId)),
      pendingReviews: new Map(checkpoint.pendingReviews.map((task) => [task.id, task])),
      reviewDecisions: new Map(
        checkpoint.reviewDecisions
          .filter((decision) => decision.nodeId !== undefined)
          .map((decision) => [decision.nodeId as string, decision]),
      ),
      sideEffectKeys: new Set(checkpoint.sideEffectKeys),
      budget: cloneJson(checkpoint.budget),
      activeControllers: new Set(),
      nextNodeId: checkpoint.nextNodeId,
      nextInput: checkpoint.nextInput,
      now: options.now ?? defaultNow,
      id: options.id ?? defaultId,
      maxSteps: options.maxSteps ?? 500,
      steps: 0,
      executionCountByNodeId: new Map(Object.entries(checkpoint.executionCountByNodeId ?? {})),
      consumedReviewTaskIds: new Set(checkpoint.consumedReviewTaskIds ?? []),
    };
    if (checkpoint.status === 'completed') run.output = checkpoint.outputByNodeId[this.graph.definition.terminalNodeIds[0]];
    this.activeRuns.set(graphRunId, run);
    this.appendEvent(run, 'checkpoint_restored', { checkpoint: checkpointToJson(checkpoint) });
    return run;
  }

  private appendEvent(
    run: MutableRun,
    type: ExecutionEventType,
    payload: Record<string, unknown> = {},
    nodeId?: string,
    attempt?: number,
    nodeRunId?: string,
  ): void {
    const previousEvent = this.eventStore.list(run.graphRunId).at(-1);
    const event = createExecutionEvent({
      graphRunId: run.graphRunId,
      graphId: run.graphId,
      graphVersion: this.graph.definition.version,
      correlationId: run.graphRunId,
      causationId: previousEvent?.id,
      type,
      sequence: this.eventStore.lastSequence(run.graphRunId) + 1,
      occurredAt: run.now(),
      nodeId,
      nodeRunId: nodeRunId ?? (nodeId ? this.nodeRunId(run, nodeId, attempt ?? 1) : undefined),
      attempt,
      payload: payloadOf(payload),
    });
    this.eventStore.append(event);
  }

  private nodeRunId(run: MutableRun, nodeId: string, attempt: number): string {
    const executionOrdinal = run.executionCountByNodeId.get(nodeId) ?? 1;
    return `${run.graphRunId}:${nodeId}:execution-${executionOrdinal}:attempt-${attempt}`;
  }

  private requireNode(nodeId: string): NodeDefinition {
    const node = this.graph.nodesById.get(nodeId);
    if (!node) throw new GraphKernelError('NODE_NOT_FOUND', `Node ${nodeId} does not exist`);
    return node;
  }

  private assertStepLimit(run: MutableRun): void {
    run.steps += 1;
    if (run.steps > run.maxSteps) {
      throw new GraphKernelError('STEP_LIMIT_EXCEEDED', `Run ${run.graphRunId} exceeded ${run.maxSteps} steps`);
    }
  }

  private snapshot(run: MutableRun): GraphRunSnapshot {
    const snapshot: GraphRunSnapshot = {
      graphRunId: run.graphRunId,
      graphId: run.graphId,
      status: run.status,
      state: cloneJson(run.state),
      completedNodeIds: [...run.completedNodeIds].sort(),
      pendingReviews: [...run.pendingReviews.values()].map((task) => cloneJson(task)),
      budget: cloneJson(run.budget),
      events: this.eventStore.list(run.graphRunId),
    };
    if (run.output !== undefined) snapshot.output = cloneJson(run.output);
    return snapshot;
  }
}

function evaluateCondition(
  condition: EdgeDefinition['condition'],
  output: JsonValue,
  run: MutableRun,
): boolean {
  if (!condition) return true;
  const sourceValue = condition.source === 'state'
    ? run.state.data
    : condition.source === 'output'
      ? output
      : latestReviewPayload(run);
  const value = readJsonPointer(sourceValue, condition.path);
  switch (condition.operator) {
    case 'equals':
      return JSON.stringify(value) === JSON.stringify(condition.value);
    case 'exists':
      return value !== undefined;
    case 'falsy':
      return !value;
    case 'in':
      return (condition.values ?? []).some((item) => JSON.stringify(item) === JSON.stringify(value));
    case 'not_equals':
      return JSON.stringify(value) !== JSON.stringify(condition.value);
    case 'not_exists':
      return value === undefined;
    case 'truthy':
      return Boolean(value);
  }
}

function latestReviewPayload(run: MutableRun): JsonObject {
  const decisions = [...run.reviewDecisions.values()];
  const latest = decisions[decisions.length - 1];
  return latest ? reviewDecisionInput(latest) : {};
}

function inputToState(input: JsonValue): JsonObject {
  if (isJsonObject(input)) return cloneJson(input);
  return { input: cloneJson(input) };
}

function inputToPayload(input: JsonValue): JsonObject {
  if (isJsonObject(input)) return cloneJson(input);
  return { input: cloneJson(input) };
}

function statePatchToPayload(patch: StatePatch): JsonObject {
  const payload = payloadOf({
    op: patch.op,
    path: patch.path,
    value: patch.value,
    expectedRevision: patch.expectedRevision,
  });
  return payload;
}

function taskToPayload(task: ReviewTask): JsonObject {
  return payloadOf({
    id: task.id,
    graphRunId: task.graphRunId,
    nodeId: task.nodeId,
    nodeRunId: task.nodeRunId,
    executionOrdinal: task.executionOrdinal,
    gateId: task.gateId,
    status: task.status,
    availableActions: task.availableActions,
    requiredRole: task.requiredRole,
    payload: task.payload,
    createdAt: task.createdAt,
    resolvedAt: task.resolvedAt,
  });
}

function reviewDecisionToPayload(decision: ReviewDecision): JsonObject {
  return payloadOf({
    taskId: decision.taskId,
    nodeId: decision.nodeId,
    executionOrdinal: decision.executionOrdinal,
    action: decision.action,
    reviewerId: decision.reviewerId,
    reviewerRole: decision.reviewerRole,
    notes: decision.notes,
    payload: decision.payload,
  });
}

function reviewDecisionInput(decision: ReviewDecision): JsonObject {
  return payloadOf({
    decision: decision.action,
    reviewerId: decision.reviewerId,
    reviewerRole: decision.reviewerRole,
    notes: decision.notes,
    payload: decision.payload ?? {},
  });
}

function reviewStatusFromAction(action: ReviewAction): ReviewTask['status'] {
  switch (action) {
    case 'approve':
    case 'edit_and_approve':
      return 'approved';
    case 'cancel':
      return 'cancelled';
    case 'reject':
      return 'rejected';
    case 'request_revision':
      return 'revision_requested';
  }
}

function reviewActionsFromInput(payload: JsonObject, allowedActions: ReviewAction[]): ReviewAction[] {
  const requested = payload.availableActions;
  if (requested === undefined) return [...allowedActions];
  if (!Array.isArray(requested) || requested.length === 0) {
    throw new GraphKernelError('INVALID_REVIEW_CONFIGURATION', 'availableActions must be a non-empty array');
  }
  const actions = requested.filter((value): value is ReviewAction => (
    typeof value === 'string' &&
    ['approve', 'cancel', 'edit_and_approve', 'reject', 'request_revision'].includes(value)
  ));
  if (actions.length !== requested.length || actions.some((action) => !allowedActions.includes(action))) {
    throw new GraphKernelError('REVIEW_ACTION_NOT_ALLOWED', 'Dynamic review actions exceed the node contract');
  }
  return [...new Set(actions)];
}

function reviewRoleFromInput(
  payload: JsonObject,
  defaultRole: string | undefined,
  allowedRoles: string[] | undefined,
): string | undefined {
  const role = payload.requiredRole;
  if (role === undefined) return defaultRole;
  if (typeof role !== 'string' || !role.trim()) {
    throw new GraphKernelError('INVALID_REVIEW_CONFIGURATION', 'requiredRole must be a non-empty string');
  }
  if (allowedRoles && !allowedRoles.includes(role)) {
    throw new GraphKernelError('REVIEW_ROLE_REQUIRED', `Review role ${role} is not allowed by the node contract`);
  }
  return role;
}

function reviewGateFromInput(payload: JsonObject, defaultGate: string): string {
  const gate = payload.reviewGateId;
  if (gate === undefined) return defaultGate;
  if (typeof gate !== 'string' || !gate.trim()) {
    throw new GraphKernelError('INVALID_REVIEW_CONFIGURATION', 'reviewGateId must be a non-empty string');
  }
  return gate;
}

function retryDelayMs(policy: import('./types').RetryPolicy | undefined, attempt: number): number {
  if (!policy) return 0;
  const multiplier = policy.backoffMultiplier ?? 1;
  const raw = policy.initialBackoffMs * multiplier ** Math.max(0, attempt - 1);
  return Math.min(raw, policy.maxBackoffMs ?? raw);
}

function toKernelError(error: unknown): GraphKernelError {
  if (error instanceof GraphKernelError) return error;
  if (error instanceof Error) return new GraphKernelError('NODE_EXECUTION_FAILED', error.message, true);
  return new GraphKernelError('NODE_EXECUTION_FAILED', 'Node execution failed', true);
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout: () => never,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        onTimeout();
      } catch (error) {
        reject(error);
      }
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

function defaultNow(): string {
  return new Date().toISOString();
}

function defaultId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
