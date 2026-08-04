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
  type GraphCheckpoint,
  type GraphDefinition,
  type GraphRunSnapshot,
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

function expectGraphIssue(graph: unknown, expected: string): void {
  assert.throws(
    () => compileGraph(graph as GraphDefinition),
    (error: unknown) => error instanceof GraphValidationError &&
      error.issues.some((issue) => issue.includes(expected)),
  );
}

function expectKernelError(fn: () => unknown | Promise<unknown>, code: string): Promise<void> | void {
  try {
    const result = fn();
    if (result instanceof Promise) {
      return assert.rejects(result, (error: unknown) => error instanceof GraphKernelError && error.code === code);
    }
  } catch (error) {
    assert.ok(error instanceof GraphKernelError, `Expected GraphKernelError ${code}`);
    assert.equal(error.code, code);
    return;
  }
  assert.fail(`Expected GraphKernelError ${code}`);
}

function runEvent(snapshot: GraphRunSnapshot, type: string): ExecutionEvent {
  const event = snapshot.events.find((candidate) => candidate.type === type);
  assert.ok(event, `Missing event type ${type}`);
  return event;
}

function reviewGraph(): GraphDefinition {
  return {
    id: 'neutral.review.contract',
    version: '1.0.0',
    purpose: 'Neutral review contract fixture',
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
}

function logicalFanOutGraph(overrides: Partial<GraphDefinition> = {}): GraphDefinition {
  const orderStateSchema: KernelValueSchema = {
    kind: 'object',
    properties: {
      order: { kind: 'array', items: STRING_SCHEMA },
    },
  };
  return {
    id: 'neutral.logical-fanout',
    version: '1.0.0',
    purpose: 'Neutral deterministic logical fan-out fixture',
    inputSchema: ANY_SCHEMA,
    stateSchema: orderStateSchema,
    outputSchema: ANY_SCHEMA,
    entryNodeId: 'split',
    terminalNodeIds: ['finish'],
    nodes: [
      { id: 'split', kind: 'branch', purpose: 'Fan out branches' },
      { id: 'left', kind: 'deterministic', purpose: 'Left branch' },
      { id: 'right', kind: 'deterministic', purpose: 'Right branch' },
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
    ...overrides,
  };
}

async function startReviewRun(graphRunId: string, stores?: {
  events: InMemoryEventStore;
  checkpoints: InMemoryCheckpointStore;
}): Promise<{ executor: GraphExecutor; snapshot: GraphRunSnapshot }> {
  const handlers = new NodeRegistry();
  handlers.registerNode('prepare', () => ({ output: { candidate: 'neutral' } }));
  const executor = makeExecutor(reviewGraph(), handlers, stores);
  const ids = deterministicIds();
  const snapshot = await executor.start(
    {},
    {
      graphRunId,
      initialState: { flag: false, log: [], result: 'pending' },
      now: fixedNow,
      id: (prefix) => `${graphRunId}-${ids(prefix)}`,
    },
  );
  return { executor, snapshot };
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

test('compiler validation: missing entry node field is rejected', () => {
  const graph = basicGraph() as unknown as Record<string, unknown>;
  delete graph.entryNodeId;
  expectGraphIssue(graph, 'entryNodeId must be a non-empty string');
});

test('compiler validation: unknown entry node is rejected', () => {
  expectGraphIssue(basicGraph({ entryNodeId: 'missing-entry' }), 'Entry node does not exist');
});

test('compiler validation: missing terminal node list is rejected', () => {
  const graph = basicGraph() as unknown as Record<string, unknown>;
  delete graph.terminalNodeIds;
  expectGraphIssue(graph, 'terminalNodeIds must be an array');
});

test('compiler validation: unknown terminal node is rejected', () => {
  expectGraphIssue(basicGraph({ terminalNodeIds: ['missing-terminal'] }), 'Terminal node does not exist');
});

test('compiler validation: unreachable node is rejected', () => {
  expectGraphIssue(
    basicGraph({
      nodes: [
        ...basicGraph().nodes,
        { id: 'orphan', kind: 'deterministic', purpose: 'Unreachable neutral node' },
      ],
    }),
    'Node orphan is not reachable from entry',
  );
});

test('compiler validation: illegal cycle is rejected', () => {
  expectGraphIssue(
    basicGraph({
      nodes: [
        { id: 'start', kind: 'deterministic', purpose: 'Start' },
        { id: 'middle', kind: 'deterministic', purpose: 'Middle' },
        { id: 'finish', kind: 'terminal', purpose: 'Finish' },
      ],
      edges: [
        { id: 'start-middle', from: 'start', to: 'middle' },
        { id: 'middle-start', from: 'middle', to: 'start' },
        { id: 'middle-finish', from: 'middle', to: 'finish' },
      ],
    }),
    'Graph contains a cycle',
  );
});

test('compiler validation: explicitly allowed cycle compiles', () => {
  const compiled = compileGraph(basicGraph({
    allowCycles: true,
    nodes: [
      { id: 'start', kind: 'deterministic', purpose: 'Start' },
      { id: 'middle', kind: 'deterministic', purpose: 'Middle' },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
    edges: [
      { id: 'start-middle', from: 'start', to: 'middle' },
      { id: 'middle-start', from: 'middle', to: 'start' },
      { id: 'middle-finish', from: 'middle', to: 'finish' },
    ],
  }));
  assert.equal(compiled.definition.allowCycles, true);
});

test('compiler validation: invalid join configuration is rejected', () => {
  expectGraphIssue(
    basicGraph({
      nodes: [
        { id: 'start', kind: 'branch', purpose: 'Split' },
        { id: 'join', kind: 'join', purpose: 'Invalid join' },
        { id: 'finish', kind: 'terminal', purpose: 'Finish' },
      ],
      edges: [
        { id: 'start-join', from: 'start', to: 'join' },
        { id: 'join-finish', from: 'join', to: 'finish' },
      ],
    }),
    'Join node join requires a join policy',
  );
});

test('compiler validation: incompatible node input/output schemas are rejected', () => {
  expectGraphIssue(
    basicGraph({
      nodes: [
        {
          id: 'start',
          kind: 'deterministic',
          purpose: 'Produces string',
          outputSchema: STRING_SCHEMA,
        },
        {
          id: 'finish',
          kind: 'terminal',
          purpose: 'Requires number',
          inputSchema: { kind: 'number' },
        },
      ],
    }),
    'Schema mismatch on edge start-to-finish',
  );
});

test('compiler validation: invalid retry policy is rejected', () => {
  expectGraphIssue(
    {
      ...basicGraph(),
      retryPolicy: { maxAttempts: -1, initialBackoffMs: 0 },
    },
    'retryPolicy.maxAttempts must be a non-negative integer',
  );
});

test('compiler validation: invalid timeout policy is rejected', () => {
  expectGraphIssue(
    {
      ...basicGraph(),
      timeoutPolicy: { timeoutMs: -1, onTimeout: 'fail_graph' },
    },
    'timeoutPolicy.timeoutMs must be non-negative',
  );
});

test('compiler validation: duplicate edge identifier is rejected', () => {
  expectGraphIssue(
    basicGraph({
      nodes: [
        { id: 'start', kind: 'deterministic', purpose: 'Start' },
        { id: 'middle', kind: 'deterministic', purpose: 'Middle' },
        { id: 'finish', kind: 'terminal', purpose: 'Finish' },
      ],
      edges: [
        { id: 'duplicate-edge', from: 'start', to: 'middle' },
        { id: 'duplicate-edge', from: 'middle', to: 'finish' },
      ],
    }),
    'Duplicate edge ID',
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

test('state validation: invalid initial state is rejected', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'unused' } }));
  await expectKernelError(
    () => makeExecutor(basicGraph(), handlers).start(
      {},
      {
        graphRunId: 'run-invalid-initial-state',
        initialState: { flag: true, log: [], result: 42 },
        now: fixedNow,
        id: deterministicIds(),
      },
    ),
    'VALUE_SCHEMA_VALIDATION_FAILED',
  );
});

test('state validation: invalid patch value type is rejected', () => {
  const state = createGraphState('1.0.0', { flag: false, log: [], result: 'pending' }, BASIC_STATE_SCHEMA);
  assert.throws(
    () => applyStatePatch(
      state,
      { op: 'replace', path: '/result', value: 7 },
      { allowedPaths: ['/result'], schema: BASIC_STATE_SCHEMA },
    ),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'VALUE_SCHEMA_VALIDATION_FAILED',
  );
});

test('state validation: invalid append target is rejected', () => {
  const state = createGraphState('1.0.0', { flag: false, log: [], result: 'pending' }, BASIC_STATE_SCHEMA);
  assert.throws(
    () => applyStatePatch(
      state,
      { op: 'append', path: '/result', value: 'not-an-array-append' },
      { allowedPaths: ['/result'], schema: BASIC_STATE_SCHEMA },
    ),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'INVALID_STATE_PATCH',
  );
});

test('state validation: schema-version mismatch is rejected', () => {
  const state = createGraphState('1.0.0', { flag: false, log: [], result: 'pending' }, BASIC_STATE_SCHEMA);
  assert.throws(
    () => applyStatePatch(
      state,
      { op: 'replace', path: '/result', value: 'ok' },
      { allowedPaths: ['/result'], schema: BASIC_STATE_SCHEMA, schemaVersion: '2.0.0' },
    ),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'STATE_SCHEMA_VERSION_MISMATCH',
  );
});

test('state validation: longer patch sequence reconstructs deterministically', () => {
  const initialState = createGraphState('1.0.0', { flag: false, log: [], result: 'pending' }, BASIC_STATE_SCHEMA);
  const events = [
    createExecutionEvent({
      graphRunId: 'run-replay-long',
      graphId: 'neutral.replay',
      type: 'state_patch_applied',
      sequence: 1,
      occurredAt: fixedNow(),
      payload: { patch: { op: 'replace', path: '/result', value: 'one', expectedRevision: 0 } },
    }),
    createExecutionEvent({
      graphRunId: 'run-replay-long',
      graphId: 'neutral.replay',
      type: 'state_patch_applied',
      sequence: 2,
      occurredAt: fixedNow(),
      payload: { patch: { op: 'append', path: '/log', value: 'two', expectedRevision: 1 } },
    }),
    createExecutionEvent({
      graphRunId: 'run-replay-long',
      graphId: 'neutral.replay',
      type: 'state_patch_applied',
      sequence: 3,
      occurredAt: fixedNow(),
      payload: { patch: { op: 'append', path: '/log', value: 'three', expectedRevision: 2 } },
    }),
    createExecutionEvent({
      graphRunId: 'run-replay-long',
      graphId: 'neutral.replay',
      type: 'state_patch_applied',
      sequence: 4,
      occurredAt: fixedNow(),
      payload: { patch: { op: 'replace', path: '/flag', value: true, expectedRevision: 3 } },
    }),
  ];
  const replayed = replayStateFromEvents(initialState, events, BASIC_STATE_SCHEMA);
  assert.deepEqual(replayed.data, { flag: true, log: ['two', 'three'], result: 'one' });
  assert.equal(replayed.revision, 4);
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

test('events and replay: sequence numbers are contiguous', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' } }));
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-event-sequences', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.deepEqual(snapshot.events.map((event) => event.sequence), snapshot.events.map((_, index) => index + 1));
});

test('events and replay: causation IDs connect events after the first event', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' } }));
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-causation', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.events[0].causationId, undefined);
  for (let index = 1; index < snapshot.events.length; index += 1) {
    assert.equal(snapshot.events[index].causationId, snapshot.events[index - 1].id);
  }
});

test('events and replay: correlation IDs are stable for a run', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' } }));
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-correlation', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.deepEqual([...new Set(snapshot.events.map((event) => event.correlationId))], ['run-correlation']);
});

test('events and replay: duplicate completion is rejected', () => {
  const store = new InMemoryEventStore();
  store.append(createExecutionEvent({
    graphRunId: 'run-duplicate-completion',
    graphId: 'neutral.events',
    type: 'node_completed',
    sequence: 1,
    occurredAt: fixedNow(),
    nodeId: 'node-a',
    payload: { output: {} },
  }));

  assert.throws(
    () => store.append(createExecutionEvent({
      graphRunId: 'run-duplicate-completion',
      graphId: 'neutral.events',
      type: 'node_completed',
      sequence: 2,
      occurredAt: fixedNow(),
      nodeId: 'node-a',
      payload: { output: {} },
    })),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'DUPLICATE_COMPLETION',
  );
});

test('events and replay: invalid replay ordering is rejected', () => {
  const initialState = createGraphState('1.0.0', { flag: false, log: [], result: 'pending' }, BASIC_STATE_SCHEMA);
  const first = createExecutionEvent({
    graphRunId: 'run-replay-invalid-order',
    graphId: 'neutral.replay',
    type: 'state_patch_applied',
    sequence: 1,
    occurredAt: fixedNow(),
    payload: { patch: { op: 'replace', path: '/result', value: 'first', expectedRevision: 0 } },
  });
  const second = createExecutionEvent({
    graphRunId: 'run-replay-invalid-order',
    graphId: 'neutral.replay',
    type: 'state_patch_applied',
    sequence: 2,
    occurredAt: fixedNow(),
    payload: { patch: { op: 'replace', path: '/result', value: 'second', expectedRevision: 1 } },
  });

  assert.throws(
    () => replayStateFromEvents(initialState, [second, first], BASIC_STATE_SCHEMA),
    (error: unknown) => error instanceof GraphKernelError && error.code === 'REPLAY_ORDER_INVALID',
  );
});

test('events and replay: complete history reconstructs state', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({
    output: { result: 'done' },
    patches: [
      { op: 'replace', path: '/result', value: 'done', expectedRevision: 0 },
      { op: 'append', path: '/log', value: 'history', expectedRevision: 1 },
    ],
  }));

  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-replay-history', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  const replayed = replayStateFromEvents(
    createGraphState('1.0.0', { flag: false, log: [], result: 'pending' }, BASIC_STATE_SCHEMA),
    snapshot.events,
    BASIC_STATE_SCHEMA,
  );
  assert.deepEqual(replayed, snapshot.state);
});

test('events and replay: checkpoint plus subsequent events reconstructs state', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({
    output: { result: 'done' },
    patches: [
      { op: 'replace', path: '/result', value: 'mid', expectedRevision: 0 },
      { op: 'append', path: '/log', value: 'after-checkpoint', expectedRevision: 1 },
    ],
  }));
  const executor = makeExecutor(basicGraph(), handlers);
  const snapshot = await executor.start(
    {},
    { graphRunId: 'run-replay-checkpoint', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  const checkpointEvent = snapshot.events.find((event) => (
    event.type === 'state_patch_applied' &&
    outputObject(event.payload.patch).path === '/result'
  ));
  assert.ok(checkpointEvent);
  const checkpointState = replayStateFromEvents(
    createGraphState('1.0.0', { flag: false, log: [], result: 'pending' }, BASIC_STATE_SCHEMA),
    snapshot.events.slice(0, checkpointEvent.sequence),
    BASIC_STATE_SCHEMA,
  );
  const subsequentEvents = snapshot.events.filter((event) => event.sequence > checkpointEvent.sequence);
  const replayed = replayStateFromEvents(checkpointState, subsequentEvents, BASIC_STATE_SCHEMA);
  assert.deepEqual(replayed, snapshot.state);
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

test('conditional routing: true branch is selected', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('decide', () => ({ output: { flag: true } }));
  const graph = basicGraph({
    id: 'neutral.route.true',
    entryNodeId: 'decide',
    terminalNodeIds: ['true-terminal', 'false-terminal'],
    nodes: [
      { id: 'decide', kind: 'deterministic', purpose: 'Route true' },
      { id: 'true-terminal', kind: 'terminal', purpose: 'True terminal' },
      { id: 'false-terminal', kind: 'terminal', purpose: 'False terminal' },
    ],
    edges: [
      {
        id: 'to-true',
        from: 'decide',
        to: 'true-terminal',
        condition: { source: 'output', path: '/flag', operator: 'truthy' },
      },
      {
        id: 'to-false',
        from: 'decide',
        to: 'false-terminal',
        condition: { source: 'output', path: '/flag', operator: 'falsy' },
      },
    ],
  });

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-route-true', now: fixedNow, id: deterministicIds() },
  );
  assert.deepEqual(snapshot.completedNodeIds, ['decide', 'true-terminal']);
});

test('conditional routing: false branch is selected', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('decide', () => ({ output: { flag: false } }));
  const graph = basicGraph({
    id: 'neutral.route.false',
    entryNodeId: 'decide',
    terminalNodeIds: ['true-terminal', 'false-terminal'],
    nodes: [
      { id: 'decide', kind: 'deterministic', purpose: 'Route false' },
      { id: 'true-terminal', kind: 'terminal', purpose: 'True terminal' },
      { id: 'false-terminal', kind: 'terminal', purpose: 'False terminal' },
    ],
    edges: [
      {
        id: 'to-true',
        from: 'decide',
        to: 'true-terminal',
        condition: { source: 'output', path: '/flag', operator: 'truthy' },
      },
      {
        id: 'to-false',
        from: 'decide',
        to: 'false-terminal',
        condition: { source: 'output', path: '/flag', operator: 'falsy' },
      },
    ],
  });

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-route-false', now: fixedNow, id: deterministicIds() },
  );
  assert.deepEqual(snapshot.completedNodeIds, ['decide', 'false-terminal']);
});

test('conditional routing: no matching edge fails the graph', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('decide', () => ({ output: { route: 'missing' } }));
  const graph = basicGraph({
    id: 'neutral.route.none',
    entryNodeId: 'decide',
    terminalNodeIds: ['finish'],
    nodes: [
      { id: 'decide', kind: 'deterministic', purpose: 'No route' },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
    edges: [
      {
        id: 'to-finish',
        from: 'decide',
        to: 'finish',
        condition: { source: 'output', path: '/route', operator: 'equals', value: 'finish' },
      },
    ],
  });

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-route-none', now: fixedNow, id: deterministicIds() },
  );
  assert.equal(snapshot.status, 'failed');
  assert.equal(runEvent(snapshot, 'graph_run_failed').payload.code, 'route_not_found');
});

test('conditional routing: multiple matching edges fail when node is not a branch', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('decide', () => ({ output: { route: 'both' } }));
  const graph = basicGraph({
    id: 'neutral.route.ambiguous',
    entryNodeId: 'decide',
    terminalNodeIds: ['left-terminal', 'right-terminal'],
    nodes: [
      { id: 'decide', kind: 'deterministic', purpose: 'Ambiguous route' },
      { id: 'left-terminal', kind: 'terminal', purpose: 'Left terminal' },
      { id: 'right-terminal', kind: 'terminal', purpose: 'Right terminal' },
    ],
    edges: [
      { id: 'left-route', from: 'decide', to: 'left-terminal' },
      { id: 'right-route', from: 'decide', to: 'right-terminal' },
    ],
  });

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-route-ambiguous', now: fixedNow, id: deterministicIds() },
  );
  assert.equal(snapshot.status, 'failed');
  assert.equal(runEvent(snapshot, 'graph_run_failed').payload.code, 'multiple_matching_edges');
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

test('branching and joins: successful all-join completes', async () => {
  const graph = logicalFanOutGraph();
  const handlers = new NodeRegistry();
  handlers.registerNode('left', () => ({ output: { branch: 'left' } }));
  handlers.registerNode('right', () => ({ output: { branch: 'right' } }));
  handlers.registerNode('join', (context) => ({ output: context.input }));

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-join-success', initialState: { order: [] }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.completedNodeIds, ['finish', 'join', 'left', 'right', 'split']);
});

test('branching and joins: branch failure with fail_graph fails the graph', async () => {
  const graph = logicalFanOutGraph();
  const handlers = new NodeRegistry();
  handlers.registerNode('left', () => {
    throw new GraphKernelError('LEFT_FAILED', 'Left branch failed');
  });
  handlers.registerNode('right', () => ({ output: { branch: 'right' } }));
  handlers.registerNode('join', (context) => ({ output: context.input }));

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-join-fail', initialState: { order: [] }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(runEvent(snapshot, 'graph_run_failed').payload.code, 'LEFT_FAILED');
});

test('branching and joins: branch failure can continue when policy allows an alternative', async () => {
  const graph = logicalFanOutGraph({
    nodes: [
      { id: 'split', kind: 'branch', purpose: 'Fan out branches' },
      { id: 'left', kind: 'deterministic', purpose: 'Left branch', failureBehavior: 'continue' },
      { id: 'right', kind: 'deterministic', purpose: 'Right branch' },
      {
        id: 'join',
        kind: 'join',
        purpose: 'Join branches',
        join: { waitFor: ['left', 'right'], strategy: 'all', onBranchFailure: 'continue' },
      },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
  });
  const handlers = new NodeRegistry();
  handlers.registerNode('left', () => {
    throw new GraphKernelError('LEFT_FAILED_CONTINUE', 'Left branch failed but may continue');
  });
  handlers.registerNode('right', () => ({ output: { branch: 'right' } }));
  handlers.registerNode('join', (context) => ({ output: context.input }));

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-join-continue', initialState: { order: [] }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  const joinCompleted = snapshot.events.find((event) => event.type === 'node_completed' && event.nodeId === 'join');
  assert.ok(joinCompleted);
  const branches = outputObject(joinCompleted.payload.output).branches;
  assert.ok(Array.isArray(branches));
  assert.deepEqual(branches.map((branch) => outputObject(branch).fromNodeId), ['right', 'left']);
});

test('branching and joins: join input is deterministic by edge order', async () => {
  const graph = logicalFanOutGraph();
  const handlers = new NodeRegistry();
  handlers.registerNode('left', () => ({ output: { branch: 'left' } }));
  handlers.registerNode('right', () => ({ output: { branch: 'right' } }));
  handlers.registerNode('join', (context) => ({ output: context.input }));

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-join-order', initialState: { order: [] }, now: fixedNow, id: deterministicIds() },
  );

  const joinCompleted = snapshot.events.find((event) => event.type === 'node_completed' && event.nodeId === 'join');
  assert.ok(joinCompleted);
  const branches = outputObject(joinCompleted.payload.output).branches;
  assert.ok(Array.isArray(branches));
  assert.deepEqual(branches.map((branch) => outputObject(branch).fromNodeId), ['right', 'left']);
});

test('branching and joins: logical fan-out is deterministic and not concurrent execution', async () => {
  const graph = logicalFanOutGraph();
  const handlers = new NodeRegistry();
  const timeline: string[] = [];
  let active = 0;
  let maxActive = 0;

  const branchHandler = (name: string) => async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    timeline.push(`${name}:start`);
    await delay(2);
    timeline.push(`${name}:end`);
    active -= 1;
    return { output: { branch: name } };
  };

  handlers.registerNode('left', branchHandler('left'));
  handlers.registerNode('right', branchHandler('right'));
  handlers.registerNode('join', (context) => ({ output: context.input }));

  const snapshot = await makeExecutor(graph, handlers).start(
    {},
    { graphRunId: 'run-logical-fanout', initialState: { order: [] }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.equal(maxActive, 1);
  assert.deepEqual(timeline, ['right:start', 'right:end', 'left:start', 'left:end']);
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

test('retries: maxAttempts means retries after the initial attempt', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', () => {
    invocations += 1;
    throw new GraphKernelError('ALWAYS_RETRYABLE', 'Always retryable', true);
  });

  const snapshot = await makeExecutor(
    basicGraph({ retryPolicy: { maxAttempts: 2, initialBackoffMs: 1 } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-retry-max-definition', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(invocations, 3);
  assert.equal(snapshot.events.filter((event) => event.type === 'node_retry_scheduled').length, 2);
});

test('retries: exact handler invocation count is enforced', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', () => {
    invocations += 1;
    if (invocations < 3) {
      throw new GraphKernelError('TRANSIENT', 'Transient', true);
    }
    return { output: { result: 'ok' } };
  });

  const snapshot = await makeExecutor(
    basicGraph({ retryPolicy: { maxAttempts: 4, initialBackoffMs: 1 } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-retry-count', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.equal(invocations, 3);
});

test('retries: backoff sequence is deterministic', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => {
    throw new GraphKernelError('RETRYABLE_BACKOFF', 'Retryable', true);
  });

  const snapshot = await makeExecutor(
    basicGraph({ retryPolicy: { maxAttempts: 3, initialBackoffMs: 5, backoffMultiplier: 2, maxBackoffMs: 12 } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-retry-backoff', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.deepEqual(
    snapshot.events
      .filter((event) => event.type === 'node_retry_scheduled')
      .map((event) => event.payload.delayMs),
    [5, 10, 12],
  );
});

test('retries: non-retryable error does not retry', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', () => {
    invocations += 1;
    throw new GraphKernelError('NON_RETRYABLE', 'Non-retryable', false);
  });

  const snapshot = await makeExecutor(
    basicGraph({ retryPolicy: { maxAttempts: 5, initialBackoffMs: 1 } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-non-retryable', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(invocations, 1);
  assert.equal(snapshot.events.some((event) => event.type === 'node_retry_scheduled'), false);
});

test('retries: retry exhaustion fails the graph', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', () => {
    invocations += 1;
    throw new GraphKernelError('EXHAUSTED', 'Retry exhausted', true);
  });

  const snapshot = await makeExecutor(
    basicGraph({ retryPolicy: { maxAttempts: 1, initialBackoffMs: 1 } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-retry-exhaustion', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(invocations, 2);
  assert.equal(runEvent(snapshot, 'graph_run_failed').payload.code, 'EXHAUSTED');
});

test('retries: node-level policy overrides graph-level policy', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', () => {
    invocations += 1;
    throw new GraphKernelError('NODE_POLICY_FAILURE', 'Node policy failure', true);
  });

  const snapshot = await makeExecutor(
    basicGraph({
      retryPolicy: { maxAttempts: 5, initialBackoffMs: 1 },
      nodes: [
        {
          id: 'start',
          kind: 'deterministic',
          purpose: 'Node override',
          retryPolicy: { maxAttempts: 0, initialBackoffMs: 1 },
        },
        { id: 'finish', kind: 'terminal', purpose: 'Finish' },
      ],
    }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-retry-node-override', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(invocations, 1);
  assert.equal(snapshot.events.some((event) => event.type === 'node_retry_scheduled'), false);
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

test('timeouts and cancellation: timeout with fail policy does not retry', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', async (context) => {
    invocations += 1;
    await delay(20, context.signal);
    return { output: { result: 'too-late' } };
  });

  const snapshot = await makeExecutor(
    basicGraph({
      retryPolicy: { maxAttempts: 5, initialBackoffMs: 1 },
      timeoutPolicy: { timeoutMs: 1, onTimeout: 'fail_graph' },
    }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-timeout-fail', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(invocations, 1);
  assert.equal(runEvent(snapshot, 'graph_run_failed').payload.code, 'NODE_TIMEOUT');
});

test('timeouts and cancellation: timeout with retry policy retries before failure', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', async (context) => {
    invocations += 1;
    await delay(20, context.signal);
    return { output: { result: 'too-late' } };
  });

  const snapshot = await makeExecutor(
    basicGraph({
      retryPolicy: { maxAttempts: 1, initialBackoffMs: 1 },
      timeoutPolicy: { timeoutMs: 1, onTimeout: 'retry' },
    }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-timeout-retry', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(invocations, 2);
  assert.equal(snapshot.events.filter((event) => event.type === 'node_retry_scheduled').length, 1);
});

test('timeouts and cancellation: cancellation while a node is actively executing aborts the signal', async () => {
  const handlers = new NodeRegistry();
  let started: () => void = () => undefined;
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  let sawAbort = false;
  handlers.registerNode('start', async (context) => {
    started();
    return await new Promise<never>((_resolve, reject) => {
      context.signal.addEventListener(
        'abort',
        () => {
          sawAbort = true;
          reject(new GraphKernelError('CANCELLED_BY_TEST', 'Cancelled by test'));
        },
        { once: true },
      );
    });
  });
  const executor = makeExecutor(basicGraph(), handlers);
  const startPromise = executor.start(
    {},
    { graphRunId: 'run-active-cancel', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  await startedPromise;

  const cancelled = executor.cancel('run-active-cancel', 'test cancellation', { now: fixedNow, id: deterministicIds() });
  const finalSnapshot = await startPromise;

  assert.equal(cancelled.status, 'cancelled');
  assert.equal(finalSnapshot.status, 'cancelled');
  assert.equal(sawAbort, true);
  assert.equal(finalSnapshot.events.some((event) => event.type === 'node_completed' && event.nodeId === 'start'), false);
});

test('timeouts and cancellation: AbortSignal propagation reaches handlers', async () => {
  const handlers = new NodeRegistry();
  let capturedSignal: AbortSignal | undefined;
  handlers.registerNode('start', (context) => {
    capturedSignal = context.signal;
    return { output: { result: 'ok' } };
  });

  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-signal-propagation', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.ok(capturedSignal);
  assert.equal(capturedSignal.aborted, false);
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

test('human review: authorized approval completes the run', async () => {
  const { executor, snapshot } = await startReviewRun('run-review-authorized');
  const approved = await executor.resolveReview(
    'run-review-authorized',
    snapshot.pendingReviews[0].id,
    { action: 'approve', reviewerId: 'approver-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds() },
  );

  assert.equal(approved.status, 'completed');
});

test('human review: unauthorized reviewer role is rejected', async () => {
  const { executor, snapshot } = await startReviewRun('run-review-unauthorized');
  await expectKernelError(
    () => executor.resolveReview(
      'run-review-unauthorized',
      snapshot.pendingReviews[0].id,
      { action: 'approve', reviewerId: 'viewer-1', reviewerRole: 'viewer' },
      { now: fixedNow, id: deterministicIds() },
    ),
    'REVIEW_ROLE_REQUIRED',
  );
});

test('human review: duplicate resolution is rejected', async () => {
  const { executor, snapshot } = await startReviewRun('run-review-duplicate-resolution');
  const taskId = snapshot.pendingReviews[0].id;
  await executor.resolveReview(
    'run-review-duplicate-resolution',
    taskId,
    { action: 'approve', reviewerId: 'approver-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds() },
  );

  await expectKernelError(
    () => executor.resolveReview(
      'run-review-duplicate-resolution',
      taskId,
      { action: 'approve', reviewerId: 'approver-1', reviewerRole: 'approver' },
      { now: fixedNow, id: deterministicIds() },
    ),
    'REVIEW_TASK_NOT_FOUND',
  );
});

test('human review: unknown review task is rejected', async () => {
  const { executor } = await startReviewRun('run-review-unknown-task');
  await expectKernelError(
    () => executor.resolveReview(
      'run-review-unknown-task',
      'unknown-review-task',
      { action: 'approve', reviewerId: 'approver-1', reviewerRole: 'approver' },
      { now: fixedNow, id: deterministicIds() },
    ),
    'REVIEW_TASK_NOT_FOUND',
  );
});

test('human review: review task belonging to another run is rejected', async () => {
  const runOne = await startReviewRun('run-review-owner-one');
  const runTwo = await startReviewRun('run-review-owner-two');
  await expectKernelError(
    () => runTwo.executor.resolveReview(
      'run-review-owner-two',
      runOne.snapshot.pendingReviews[0].id,
      { action: 'approve', reviewerId: 'approver-1', reviewerRole: 'approver' },
      { now: fixedNow, id: deterministicIds() },
    ),
    'REVIEW_TASK_NOT_FOUND',
  );
});

test('human review: approval resumes exactly once', async () => {
  const { executor, snapshot } = await startReviewRun('run-review-resume-once');
  const approved = await executor.resolveReview(
    'run-review-resume-once',
    snapshot.pendingReviews[0].id,
    { action: 'approve', reviewerId: 'approver-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds() },
  );
  const resumedAgain = await executor.resume('run-review-resume-once', { now: fixedNow, id: deterministicIds() });

  assert.equal(resumedAgain.status, 'completed');
  assert.equal(approved.events.filter((event) => event.type === 'graph_run_resumed').length, 1);
});

test('human review: rejection fails the run', async () => {
  const { executor, snapshot } = await startReviewRun('run-review-reject-focused');
  const rejected = await executor.resolveReview(
    'run-review-reject-focused',
    snapshot.pendingReviews[0].id,
    { action: 'reject', reviewerId: 'approver-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds() },
  );

  assert.equal(rejected.status, 'failed');
  assert.equal(runEvent(rejected, 'graph_run_failed').payload.code, 'review_rejected');
});

test('human review: revision request remains suspended', async () => {
  const { executor, snapshot } = await startReviewRun('run-review-revision-focused');
  const revised = await executor.resolveReview(
    'run-review-revision-focused',
    snapshot.pendingReviews[0].id,
    { action: 'request_revision', reviewerId: 'approver-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds() },
  );

  assert.equal(revised.status, 'suspended');
  assert.equal(revised.pendingReviews[0].status, 'revision_requested');
});

test('human review: cancellation cancels the run', async () => {
  const { executor, snapshot } = await startReviewRun('run-review-cancel-focused');
  const cancelled = await executor.resolveReview(
    'run-review-cancel-focused',
    snapshot.pendingReviews[0].id,
    { action: 'cancel', reviewerId: 'approver-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds() },
  );

  assert.equal(cancelled.status, 'cancelled');
  assert.ok(eventTypes(cancelled.events).includes('graph_run_cancelled'));
});

test('shared in-memory suspension can restore from checkpoint and continue in a new executor instance', async () => {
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

test('checkpoint semantics: missing checkpoint is rejected', async () => {
  const executor = makeExecutor(basicGraph(), new NodeRegistry());
  await expectKernelError(
    () => executor.resume('missing-checkpoint-run', { now: fixedNow, id: deterministicIds() }),
    'CHECKPOINT_NOT_FOUND',
  );
});

test('checkpoint semantics: corrupted checkpoint is rejected', async () => {
  const stores = {
    events: new InMemoryEventStore(),
    checkpoints: new InMemoryCheckpointStore(),
  };
  stores.checkpoints.save({
    id: 'corrupt-checkpoint',
    graphRunId: 'run-corrupt-checkpoint',
    graphId: 'neutral.restore',
    sequence: 1,
    status: 'suspended',
    state: { schemaVersion: '1.0.0', revision: 0, data: { result: 123 } },
    completedNodeIds: [],
    outputByNodeId: {},
    pendingReviews: [],
    reviewDecisions: [],
    sideEffectKeys: [],
    budget: { tokens: 0, cost: 0, warningKeys: [], exceeded: false },
    nextNodeId: 'start',
    nextInput: {},
    createdAt: fixedNow(),
  } as GraphCheckpoint);

  const executor = makeExecutor(basicGraph({ id: 'neutral.restore' }), new NodeRegistry(), stores);
  await expectKernelError(
    () => executor.resume('run-corrupt-checkpoint', { now: fixedNow, id: deterministicIds() }),
    'CORRUPTED_CHECKPOINT',
  );
});

test('checkpoint semantics: graph-version mismatch is rejected', async () => {
  const stores = {
    events: new InMemoryEventStore(),
    checkpoints: new InMemoryCheckpointStore(),
  };
  stores.checkpoints.save({
    id: 'version-mismatch-checkpoint',
    graphRunId: 'run-version-mismatch',
    graphId: 'neutral.linear',
    sequence: 1,
    status: 'suspended',
    state: { schemaVersion: '2.0.0', revision: 0, data: { flag: false, log: [], result: 'pending' } },
    completedNodeIds: [],
    outputByNodeId: {},
    pendingReviews: [],
    reviewDecisions: [],
    sideEffectKeys: [],
    budget: { tokens: 0, cost: 0, warningKeys: [], exceeded: false },
    nextNodeId: 'start',
    nextInput: {},
    createdAt: fixedNow(),
  });

  const executor = makeExecutor(basicGraph(), new NodeRegistry(), stores);
  await expectKernelError(
    () => executor.resume('run-version-mismatch', { now: fixedNow, id: deterministicIds() }),
    'CHECKPOINT_GRAPH_VERSION_MISMATCH',
  );
});

test('checkpoint semantics: restoration uses a newly constructed executor', async () => {
  const stores = {
    events: new InMemoryEventStore(),
    checkpoints: new InMemoryCheckpointStore(),
  };
  const first = await startReviewRun('run-new-executor-restore', stores);
  const secondExecutor = makeExecutor(reviewGraph(), new NodeRegistry(), stores);
  const resumed = await secondExecutor.resolveReview(
    'run-new-executor-restore',
    first.snapshot.pendingReviews[0].id,
    { action: 'approve', reviewerId: 'reviewer-1', reviewerRole: 'approver' },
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

test('budgets: token warning is emitted at warning threshold', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' }, tokenUsage: 5 }));
  const snapshot = await makeExecutor(
    basicGraph({ budgetPolicy: { maxTokens: 10, warningRatio: 0.5, onExceeded: 'fail_graph' } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-budget-token-warning', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.equal(snapshot.events.some((event) => event.type === 'budget_warning' && event.payload.dimension === 'tokens'), true);
  assert.equal(snapshot.budget.exceeded, false);
});

test('budgets: token exceeded fails the graph', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'too-many-tokens' }, tokenUsage: 11 }));
  const snapshot = await makeExecutor(
    basicGraph({ budgetPolicy: { maxTokens: 10, warningRatio: 0.5, onExceeded: 'fail_graph' } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-budget-token-exceeded', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(snapshot.events.some((event) => event.type === 'budget_exceeded' && event.payload.dimension === 'tokens'), true);
});

test('budgets: financial-cost warning is emitted at warning threshold', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' }, cost: 5 }));
  const snapshot = await makeExecutor(
    basicGraph({ budgetPolicy: { maxCost: 10, warningRatio: 0.5, onExceeded: 'fail_graph' } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-budget-cost-warning', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.equal(snapshot.events.some((event) => event.type === 'budget_warning' && event.payload.dimension === 'cost'), true);
  assert.equal(snapshot.budget.exceeded, false);
});

test('budgets: financial-cost exceeded fails the graph', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'too-costly' }, cost: 11 }));
  const snapshot = await makeExecutor(
    basicGraph({ budgetPolicy: { maxCost: 10, warningRatio: 0.5, onExceeded: 'fail_graph' } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-budget-cost-exceeded', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'failed');
  assert.equal(snapshot.events.some((event) => event.type === 'budget_exceeded' && event.payload.dimension === 'cost'), true);
});

test('budgets: combined token and cost limits are evaluated', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'combined' }, tokenUsage: 5, cost: 5 }));
  const snapshot = await makeExecutor(
    basicGraph({ budgetPolicy: { maxTokens: 10, maxCost: 10, warningRatio: 0.5, onExceeded: 'fail_graph' } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-budget-combined', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(
    snapshot.events
      .filter((event) => event.type === 'budget_warning')
      .map((event) => event.payload.dimension)
      .sort(),
    ['cost', 'tokens'],
  );
});

test('budgets: exact boundary at max is not exceeded', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'boundary' }, tokenUsage: 10, cost: 10 }));
  const snapshot = await makeExecutor(
    basicGraph({ budgetPolicy: { maxTokens: 10, maxCost: 10, warningRatio: 0.5, onExceeded: 'fail_graph' } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-budget-boundary', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.status, 'completed');
  assert.equal(snapshot.budget.exceeded, false);
  assert.equal(snapshot.events.some((event) => event.type === 'budget_exceeded'), false);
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

test('idempotency: duplicate graph start request does not re-execute completed nodes', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', () => {
    invocations += 1;
    return { output: { result: 'ok' } };
  });
  const executor = makeExecutor(basicGraph(), handlers);
  const options = {
    graphRunId: 'run-duplicate-start',
    initialState: { flag: false, log: [], result: 'pending' },
    now: fixedNow,
    id: deterministicIds(),
  };

  const first = await executor.start({}, options);
  const second = await executor.start({}, options);

  assert.equal(first.status, 'completed');
  assert.equal(second.status, 'completed');
  assert.equal(invocations, 1);
  assert.equal(second.events.filter((event) => event.type === 'node_completed' && event.nodeId === 'start').length, 1);
});

test('idempotency: duplicate tool call returns cached response', async () => {
  const tool = new DeterministicFakeToolAdapter();
  tool.register('neutral-tool', { output: { ok: true }, cost: 1 });

  const first = await tool.execute({ toolId: 'neutral-tool', idempotencyKey: 'tool-key-1' });
  const second = await tool.execute({ toolId: 'neutral-tool', idempotencyKey: 'tool-key-1' });

  assert.deepEqual(first, second);
  assert.equal(tool.callCount('neutral-tool'), 1);
});

test('idempotency: duplicate side-effect key records only one side effect', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({
    output: { result: 'ok' },
    sideEffects: [
      { key: 'effect-duplicate', description: 'First effect' },
      { key: 'effect-duplicate', description: 'Duplicate effect' },
    ],
  }));
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-duplicate-effect', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );

  assert.equal(snapshot.events.filter((event) => event.type === 'side_effect_recorded').length, 1);
  assert.equal(snapshot.events.some((event) => event.payload.code === 'DUPLICATE_SIDE_EFFECT_PREVENTED'), true);
});

test('idempotency: checkpoint recovery does not replay a completed side effect', async () => {
  const stores = {
    events: new InMemoryEventStore(),
    checkpoints: new InMemoryCheckpointStore(),
  };
  let sideEffectInvocations = 0;
  const graph: GraphDefinition = {
    id: 'neutral.side-effect-review',
    version: '1.0.0',
    purpose: 'Neutral side effect then review fixture',
    inputSchema: ANY_SCHEMA,
    stateSchema: BASIC_STATE_SCHEMA,
    outputSchema: ANY_SCHEMA,
    entryNodeId: 'effect',
    terminalNodeIds: ['finish'],
    nodes: [
      { id: 'effect', kind: 'deterministic', purpose: 'Record effect' },
      { id: 'review', kind: 'human_review', purpose: 'Review', reviewGateId: 'side-effect-review' },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
    edges: [
      { id: 'effect-review', from: 'effect', to: 'review' },
      { id: 'review-finish', from: 'review', to: 'finish' },
    ],
  };
  const handlers = new NodeRegistry();
  handlers.registerNode('effect', () => {
    sideEffectInvocations += 1;
    return {
      output: { ready: true },
      sideEffects: [{ key: 'effect-once', description: 'Runs once' }],
    };
  });
  const firstExecutor = makeExecutor(graph, handlers, stores);
  const suspended = await firstExecutor.start(
    {},
    { graphRunId: 'run-effect-recovery', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  const secondExecutor = makeExecutor(graph, handlers, stores);
  const resumed = await secondExecutor.resolveReview(
    'run-effect-recovery',
    suspended.pendingReviews[0].id,
    { action: 'approve', reviewerId: 'reviewer-1' },
    { now: fixedNow, id: deterministicIds() },
  );

  assert.equal(resumed.status, 'completed');
  assert.equal(sideEffectInvocations, 1);
  assert.equal(resumed.events.filter((event) => event.type === 'side_effect_recorded').length, 1);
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

test('observability: active nodes are projected from started-but-unfinished events', () => {
  const events = [
    createExecutionEvent({
      graphRunId: 'run-observe-active',
      graphId: 'neutral.observe',
      type: 'graph_run_started',
      sequence: 1,
      occurredAt: fixedNow(),
    }),
    createExecutionEvent({
      graphRunId: 'run-observe-active',
      graphId: 'neutral.observe',
      type: 'node_started',
      sequence: 2,
      occurredAt: fixedNow(),
      nodeId: 'active-node',
    }),
  ];
  assert.deepEqual(projectGraphRun(events).activeNodeIds, ['active-node']);
});

test('observability: completed nodes are projected', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' } }));
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-observe-completed', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.deepEqual(projectGraphRun(snapshot.events).completedNodeIds, ['finish', 'start']);
});

test('observability: pending nodes are projected from scheduled-but-not-started events', () => {
  const events = [
    createExecutionEvent({
      graphRunId: 'run-observe-pending',
      graphId: 'neutral.observe',
      type: 'graph_run_started',
      sequence: 1,
      occurredAt: fixedNow(),
    }),
    createExecutionEvent({
      graphRunId: 'run-observe-pending',
      graphId: 'neutral.observe',
      type: 'node_scheduled',
      sequence: 2,
      occurredAt: fixedNow(),
      nodeId: 'pending-node',
    }),
  ];
  assert.deepEqual(projectGraphRun(events).pendingNodeIds, ['pending-node']);
});

test('observability: pending reviews are projected', async () => {
  const { snapshot } = await startReviewRun('run-observe-review');
  const projection = projectGraphRun(snapshot.events);
  assert.equal(projection.pendingReviews.length, 1);
  assert.equal(projection.pendingReviews[0].nodeId, 'review');
});

test('observability: retries are projected', async () => {
  const handlers = new NodeRegistry();
  let invocations = 0;
  handlers.registerNode('start', () => {
    invocations += 1;
    if (invocations === 1) throw new GraphKernelError('TRANSIENT', 'Transient', true);
    return { output: { result: 'ok' } };
  });
  const snapshot = await makeExecutor(
    basicGraph({ retryPolicy: { maxAttempts: 1, initialBackoffMs: 1 } }),
    handlers,
  ).start(
    {},
    { graphRunId: 'run-observe-retry', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.deepEqual(projectGraphRun(snapshot.events).retryCountByNodeId, { start: 1 });
});

test('observability: failures are projected', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => {
    throw new GraphKernelError('OBSERVE_FAILURE', 'Observed failure');
  });
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-observe-failure', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.deepEqual(projectGraphRun(snapshot.events).failedNodeIds, ['start']);
});

test('observability: token usage and financial cost are projected', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' }, tokenUsage: 7, cost: 3 }));
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-observe-cost', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  const projection = projectGraphRun(snapshot.events);
  assert.equal(projection.budget.tokens, 7);
  assert.equal(projection.budget.cost, 3);
});

test('observability: traces are projected', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', (context) => {
    context.recordTrace('trace-before');
    return { output: { result: 'ok' }, trace: { name: 'trace-after' } };
  });
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-observe-traces', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.equal(projectGraphRun(snapshot.events).traces.length, 2);
});

test('observability: policy decisions are projected', async () => {
  const capabilities = new CapabilityRegistry();
  capabilities.register({
    id: 'neutral.capability',
    kind: 'deterministic',
    purpose: 'Neutral capability',
    allowedNodeKinds: ['deterministic'],
  });
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' } }));
  const graph = basicGraph({
    nodes: [
      {
        id: 'start',
        kind: 'deterministic',
        purpose: 'Capability node',
        capabilityId: 'neutral.capability',
      },
      { id: 'finish', kind: 'terminal', purpose: 'Finish' },
    ],
  });
  const snapshot = await makeExecutor(graph, handlers, undefined, capabilities).start(
    {},
    { graphRunId: 'run-observe-policy', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.equal(projectGraphRun(snapshot.events).policyDecisions[0].code, 'CAPABILITY_ALLOWED');
});

test('observability: terminal status is projected', async () => {
  const handlers = new NodeRegistry();
  handlers.registerNode('start', () => ({ output: { result: 'ok' } }));
  const snapshot = await makeExecutor(basicGraph(), handlers).start(
    {},
    { graphRunId: 'run-observe-terminal', initialState: { flag: false, log: [], result: 'pending' }, now: fixedNow, id: deterministicIds() },
  );
  assert.equal(projectGraphRun(snapshot.events).status, 'completed');
});

test('adapters: deterministic model success returns scripted output', async () => {
  const model = new DeterministicFakeModelAdapter({
    prompt: { output: { label: 'ok' }, tokenUsage: 3 },
  });
  const response = await model.complete({ prompt: 'prompt', input: { value: 'neutral' } });
  assert.deepEqual(response, { output: { label: 'ok' }, tokenUsage: 3 });
});

test('adapters: deterministic tool success returns scripted output', async () => {
  const tool = new DeterministicFakeToolAdapter();
  tool.register('tool', { output: { ok: true }, cost: 2 });
  const response = await tool.execute({ toolId: 'tool', input: { value: 'neutral' } });
  assert.deepEqual(response, { output: { ok: true }, cost: 2 });
});

test('adapters: model failure is deterministic', async () => {
  const model = new DeterministicFakeModelAdapter({
    prompt: { output: { label: 'ok' }, failTimes: 1 },
  });
  await expectKernelError(
    () => model.complete({ prompt: 'prompt' }),
    'FAKE_MODEL_FAILURE',
  );
  const response = await model.complete({ prompt: 'prompt' });
  assert.deepEqual(response.output, { label: 'ok' });
});

test('adapters: tool failure is deterministic for missing tool', async () => {
  const tool = new DeterministicFakeToolAdapter();
  await expectKernelError(
    () => tool.execute({ toolId: 'missing-tool' }),
    'FAKE_TOOL_MISSING',
  );
});

test('adapters: adapter timeout propagates AbortSignal cancellation', async () => {
  const model = new DeterministicFakeModelAdapter({
    prompt: { output: { label: 'late' }, delayMs: 50 },
  });
  const controller = new AbortController();
  const promise = model.complete({ prompt: 'prompt' }, controller.signal);
  controller.abort();
  await expectKernelError(() => promise, 'OPERATION_ABORTED');
});

test('adapters: malformed model output is rejected', async () => {
  const model = new DeterministicFakeModelAdapter({
    prompt: { output: { label: 'bad' }, malformed: true },
  });
  await expectKernelError(
    () => model.complete({ prompt: 'prompt' }),
    'FAKE_MODEL_MALFORMED',
  );
});

test('adapters: malformed tool output is rejected', async () => {
  const tool = new DeterministicFakeToolAdapter();
  tool.register('bad-tool', { output: undefined as unknown as JsonObject });
  await expectKernelError(
    () => tool.execute({ toolId: 'bad-tool' }),
    'FAKE_TOOL_MALFORMED',
  );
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
