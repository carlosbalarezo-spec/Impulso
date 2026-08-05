import type {
  ExecutionEvent,
  GraphCheckpoint,
  GraphDefinition,
  GraphRunStatus,
  GraphState,
  JsonObject,
  ReviewAction,
} from '../types';
import { GraphKernelError } from '../types';
import { assertKernelValue, cloneJson, isJsonObject } from '../validation';
import { numberCostToMicros, addMicros, decimalToMicros } from './decimal';
import { hashJson, LocalJsonDatabase } from './localJsonDatabase';
import { applyMigrations } from './migrations';
import type {
  CreateGraphRunInput,
  IdempotencyAcquireResult,
  PersistentCallRecord,
  PersistentCheckpointRecord,
  PersistentDatabaseDocument,
  PersistentEventRecord,
  PersistentGraphRunRecord,
  PersistentIdempotencyRecord,
  PersistentReviewTaskRecord,
  PersistentUsageRecord,
  SchemaInfo,
  UsageSummary,
} from './types';

const TERMINAL_STATUSES = new Set<GraphRunStatus>(['cancelled', 'completed', 'failed']);

export class GraphPersistenceRepository {
  constructor(private readonly database: LocalJsonDatabase) {}

  initialize(): SchemaInfo {
    this.database.initialize();
    return applyMigrations(this.database);
  }

  schemaInfo(): SchemaInfo {
    const document = this.database.readDocument();
    return {
      schemaVersion: document.schemaVersion,
      migrations: [...document.migrations],
    };
  }

  registerGraphDefinition(tenantId: string, definition: GraphDefinition, createdAt = this.database.now()): void {
    const definitionHash = hashJson(definition);
    this.database.transaction((document) => {
      const existing = document.graphDefinitions.find((record) => (
        record.tenantId === tenantId &&
        record.graphId === definition.id &&
        record.graphVersion === definition.version
      ));
      if (existing) {
        if (existing.definitionHash !== definitionHash) {
          throw new GraphKernelError('GRAPH_DEFINITION_IMMUTABLE', `Graph definition ${definition.id}@${definition.version} is immutable`);
        }
        return;
      }
      document.graphDefinitions.push({
        tenantId,
        graphId: definition.id,
        graphVersion: definition.version,
        definition: cloneJson(definition),
        definitionHash,
        createdAt,
      });
    });
  }

  createGraphRun(input: CreateGraphRunInput): PersistentGraphRunRecord {
    return this.database.transaction((document) => {
      if (document.graphRuns.some((run) => run.graphRunId === input.graphRunId)) {
        throw new GraphKernelError('GRAPH_RUN_ALREADY_EXISTS', `Graph run already exists: ${input.graphRunId}`);
      }
      const definition = this.findGraphDefinition(document, input.tenantId, input.graphId, input.graphVersion);
      const now = input.createdAt ?? this.database.now();
      if (input.initialState) {
        assertKernelValue(definition.definition.stateSchema, input.initialState.data, 'initial persistent state');
      }
      const run: PersistentGraphRunRecord = {
        tenantId: input.tenantId,
        profileId: input.profileId,
        graphRunId: input.graphRunId,
        graphId: input.graphId,
        graphVersion: input.graphVersion,
        status: 'created',
        revision: 0,
        stateRevision: input.initialState?.revision ?? 0,
        currentState: input.initialState ? cloneJson(input.initialState) : undefined,
        correlationId: input.correlationId ?? input.graphRunId,
        createdAt: now,
        updatedAt: now,
      };
      document.graphRuns.push(run);
      return cloneJson(run);
    });
  }

  transitionGraphRun(graphRunId: string, expectedRevision: number, status: GraphRunStatus): PersistentGraphRunRecord {
    return this.database.transaction((document) => {
      const run = this.requireGraphRun(document, graphRunId);
      if (run.revision !== expectedRevision) {
        throw new GraphKernelError('OPTIMISTIC_CONCURRENCY_FAILURE', `Graph run revision mismatch for ${graphRunId}`);
      }
      if (TERMINAL_STATUSES.has(run.status) && run.status !== status) {
        throw new GraphKernelError('ILLEGAL_TERMINAL_TRANSITION', `Cannot transition ${run.status} to ${status}`);
      }
      run.status = status;
      run.revision += 1;
      run.updatedAt = this.database.now();
      if (TERMINAL_STATUSES.has(status)) run.terminalAt = run.updatedAt;
      return cloneJson(run);
    });
  }

  appendEvent(event: ExecutionEvent): void {
    this.database.transaction((document) => {
      this.appendEventInDocument(document, event);
    });
  }

  commitEventAndState(input: {
    graphRunId: string;
    expectedStateRevision: number;
    event: ExecutionEvent;
    nextState: GraphState;
    checkpoint?: GraphCheckpoint;
  }): void {
    this.database.transaction((document) => {
      const run = this.requireGraphRun(document, input.graphRunId);
      if (run.stateRevision !== input.expectedStateRevision) {
        throw new GraphKernelError('OPTIMISTIC_CONCURRENCY_FAILURE', `State revision mismatch for ${input.graphRunId}`);
      }
      const definition = this.findGraphDefinition(document, run.tenantId, run.graphId, run.graphVersion);
      if (input.nextState.schemaVersion !== run.graphVersion) {
        throw new GraphKernelError('CHECKPOINT_GRAPH_VERSION_MISMATCH', 'State schema version does not match graph version');
      }
      assertKernelValue(definition.definition.stateSchema, input.nextState.data, 'persistent state');
      this.appendEventInDocument(document, input.event);
      run.currentState = cloneJson(input.nextState);
      run.stateRevision = input.nextState.revision;
      run.updatedAt = this.database.now();
      if (input.checkpoint) this.saveCheckpointInDocument(document, input.checkpoint);
    });
  }

  saveCheckpoint(checkpoint: GraphCheckpoint): void {
    this.database.transaction((document) => {
      this.saveCheckpointInDocument(document, checkpoint);
    });
  }

  listEvents(graphRunId: string): ExecutionEvent[] {
    return this.database.readDocument().events
      .filter((event) => event.graphRunId === graphRunId)
      .sort((left, right) => left.sequence - right.sequence)
      .map((event) => cloneJson(event));
  }

  lastSequence(graphRunId: string): number {
    const events = this.listEvents(graphRunId);
    return events.at(-1)?.sequence ?? 0;
  }

  latestCheckpoint(graphRunId: string): GraphCheckpoint | undefined {
    const checkpoint = this.database.readDocument().checkpoints
      .filter((record) => record.graphRunId === graphRunId)
      .sort((left, right) => left.sequence - right.sequence)
      .at(-1);
    if (!checkpoint) return undefined;
    validateCheckpoint(checkpoint);
    return cloneJson(checkpoint);
  }

  listCheckpoints(graphRunId: string): GraphCheckpoint[] {
    return this.database.readDocument().checkpoints
      .filter((checkpoint) => checkpoint.graphRunId === graphRunId)
      .sort((left, right) => left.sequence - right.sequence)
      .map((checkpoint) => {
        validateCheckpoint(checkpoint);
        return cloneJson(checkpoint);
      });
  }

  createReviewTask(task: PersistentReviewTaskRecord): void {
    this.database.transaction((document) => {
      if (document.reviewTasks.some((existing) => existing.id === task.id)) {
        throw new GraphKernelError('REVIEW_TASK_ALREADY_EXISTS', `Review task exists: ${task.id}`);
      }
      document.reviewTasks.push(cloneJson(task));
    });
  }

  resolveReviewTask(input: {
    graphRunId: string;
    taskId: string;
    action: ReviewAction;
    reviewerId: string;
    reviewerRole?: string;
  }): PersistentReviewTaskRecord {
    return this.database.transaction((document) => {
      const task = document.reviewTasks.find((candidate) => candidate.id === input.taskId);
      if (!task) throw new GraphKernelError('REVIEW_TASK_NOT_FOUND', `Review task ${input.taskId} was not found`);
      if (task.graphRunId !== input.graphRunId) {
        throw new GraphKernelError('REVIEW_TASK_RUN_MISMATCH', `Review task ${input.taskId} belongs to another run`);
      }
      if (task.status !== 'pending' && task.status !== 'revision_requested') {
        throw new GraphKernelError('REVIEW_ALREADY_RESOLVED', `Review task ${input.taskId} is already resolved`);
      }
      if (task.requiredRole && task.requiredRole !== input.reviewerRole) {
        throw new GraphKernelError('REVIEW_ROLE_REQUIRED', `Review task ${input.taskId} requires role ${task.requiredRole}`);
      }
      task.status = input.action === 'approve' || input.action === 'edit_and_approve'
        ? 'approved'
        : input.action === 'reject'
          ? 'rejected'
          : input.action === 'cancel'
            ? 'cancelled'
            : 'revision_requested';
      task.resolvedAt = this.database.now();
      task.resolvedBy = input.reviewerId;
      task.resolvedRole = input.reviewerRole;
      return cloneJson(task);
    });
  }

  acquireIdempotencyKey(input: {
    tenantId: string;
    graphRunId: string;
    key: string;
    payload: JsonObject;
  }): IdempotencyAcquireResult {
    return this.database.transaction((document) => {
      const payloadHash = hashJson(input.payload);
      const existing = document.idempotencyRecords.find((record) => (
        record.tenantId === input.tenantId && record.key === input.key
      ));
      if (existing) {
        if (existing.payloadHash !== payloadHash) {
          throw new GraphKernelError('IDEMPOTENCY_PAYLOAD_CONFLICT', `Conflicting payload for idempotency key ${input.key}`);
        }
        return { acquired: false, record: cloneJson(existing) };
      }
      const record: PersistentIdempotencyRecord = {
        tenantId: input.tenantId,
        key: input.key,
        graphRunId: input.graphRunId,
        payloadHash,
        status: 'acquired',
        createdAt: this.database.now(),
      };
      document.idempotencyRecords.push(record);
      return { acquired: true, record: cloneJson(record) };
    });
  }

  completeIdempotencyKey(tenantId: string, key: string, sideEffectKey: string): PersistentIdempotencyRecord {
    return this.database.transaction((document) => {
      const record = document.idempotencyRecords.find((candidate) => candidate.tenantId === tenantId && candidate.key === key);
      if (!record) throw new GraphKernelError('IDEMPOTENCY_KEY_NOT_FOUND', `Idempotency key ${key} was not acquired`);
      if (record.status === 'completed') {
        if (record.sideEffectKey === sideEffectKey) return cloneJson(record);
        throw new GraphKernelError('DUPLICATE_SIDE_EFFECT', `Idempotency key ${key} already completed another side effect`);
      }
      record.status = 'completed';
      record.sideEffectKey = sideEffectKey;
      record.completedAt = this.database.now();
      return cloneJson(record);
    });
  }

  recordCall(call: PersistentCallRecord): void {
    this.database.transaction((document) => {
      const target = call.kind === 'model' ? document.modelCalls : document.toolCalls;
      if (target.some((existing) => existing.callId === call.callId && existing.graphRunId === call.graphRunId)) {
        throw new GraphKernelError('DUPLICATE_CALL_RECORD', `Call record already exists: ${call.callId}`);
      }
      target.push(cloneJson(call));
    });
  }

  recordUsage(record: PersistentUsageRecord): void {
    decimalToMicros('0');
    this.database.transaction((document) => {
      document.usageRecords.push(cloneJson(record));
    });
  }

  usageSummary(graphRunId: string): UsageSummary {
    const records = this.database.readDocument().usageRecords.filter((record) => record.graphRunId === graphRunId);
    const first = records[0];
    return {
      graphRunId,
      tokens: records.reduce((sum, record) => sum + record.tokens, 0),
      costMicros: records.reduce((sum, record) => addMicros(sum, record.costMicros), '0'),
      currency: first?.currency ?? 'USD',
    };
  }

  documentSnapshot(): PersistentDatabaseDocument {
    return this.database.readDocument();
  }

  private appendEventInDocument(document: PersistentDatabaseDocument, event: ExecutionEvent): void {
    if (document.events.some((existing) => existing.id === event.id)) {
      throw new GraphKernelError('DUPLICATE_EVENT', `Duplicate event ID: ${event.id}`);
    }
    if (document.events.some((existing) => existing.graphRunId === event.graphRunId && existing.sequence === event.sequence)) {
      throw new GraphKernelError('EVENT_SEQUENCE_COLLISION', `Sequence collision for ${event.graphRunId}:${event.sequence}`);
    }
    const run = this.ensureRunForEvent(document, event);
    const expected = document.events.filter((existing) => existing.graphRunId === event.graphRunId).length + 1;
    if (event.sequence !== expected) {
      throw new GraphKernelError('EVENT_SEQUENCE_GAP', `Expected sequence ${expected}, got ${event.sequence}`);
    }
    if (event.type === 'node_completed' && event.nodeId) {
      if (document.events.some((existing) => (
        existing.graphRunId === event.graphRunId &&
        (event.nodeRunId ? existing.nodeRunId === event.nodeRunId : existing.nodeId === event.nodeId) &&
        existing.type === 'node_completed'
      ))) {
        throw new GraphKernelError(
          'DUPLICATE_COMPLETION',
          `Duplicate completion for ${event.nodeRunId ?? event.nodeId}`,
        );
      }
    }
    const record: PersistentEventRecord = {
      ...cloneJson(event),
      tenantId: run.tenantId,
      profileId: run.profileId,
      graphVersion: event.graphVersion,
      nodeRunId: event.nodeRunId,
    };
    document.events.push(record);
    this.applyEventProjection(document, run, record);
  }

  private ensureRunForEvent(document: PersistentDatabaseDocument, event: ExecutionEvent): PersistentGraphRunRecord {
    let run = document.graphRuns.find((candidate) => candidate.graphRunId === event.graphRunId);
    if (run) return run;
    if (event.type !== 'graph_run_created') {
      throw new GraphKernelError('GRAPH_RUN_NOT_FOUND', `Graph run ${event.graphRunId} does not exist`);
    }
    const tenantId = typeof event.payload.tenantId === 'string' ? event.payload.tenantId : 'tenant-local';
    const profileId = typeof event.payload.profileId === 'string' ? event.payload.profileId : 'profile-local';
    this.findGraphDefinition(document, tenantId, event.graphId, event.graphVersion);
    run = {
      tenantId,
      profileId,
      graphRunId: event.graphRunId,
      graphId: event.graphId,
      graphVersion: event.graphVersion,
      status: 'created',
      revision: 0,
      stateRevision: 0,
      correlationId: event.correlationId,
      createdAt: event.occurredAt,
      updatedAt: event.occurredAt,
    };
    document.graphRuns.push(run);
    return run;
  }

  private applyEventProjection(
    document: PersistentDatabaseDocument,
    run: PersistentGraphRunRecord,
    event: PersistentEventRecord,
  ): void {
    run.updatedAt = event.occurredAt;
    if (event.type === 'graph_run_started') run.status = 'running';
    if (event.type === 'graph_run_suspended') run.status = 'suspended';
    if (event.type === 'graph_run_resumed') run.status = 'running';
    if (event.type === 'graph_run_completed') this.setTerminalRunStatus(run, 'completed', event);
    if (event.type === 'graph_run_failed') this.setTerminalRunStatus(run, 'failed', event);
    if (event.type === 'graph_run_cancelled') this.setTerminalRunStatus(run, 'cancelled', event);
    if (event.nodeId) this.projectNodeEvent(document, run, event);
    if (event.type === 'review_task_created') this.projectReviewTask(document, run, event);
    if (event.type === 'review_task_resolved') this.projectReviewResolution(document, event);
    if (event.type === 'model_call_completed' || event.type === 'tool_call_completed') this.projectCall(document, run, event);
    if (event.type === 'node_completed' || event.type === 'budget_warning' || event.type === 'budget_exceeded') {
      this.projectUsage(document, run, event);
    }
  }

  private setTerminalRunStatus(
    run: PersistentGraphRunRecord,
    status: GraphRunStatus,
    event: PersistentEventRecord,
  ): void {
    if (TERMINAL_STATUSES.has(run.status) && run.status !== status) {
      throw new GraphKernelError('ILLEGAL_TERMINAL_TRANSITION', `Cannot transition ${run.status} to ${status}`);
    }
    run.status = status;
    run.terminalAt = event.occurredAt;
  }

  private projectNodeEvent(
    document: PersistentDatabaseDocument,
    run: PersistentGraphRunRecord,
    event: PersistentEventRecord,
  ): void {
    const nodeRunId = event.nodeRunId ?? `${event.graphRunId}:${event.nodeId}:attempt-${event.attempt ?? 0}`;
    let nodeRun = document.nodeRuns.find((candidate) => candidate.nodeRunId === nodeRunId);
    if (!nodeRun) {
      nodeRun = {
        tenantId: run.tenantId,
        graphRunId: run.graphRunId,
        graphId: run.graphId,
        graphVersion: run.graphVersion,
        nodeRunId,
        nodeId: event.nodeId ?? 'unknown',
        attempt: event.attempt ?? 0,
        status: 'scheduled',
        correlationId: event.correlationId,
        causationId: event.causationId,
        retryCount: 0,
        createdAt: event.occurredAt,
        updatedAt: event.occurredAt,
      };
      document.nodeRuns.push(nodeRun);
    }
    nodeRun.updatedAt = event.occurredAt;
    if (event.type === 'node_started') {
      nodeRun.status = 'running';
      nodeRun.startedAt = event.occurredAt;
    }
    if (event.type === 'node_completed') {
      nodeRun.status = 'completed';
      nodeRun.completedAt = event.occurredAt;
    }
    if (event.type === 'node_failed') {
      nodeRun.status = 'failed';
      nodeRun.failedAt = event.occurredAt;
      nodeRun.failureCode = typeof event.payload.code === 'string' ? event.payload.code : undefined;
      nodeRun.failureMessage = typeof event.payload.message === 'string' ? event.payload.message : undefined;
    }
    if (event.type === 'graph_run_suspended') {
      nodeRun.status = 'suspended';
      nodeRun.suspendedAt = event.occurredAt;
    }
    if (event.type === 'node_retry_scheduled') nodeRun.retryCount += 1;
  }

  private projectReviewTask(
    document: PersistentDatabaseDocument,
    run: PersistentGraphRunRecord,
    event: PersistentEventRecord,
  ): void {
    const task = event.payload.task;
    if (!isJsonObject(task) || typeof task.id !== 'string') return;
    if (document.reviewTasks.some((existing) => existing.id === task.id)) return;
    document.reviewTasks.push({
      id: task.id,
      tenantId: run.tenantId,
      profileId: run.profileId,
      graphRunId: run.graphRunId,
      graphId: run.graphId,
      graphVersion: run.graphVersion,
      nodeId: typeof task.nodeId === 'string' ? task.nodeId : event.nodeId ?? 'unknown',
      nodeRunId: typeof task.nodeRunId === 'string' ? task.nodeRunId : event.nodeRunId,
      executionOrdinal: typeof task.executionOrdinal === 'number' ? task.executionOrdinal : undefined,
      gateId: typeof task.gateId === 'string' ? task.gateId : 'unknown',
      status: 'pending',
      availableActions: Array.isArray(task.availableActions) ? task.availableActions as ReviewAction[] : [],
      requiredRole: typeof task.requiredRole === 'string' ? task.requiredRole : undefined,
      payload: isJsonObject(task.payload) ? task.payload : {},
      createdAt: typeof task.createdAt === 'string' ? task.createdAt : event.occurredAt,
      correlationId: event.correlationId,
      causationId: event.causationId,
    });
  }

  private projectReviewResolution(document: PersistentDatabaseDocument, event: PersistentEventRecord): void {
    const taskPayload = event.payload.task;
    const decisionPayload = event.payload.decision;
    if (!isJsonObject(taskPayload) || typeof taskPayload.id !== 'string') return;
    const task = document.reviewTasks.find((candidate) => candidate.id === taskPayload.id);
    if (!task) return;
    if (task.status !== 'pending' && task.status !== 'revision_requested') {
      throw new GraphKernelError('REVIEW_ALREADY_RESOLVED', `Review task ${task.id} is already resolved`);
    }
    task.status = typeof taskPayload.status === 'string' ? taskPayload.status as PersistentReviewTaskRecord['status'] : task.status;
    task.resolvedAt = typeof taskPayload.resolvedAt === 'string' ? taskPayload.resolvedAt : event.occurredAt;
    if (isJsonObject(decisionPayload)) {
      task.resolvedBy = typeof decisionPayload.reviewerId === 'string' ? decisionPayload.reviewerId : undefined;
      task.resolvedRole = typeof decisionPayload.reviewerRole === 'string' ? decisionPayload.reviewerRole : undefined;
    }
  }

  private projectCall(
    document: PersistentDatabaseDocument,
    run: PersistentGraphRunRecord,
    event: PersistentEventRecord,
  ): void {
    const callId = typeof event.payload.callId === 'string' ? event.payload.callId : event.id;
    const tokenUsage = typeof event.payload.tokenUsage === 'number' ? event.payload.tokenUsage : 0;
    const costMicros = numberCostToMicros(typeof event.payload.cost === 'number' ? event.payload.cost : undefined);
    const call: PersistentCallRecord = {
      tenantId: run.tenantId,
      profileId: run.profileId,
      graphRunId: run.graphRunId,
      graphId: run.graphId,
      graphVersion: run.graphVersion,
      nodeRunId: event.nodeRunId,
      callId,
      kind: event.type === 'model_call_completed' ? 'model' : 'tool',
      provider: typeof event.payload.provider === 'string' ? event.payload.provider : 'deterministic',
      tokenUsage,
      costMicros,
      currency: typeof event.payload.currency === 'string' ? event.payload.currency : 'USD',
      correlationId: event.correlationId,
      causationId: event.causationId,
      createdAt: event.occurredAt,
    };
    if (call.kind === 'model') document.modelCalls.push(call);
    else document.toolCalls.push(call);
  }

  private projectUsage(
    document: PersistentDatabaseDocument,
    run: PersistentGraphRunRecord,
    event: PersistentEventRecord,
  ): void {
    const tokens = typeof event.payload.tokenUsage === 'number' ? event.payload.tokenUsage : 0;
    const costMicros = numberCostToMicros(typeof event.payload.cost === 'number' ? event.payload.cost : undefined);
    if (tokens === 0 && costMicros === '0' && event.type === 'node_completed') return;
    document.usageRecords.push({
      tenantId: run.tenantId,
      profileId: run.profileId,
      graphRunId: run.graphRunId,
      graphId: run.graphId,
      graphVersion: run.graphVersion,
      nodeRunId: event.nodeRunId,
      tokens,
      costMicros,
      currency: typeof event.payload.currency === 'string' ? event.payload.currency : 'USD',
      reason: event.type === 'budget_warning'
        ? 'budget_warning'
        : event.type === 'budget_exceeded'
          ? 'budget_exceeded'
          : 'node_completed',
      createdAt: event.occurredAt,
    });
  }

  private saveCheckpointInDocument(document: PersistentDatabaseDocument, checkpoint: GraphCheckpoint): void {
    validateCheckpoint(checkpoint);
    const run = this.requireGraphRun(document, checkpoint.graphRunId);
    if (checkpoint.graphId !== run.graphId || checkpoint.state.schemaVersion !== run.graphVersion) {
      throw new GraphKernelError('CHECKPOINT_GRAPH_VERSION_MISMATCH', 'Checkpoint graph version is incompatible');
    }
    const record: PersistentCheckpointRecord = {
      ...cloneJson(checkpoint),
      tenantId: run.tenantId,
      profileId: run.profileId,
      graphVersion: run.graphVersion,
    };
    document.checkpoints.push(record);
    run.currentState = cloneJson(checkpoint.state);
    run.stateRevision = checkpoint.state.revision;
    run.updatedAt = checkpoint.createdAt;
  }

  private findGraphDefinition(
    document: PersistentDatabaseDocument,
    tenantId: string,
    graphId: string,
    graphVersion: string,
  ) {
    const definition = document.graphDefinitions.find((record) => (
      record.tenantId === tenantId &&
      record.graphId === graphId &&
      record.graphVersion === graphVersion
    ));
    if (!definition) {
      throw new GraphKernelError('GRAPH_DEFINITION_NOT_FOUND', `Graph definition ${graphId}@${graphVersion} was not registered`);
    }
    return definition;
  }

  private requireGraphRun(document: PersistentDatabaseDocument, graphRunId: string): PersistentGraphRunRecord {
    const run = document.graphRuns.find((candidate) => candidate.graphRunId === graphRunId);
    if (!run) throw new GraphKernelError('GRAPH_RUN_NOT_FOUND', `Graph run ${graphRunId} was not found`);
    return run;
  }
}

function validateCheckpoint(checkpoint: GraphCheckpoint): void {
  if (!checkpoint.id || !checkpoint.graphRunId || !checkpoint.graphId) {
    throw new GraphKernelError('CORRUPTED_CHECKPOINT', 'Checkpoint identity is invalid');
  }
  if (!checkpoint.state || !isJsonObject(checkpoint.state.data)) {
    throw new GraphKernelError('CORRUPTED_CHECKPOINT', 'Checkpoint state is invalid');
  }
}
