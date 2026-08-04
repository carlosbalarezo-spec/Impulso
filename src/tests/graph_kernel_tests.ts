import assert from 'assert/strict';
import {
  CapabilityRegistry,
  DeterministicFakeModelAdapter,
  DeterministicFakeToolAdapter,
  GraphExecutor,
  GraphKernelError,
  GraphValidationError,
  InMemoryCheckpointStore,
  InMemoryEventStore,
  NodeRegistry,
  applyStatePatch,
  compileGraph,
  createExecutionEvent,
  createGraphState,
  projectGraphRun,
  replayStateFromEvents,
  type ExecutionEvent,
  type GraphDefinition,
  type JsonObject,
  type JsonValue,
  type KernelValueSchema,
  type NodeExecutionContext,
} from '../lib/graph-kernel';

type TestCase = {
  name: string;
  run: () => void | Promise<void>;
};

const tests: TestCase[] = [];

function test(name: string, run: TestCase['run']): void {
  tests.push({ name, run });
}

const ANY_SCHEMA: KernelValueSchema = { kind: 'any' };
const STRING_SCHEMA: KernelValueSchema = { kind: 'string' };
const BOOL_SCHEMA: KernelValueSchema = { kind: 'boolean' };

const BASIC_STATE_SCHEMA: KernelValueSchema = {
  kind: 'object',
  properties: {
    flag: BOOL_SCHEMA,
    log: { kind: 'array', items: STRING_SCHEMA },
    result: STRING_SCHEMA,
  },
};

function fixedNow(): string {
  return '2026-08-04T00:00:00.000Z';
}

function deterministicIds(): (prefix: string) => string {
  let counter = 0;
  return (prefix) => `${prefix}-${counter += 1}`;
}

function basicGraph(overrides: Partial<GraphDefinition> = {}): GraphDefinition {
  return {
    id: 'neutral.linear',
    version: '1.0.0',
    purpose: 'Neutral graph kernel test fixture',
    inputSchema: ANY_SCHEMA,
    stateSchema: BASIC_STATE_SCHEMA,
    outputSchema: ANY_SCHEMA,
    entryNodeId: 'start',
    terminalNodeIds: ['finish'],
    nodes: [
      {
        id: 'start',
        kind: 'deterministic',
        purpose: 'Create a neutral output',
        allowedStateMutations: ['/result', '/log'],
      },
      {
        id: 'finish',
        kind: 'terminal',
        purpose: 'Finish run',
      },
    ],
    edges: [
      {
        id: 'start-to-finish',
        from: 'start',
        to: 'finish',
      },
    ],
    ...overrides,
  };
}

function makeExecutor(
  graph: GraphDefinition,
  handlers: NodeRegistry,
  stores = {
    events: new InMemoryEventStore(),
    checkpoints: new InMemoryCheckpointStore(),
  },
  capabilities?: CapabilityRegistry,
): GraphExecutor {
  return new GraphExecutor(compileGraph(graph, capabilities), handlers, stores);
}

function eventTypes(events: ExecutionEvent[]): string[] {
  return events.map((event) => event.type);
}

function outputObject(output: JsonValue | undefined): JsonObject {
  assert.ok(output && typeof output === 'object' && !Array.isArray(output));
  return output;
}

test('compiler rejects invalid graphs before runtime execution', () => {
  const graph = basicGraph({
    nodes: [
      { id: 'start', kind: 'deterministic', purpose: 'Start' },
      { id: 'start', kind: 'terminal', purpose: 'Duplicate' },
    ],
    edges: [
      { id: 'missing-target', from: 'start', to: 'absent' },
    ],
  });

  assert.throws(
    () => compileGraph(graph),
    (error: unknown) => error instanceof GraphValidationError &&
      error.issues.some((issue) => issue.includes('Duplicate node ID')) &&
      error.issues.some((issue) => issue.includes('unknown to node absent')),
  );
});

test('capability registry resolves policy decisions and blocks prohibited integrations', () => {
  const capabilities = new CapabilityRegistry();
  capabilities.register({
    id: 'safe.tool',
    kind: 'tool',
    purpose: 'Allowed deterministic tool',
    allowedNodeKinds: ['tool'],
    allowedTools: ['neutral-tool'],
    sideEffecting: true,
    requiresIdempotencyKey: true,
  });
  capabilities.register({
    id: 'blocked.model',
    kind: 'model',
    purpose: 'Blocked fake model',
    prohibited: true,
  });

  const allowed = capabilities.evaluateNode({
    id: 'tool-node',
    kind: 'tool',
    purpose: 'Uses allowed tool',
    capabilityId: 'safe.tool',
    idempotencyKeyPath: '/requestId',
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.code, 'CAPABILITY_ALLOWED');

  const missingIdempotency = capabilities.evaluateNode({
    id: 'tool-node',
    kind: 'tool',
    purpose: 'Missing idempotency key',
    capabilityId: 'safe.tool',
  });
  assert.equal(missingIdempotency.allowed, false);
  assert.equal(missingIdempotency.code, 'IDEMPOTENCY_REQUIRED');

  const graph = basicGraph({
    nodes: [
      {
        id: 'start',
        kind: 'model',
        purpose: 'Blocked capability',
        capabilityId: 'blocked.model',
      },
      { id: 'finish', kind: 'terminal', purpose: 'Finish run' },
    ],
  });
  assert.throws(() => compileGraph(graph, capabilities), GraphValidationError);
});

test('linear execution applies typed state patches and replays append-only events', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({
    output: { result: 'ok' },
    patches: [
      { op: 'replace', path: '/result', value: 'ok', expectedRevision: 0 },
      { op: 'append', path: '/log', value: 'start-complete', expectedRevision: 1 },
    ],
  }));

  const executor = makeExecutor(basicGraph(), handlers);
  const snapshot = await executor.start(
    { flag: true },
    {
      graphRunId: 'run-linear',
      initialState: { flag: true, log: [], result: 'pending' },
      now: fixedNow,
      id: deterministicIds(),
    },
  );

  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.state.data, { flag: true, log: ['start-complete'], result: 'ok' });
  assert.deepEqual(outputObject(snapshot.output), { result: 'ok' });
  assert.deepEqual(snapshot.events.map((event) => event.sequence), snapshot.events.map((_, index) => index + 1));
  assert.ok(eventTypes(snapshot.events).includes('state_patch_applied'));

  const initialState = createGraphState('1.0.0', { flag: true, log: [], result: 'pending' }, BASIC_STATE_SCHEMA);
  const replayed = replayStateFromEvents(initialState, snapshot.events, BASIC_STATE_SCHEMA);
  assert.deepEqual(replayed, snapshot.state);
});

test('state patches reject stale revisions and unauthorized paths', () => {
  const state = createGraphState('1.0.0', { flag: false, log: [], result: 'pending' }, BASIC_STATE_SCHEMA);
  assert.throws(
    () => applyStatePatch(
      state,
      { op: 'replace', path: '/result', value: 'late', expectedRevision: 7 },
      { allowedPaths: ['/result'], schema: BASIC_STATE_SCHEMA },
    ),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'STALE_STATE_PATCH',
  );
  assert.throws(
    () => applyStatePatch(
      state,
      { op: 'replace', path: '/flag', value: true },
      { allowedPaths: ['/result'], schema: BASIC_STATE_SCHEMA },
    ),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'STATE_MUTATION_NOT_ALLOWED',
  );
});

test('event store enforces deterministic event order and duplicate side-effect prevention', () => {
  const store = new InMemoryEventStore();
  const first = createExecutionEvent({
    graphRunId: 'run-events',
    graphId: 'neutral.events',
    type: 'graph_run_created',
    sequence: 1,
    occurredAt: fixedNow(),
  });
  store.append(first);

  assert.throws(
    () => store.append(createExecutionEvent({
      graphRunId: 'run-events',
      graphId: 'neutral.events',
      type: 'graph_run_started',
      sequence: 3,
      occurredAt: fixedNow(),
    })),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'EVENT_SEQUENCE_GAP',
  );

  assert.throws(() => store.append(first), (error: unknown) => (
    error instanceof GraphKernelError && error.code === 'DUPLICATE_EVENT'
  ));

  store.append(createExecutionEvent({
    graphRunId: 'run-events',
    graphId: 'neutral.events',
    type: 'side_effect_recorded',
    sequence: 2,
    occurredAt: fixedNow(),
    payload: { key: 'effect-1', description: 'Neutral effect' },
  }));

  assert.throws(
    () => store.append(createExecutionEvent({
      graphRunId: 'run-events',
      graphId: 'neutral.events',
      type: 'side_effect_recorded',
      sequence: 3,
      occurredAt: fixedNow(),
      payload: { key: 'effect-1', description: 'Duplicate effect' },
    })),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'DUPLICATE_SIDE_EFFECT',
  );
});

test('conditional routing selects the matching transition only', async () => {
  const graph = basicGraph({
    id: 'neutral.conditional',
    terminalNodeIds: ['yes-terminal', 'no-terminal'],
    nodes: [
      { id: 'decide', kind: 'deterministic', purpose: 'Select a branch' },
      { id: 'yes-terminal', kind: 'terminal', purpose: 'Yes terminal' },
      { id: 'no-terminal', kind: 'terminal', purpose: 'No terminal' },
    ],
    entryNodeId: 'decide',
    edges: [
      {
        id: 'yes-route',
        from: 'decide',
        to: 'yes-terminal',
        condition: { source: 'output', path: '/route', operator: 'equals', value: 'yes' },
      },
      {
        id: 'no-route',
        from: 'decide',
        to: 'no-terminal',
        condition: { source: 'output', path: '/route', operator: 'equals', value: 'no' },
      },
    ],
  });
  const handlers = new NodeRegistry();
  handlers.registerNode('decide', () => ({ output: { route: 'yes' } }));

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-conditional', now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.completedNodeIds, ['decide', 'yes-terminal']);
  assert.equal(snapshot.completedNodeIds.includes('no-terminal'), false);
});

test('parallel branches execute in deterministic edge order and converge through an all-join', async () => {
  const orderStateSchema: KernelValueSchema = {
    kind: 'object',
    properties: {
      order: { kind: 'array', items: STRING_SCHEMA },
    },
  };
  const graph: GraphDefinition = {
    id: 'neutral.parallel',
    version: '1.0.0',
    purpose: 'Neutral parallel and join fixture',
    inputSchema: ANY_SCHEMA,
    stateSchema: orderStateSchema,
    outputSchema: ANY_SCHEMA,
    entryNodeId: 'split',
    terminalNodeIds: ['finish'],
    nodes: [
      { id: 'split', kind: 'branch', purpose: 'Fan out branches' },
      { id: 'left', kind: 'deterministic', purpose: 'Left branch', allowedStateMutations: ['/order'] },
      { id: 'right', kind: 'deterministic', purpose: 'Right branch', allowedStateMutations: ['/order'] },
      {
        id: 'join',
        kind: 'join',
        purpose: 'Join branches',
        join: { waitFor: ['left', 'right'], strategy: 'all', onBranchFailure: 'fail_graph' },
      },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
    edges: [
      { id: 'right-first', from: 'split', to: 'right', order: 1 },
      { id: 'left-second', from: 'split', to: 'left', order: 2 },
      { id: 'left-join', from: 'left', to: 'join' },
      { id: 'right-join', from: 'right', to: 'join' },
      { id: 'join-finish', from: 'join', to: 'finish' },
    ],
  };
  const handlers = new NodeRegistry();
  handlers.registerNode('left', () => ({
    output: { branch: 'left' },
    patches: [{ op: 'append', path: '/order', value: 'left' }],
  }));
  handlers.registerNode('right', () => ({
    output: { branch: 'right' },
    patches: [{ op: 'append', path: '/order', value: 'right' }],
  }));
  handlers.registerNode('join', (context) => ({
    output: context.input,
  }));

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    {
      graphRunId: 'run-parallel',
      initialState: { order: [] },
      now: fixedNow,
      id: deterministicIds(),
    },
  );

  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.state.data.order, ['right', 'left']);
  const completed = snapshot.events.filter((event) => event.type === 'node_completed').map((event) => event.nodeId);
  assert.deepEqual(completed, ['split', 'right', 'left', 'join', 'finish']);
});

test('retry policy records deterministic backoff and stops at configured limits', async () => {
  const handlers = new NodeRegistry();
  let attempts = 0;
  handlers.registerNode('start', () => {
    attempts += 1;
    if (attempts < 2) {
      throw new GraphKernelError('TRANSIENT_TEST_FAILURE', 'Transient neutral failure', true);
    }
    return { output: { result: 'retried' } };
  });

  const graph = basicGraph({
    retryPolicy: { maxAttempts: 2, initialBackoffMs: 5, backoffMultiplier: 2, maxBackoffMs: 20 },
  });
  const snapshot = await makeExecutor(graph, handlers).start(
    { flag: true },
    { graphRunId: 'run-retry', initialState: { flag: true, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.equal(attempts, 2);
  const retry = snapshot.events.find((event) => event.type === 'node_retry_scheduled');
  assert.equal(retry?.payload.delayMs, 5);

  const failingHandlers = new NodeRegistry();
  failingHandlers.registerNode('start', () => {
    throw new GraphKernelError('ALWAYS_FAILS', 'Always fails', true);
  });
  const failed = await makeExecutor(graph, failingHandlers).start(
    { flag: true },
    { graphRunId: 'run-retry-limit', initialState: { flag: true, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.equal(failed.status, 'failed');
  assert.equal(failed.events.filter((event) => event.type === 'node_retry_scheduled').length, 2);
});

test('timeouts abort running nodes and propagate failure after retry budget is exhausted', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', async (context) => {
    await delay(20, context.signal);
    return { output: { result: 'too-late' } };
  });
  const graph = basicGraph({
    nodes: [
      {
        id: 'start',
        kind: 'deterministic',
        purpose: 'Timeout node',
        retryPolicy: { maxAttempts: 1, initialBackoffMs: 3 },
        timeoutPolicy: { timeoutMs: 1, onTimeout: 'retry' },
      },
      { id: 'finish', kind: 'terminal', purpose: 'Finish run' },
    ],
  });

  const snapshot = await makeExecutor(graph, handlers).start(
    { flag: true },
    { graphRunId: 'run-timeout', initialState: { flag: true, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(
    snapshot.events.filter((event) => event.type === 'node_failed' && event.payload.code === 'NODE_TIMEOUT').length,
    2,
  );
  assert.ok(eventTypes(snapshot.events).includes('graph_run_failed'));
});

test('human review supports revision, approval resumption, rejection, and cancellation', async () => {
  const graph: GraphDefinition = {
    id: 'neutral.review',
    version: '1.0.0',
    purpose: 'Neutral human review fixture',
    inputSchema: ANY_SCHEMA,
    stateSchema: BASIC_STATE_SCHEMA,
    outputSchema: ANY_SCHEMA,
    entryNodeId: 'prepare',
    terminalNodeIds: ['finish'],
    nodes: [
      { id: 'prepare', kind: 'deterministic', purpose: 'Prepare review' },
      {
        id: 'review',
        kind: 'human_review',
        purpose: 'Review neutral payload',
        reviewGateId: 'review-gate',
        requiredReviewRole: 'approver',
      },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
    edges: [
      { id: 'prepare-review', from: 'prepare', to: 'review' },
      { id: 'review-finish', from: 'review', to: 'finish' },
    ],
  };
  const handlers = new NodeRegistry();
  handlers.registerNode('prepare', () => ({ output: { candidate: 'neutral' } }));
  const stores = {
    events: new InMemoryEventStore(),
    checkpoints: new InMemoryCheckpointStore(),
  };
  const executor = makeExecutor(graph, handlers, stores);
  const suspended = await executor.start(
    {},
    { graphRunId: 'run-review', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.equal(suspended.status, 'suspended');
  const task = suspended.pendingReviews[0];
  assert.equal(task.requiredRole, 'approver');

  const revised = await executor.resolveReview(
    'run-review',
    task.id,
    { action: 'request_revision', reviewerId: 'user-1', reviewerRole: 'approver', notes: 'Needs revision' },
    { now: fixedNow, id: deterministicIds() },
  );
  assert.equal(revised.status, 'suspended');
  assert.equal(revised.pendingReviews[0].status, 'revision_requested');

  const approved = await executor.resolveReview(
    'run-review',
    task.id,
    { action: 'approve', reviewerId: 'user-1', reviewerRole: 'approver', notes: 'Approved' },
    { now: fixedNow, id: deterministicIds() },
  );
  assert.equal(approved.status, 'completed');
  assert.ok(eventTypes(approved.events).includes('graph_run_resumed'));

  const rejectionExecutor = makeExecutor(graph, handlers);
  const rejectStart = await rejectionExecutor.start(
    {},
    { graphRunId: 'run-review-reject', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  const rejected = await rejectionExecutor.resolveReview(
    'run-review-reject',
    rejectStart.pendingReviews[0].id,
    { action: 'reject', reviewerId: 'user-2', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds() },
  );
  assert.equal(rejected.status, 'failed');

  const cancelExecutor = makeExecutor(graph, handlers);
  const cancelStart = await cancelExecutor.start(
    {},
    { graphRunId: 'run-review-cancel', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  const cancelled = cancelExecutor.cancel('run-review-cancel', 'operator cancelled');
  assert.equal(cancelStart.status, 'suspended');
  assert.equal(cancelled.status, 'cancelled');
});

test('durable suspension can restore from checkpoint and continue in a new executor instance', async () => {
  const graph = basicGraph({
    id: 'neutral.restore',
    entryNodeId: 'review',
    terminalNodeIds: ['finish'],
    nodes: [
      {
        id: 'review',
        kind: 'human_review',
        purpose: 'Restore review',
        reviewGateId: 'restore-gate',
      },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
    edges: [
      { id: 'review-finish', from: 'review', to: 'finish' },
    ],
  });
  const stores = {
    events: new InMemoryEventStore(),
    checkpoints: new InMemoryCheckpointStore(),
  };
  const firstExecutor = makeExecutor(graph, new NodeRegistry(), stores);
  const suspended = await firstExecutor.start(
    { item: 'neutral' },
    { graphRunId: 'run-restore', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.equal(suspended.status, 'suspended');

  const secondExecutor = makeExecutor(graph, new NodeRegistry(), stores);
  const resumed = await secondExecutor.resolveReview(
    'run-restore',
    suspended.pendingReviews[0].id,
    { action: 'approve', reviewerId: 'reviewer-1' },
    { now: fixedNow, id: deterministicIds() },
  );

  assert.equal(resumed.status, 'completed');
  assert.ok(eventTypes(resumed.events).includes('checkpoint_restored'));
});

test('budgets emit warnings, enforce limits, and surface observability state', async () => {
  const graph = basicGraph({
    id: 'neutral.budget',
    budgetPolicy: { maxTokens: 10, warningRatio: 0.5, onExceeded: 'fail_graph' },
    nodes: [
      { id: 'first', kind: 'deterministic', purpose: 'Use partial budget' },
      { id: 'second', kind: 'deterministic', purpose: 'Exceed budget' },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
    edges: [
      { id: 'first-second', from: 'first', to: 'second' },
      { id: 'second-finish', from: 'second', to: 'finish' },
    ],
    entryNodeId: 'first',
  });
  const handlers = new NodeRegistry();
  handlers.registerNode('first', () => ({ output: { step: 1 }, tokenUsage: 6 }));
  handlers.registerNode('second', () => ({ output: { step: 2 }, tokenUsage: 5 }));

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-budget', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.ok(eventTypes(snapshot.events).includes('budget_warning'));
  assert.ok(eventTypes(snapshot.events).includes('budget_exceeded'));
  const projection = projectGraphRun(snapshot.events);
  assert.equal(projection.status, 'failed');
  assert.deepEqual(projection.budget.warnings, ['tokens']);
  assert.equal(projection.budget.exceeded, true);
});

test('side-effect keys and fake tool idempotency prevent duplicate external work', async () => {
  const tool = new DeterministicFakeToolAdapter();
  tool.register('neutral-tool', { output: { stored: true }, cost: 1 });
  const handlers = new NodeRegistry();
  handlers.registerNode('start', async (context: NodeExecutionContext) => {
    const first = await tool.execute({ toolId: 'neutral-tool', idempotencyKey: 'effect-1' });
    const second = await tool.execute({ toolId: 'neutral-tool', idempotencyKey: 'effect-1' });
    context.recordToolCall('tool-call-1', { output: first.output });
    context.recordToolCall('tool-call-2', { output: second.output });
    return {
      output: { result: 'stored' },
      cost: first.cost,
      sideEffects: [
        { key: 'effect-1', description: 'Neutral side effect', payload: first.output },
        { key: 'effect-1', description: 'Duplicate neutral side effect', payload: second.output },
      ],
    };
  });

  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-idempotency', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.equal(tool.callCount('neutral-tool'), 1);
  assert.equal(snapshot.events.filter((event) => event.type === 'side_effect_recorded').length, 1);
  assert.equal(
    snapshot.events.some((event) => (
      event.type === 'policy_decision' &&
      event.payload.code === 'DUPLICATE_SIDE_EFFECT_PREVENTED'
    )),
    true,
  );
});

test('deterministic fake model adapter and tracing events are projected for observability', async () => {
  const capabilities = new CapabilityRegistry();
  capabilities.register({
    id: 'neutral.model',
    kind: 'model',
    purpose: 'Neutral fake model',
    allowedNodeKinds: ['model'],
  });
  const model = new DeterministicFakeModelAdapter({
    classify: { output: { label: 'ok' }, tokenUsage: 4 },
  });
  const handlers = new NodeRegistry();
  handlers.registerNode('start', async (context) => {
    context.recordTrace('before-model', { phase: 'start' });
    const response = await model.complete({ prompt: 'classify', input: outputObject(context.input) }, context.signal);
    context.recordModelCall('model-call-1', { prompt: 'classify', tokenUsage: response.tokenUsage });
    return {
      output: response.output,
      tokenUsage: response.tokenUsage,
      trace: { phase: 'after-model' },
    };
  });
  const graph = basicGraph({
    nodes: [
      {
        id: 'start',
        kind: 'model',
        purpose: 'Use fake model',
        capabilityId: 'neutral.model',
      },
      { id: 'finish', kind: 'terminal', purpose: 'Finish run' },
    ],
  });

  const snapshot = await makeExecutor(graph, handlers, undefined, capabilities).start(
    {},
    { graphRunId: 'run-observe', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  const projection = projectGraphRun(snapshot.events);

  assert.equal(snapshot.status, 'completed');
  assert.equal(model.attempts('classify'), 1);
  assert.equal(projection.traces.length, 2);
  assert.equal(projection.policyDecisions.some((decision) => decision.code === 'CAPABILITY_ALLOWED'), true);
  assert.ok(eventTypes(snapshot.events).includes('model_call_completed'));
});

async function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timeout);
        reject(new GraphKernelError('ABORTED_IN_TEST', 'Test delay aborted'));
      },
      { once: true },
    );
  });
}

async function main(): Promise<void> {
  let passed = 0;
  let failed = 0;

  for (const current of tests) {
    try {
      await current.run();
      passed += 1;
      console.log(`[PASS] ${current.name}`);
    } catch (error) {
      failed += 1;
      console.error(`[FAIL] ${current.name}`);
      if (error instanceof Error) {
        console.error(error.stack ?? error.message);
      } else {
        console.error(error);
      }
    }
  }

  console.log(`Graph kernel tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
