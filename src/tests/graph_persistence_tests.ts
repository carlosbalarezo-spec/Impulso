import assert from 'assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  GraphExecutor,
  GraphKernelError,
  NodeRegistry,
  compileGraph,
  createExecutionEvent,
  createGraphState,
  type ExecutionEvent,
  type ExecutionEventType,
  type GraphCheckpoint,
  type GraphDefinition,
  type GraphRunStatus,
  type JsonObject,
  type KernelValueSchema,
} from '../lib/graph-kernel';
import {
  checkPersistenceHealth,
  checkReadiness,
  decimalToMicros,
  GraphOperationalQueryService,
  GraphPersistenceRepository,
  GraphTelemetry,
  InMemoryStructuredLogger,
  InMemoryTracer,
  inspectSchema,
  LocalJsonDatabase,
  microsToDecimal,
  PersistentCheckpointStore,
  PersistentEventStore,
  redactJson,
  rollbackLastMigration,
  type PersistentCheckpointRecord,
  type PersistentReviewTaskRecord,
  type PersistentUsageRecord,
} from '../lib/graph-kernel/persistence';

type TestCase = {
  name: string;
  run: () => void | Promise<void>;
};

type RepositoryFixture = {
  filePath: string;
  database: LocalJsonDatabase;
  repository: GraphPersistenceRepository;
  query: GraphOperationalQueryService;
};

const tests: TestCase[] = [];

function test(name: string, run: TestCase['run']): void {
  tests.push({ name, run });
}

const TENANT_ID = 'tenant-local';
const PROFILE_ID = 'profile-local';
const ANY_SCHEMA: KernelValueSchema = { kind: 'any' };
const STRING_SCHEMA: KernelValueSchema = { kind: 'string' };
const BOOL_SCHEMA: KernelValueSchema = { kind: 'boolean' };

const STATE_SCHEMA: KernelValueSchema = {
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

function laterNow(): string {
  return '2026-08-04T00:00:01.000Z';
}

function deterministicIds(seed = 'id'): (prefix: string) => string {
  let counter = 0;
  return (prefix) => `${seed}-${prefix}-${counter += 1}`;
}

function basicGraph(overrides: Partial<GraphDefinition> = {}): GraphDefinition {
  return {
    id: 'phase2.neutral',
    version: '1.0.0',
    purpose: 'Neutral Phase 2 graph fixture',
    inputSchema: ANY_SCHEMA,
    stateSchema: STATE_SCHEMA,
    outputSchema: ANY_SCHEMA,
    entryNodeId: 'start',
    terminalNodeIds: ['finish'],
    nodes: [
      {
        id: 'start',
        kind: 'deterministic',
        purpose: 'Start node',
        allowedStateMutations: ['/result', '/log'],
      },
      {
        id: 'finish',
        kind: 'terminal',
        purpose: 'Finish node',
      },
    ],
    edges: [
      {
        id: 'start-finish',
        from: 'start',
        to: 'finish',
      },
    ],
    ...overrides,
  };
}

function reviewGraph(): GraphDefinition {
  return {
    ...basicGraph({
      id: 'phase2.review',
      entryNodeId: 'effect',
      terminalNodeIds: ['finish'],
      nodes: [
        { id: 'effect', kind: 'deterministic', purpose: 'Side effect before review' },
        {
          id: 'review',
          kind: 'human_review',
          purpose: 'Review neutral payload',
          reviewGateId: 'phase2-review',
          requiredReviewRole: 'approver',
        },
        { id: 'finish', kind: 'terminal', purpose: 'Finish review flow' },
      ],
      edges: [
        { id: 'effect-review', from: 'effect', to: 'review' },
        { id: 'review-finish', from: 'review', to: 'finish' },
      ],
    }),
  };
}

function tempDbPath(label: string): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), `impulso-phase2-${label}-`));
  return path.join(directory, 'graph-kernel.json');
}

function createRepository(label = 'db', now: () => string = fixedNow): RepositoryFixture {
  const filePath = tempDbPath(label);
  const database = new LocalJsonDatabase({ filePath, now });
  const repository = new GraphPersistenceRepository(database);
  repository.initialize();
  const query = new GraphOperationalQueryService(repository);
  return { filePath, database, repository, query };
}

function createRegisteredRepository(label = 'db', graph = basicGraph(), now: () => string = fixedNow): RepositoryFixture {
  const fixture = createRepository(label, now);
  fixture.repository.registerGraphDefinition(TENANT_ID, graph);
  return fixture;
}

function reopenRepository(filePath: string, now: () => string = fixedNow): RepositoryFixture {
  const database = new LocalJsonDatabase({ filePath, now });
  const repository = new GraphPersistenceRepository(database);
  repository.initialize();
  const query = new GraphOperationalQueryService(repository);
  return { filePath, database, repository, query };
}

function graphState(result = 'pending') {
  return createGraphState('1.0.0', { flag: false, log: [], result }, STATE_SCHEMA);
}

function createRun(repository: GraphPersistenceRepository, graphRunId: string, graph = basicGraph(), status?: GraphRunStatus) {
  repository.registerGraphDefinition(TENANT_ID, graph);
  const run = repository.createGraphRun({
    tenantId: TENANT_ID,
    profileId: PROFILE_ID,
    graphRunId,
    graphId: graph.id,
    graphVersion: graph.version,
    initialState: graphState(),
    correlationId: `corr-${graphRunId}`,
  });
  if (status) return repository.transitionGraphRun(graphRunId, run.revision, status);
  return run;
}

function event(
  graphRunId: string,
  type: ExecutionEventType,
  sequence: number,
  payload: JsonObject = {},
  nodeId?: string,
  attempt?: number,
  id?: string,
  graph = basicGraph(),
): ExecutionEvent {
  return createExecutionEvent({
    id,
    graphRunId,
    graphId: graph.id,
    graphVersion: graph.version,
    correlationId: `corr-${graphRunId}`,
    causationId: sequence > 1 ? `${graphRunId}:cause-${sequence - 1}` : undefined,
    type,
    sequence,
    occurredAt: fixedNow(),
    nodeId,
    nodeRunId: nodeId ? `${graphRunId}:${nodeId}:attempt-${attempt ?? 1}` : undefined,
    attempt,
    payload,
  });
}

function appendCreated(repository: GraphPersistenceRepository, graphRunId: string, graph = basicGraph()): void {
  repository.registerGraphDefinition(TENANT_ID, graph);
  repository.appendEvent(event(graphRunId, 'graph_run_created', 1, { tenantId: TENANT_ID, profileId: PROFILE_ID }, undefined, undefined, undefined, graph));
}

function checkpoint(graphRunId: string, sequence = 1, state = graphState('checkpointed')): GraphCheckpoint {
  return {
    id: `${graphRunId}-checkpoint-${sequence}`,
    graphRunId,
    graphId: basicGraph().id,
    sequence,
    status: 'suspended',
    state,
    completedNodeIds: ['start'],
    outputByNodeId: { start: { result: 'checkpointed' } },
    pendingReviews: [],
    reviewDecisions: [],
    sideEffectKeys: ['effect-once'],
    budget: {
      tokens: 10,
      cost: 3,
      currency: 'USD',
      warningKeys: [],
      exceeded: false,
    },
    nextNodeId: 'finish',
    nextInput: { result: 'checkpointed' },
    createdAt: fixedNow(),
  };
}

function reviewTask(graphRunId: string, taskId = `${graphRunId}-review`): PersistentReviewTaskRecord {
  return {
    id: taskId,
    tenantId: TENANT_ID,
    profileId: PROFILE_ID,
    graphRunId,
    graphId: basicGraph().id,
    graphVersion: basicGraph().version,
    nodeId: 'review',
    gateId: 'phase2-review',
    status: 'pending',
    availableActions: ['approve', 'reject', 'request_revision', 'cancel'],
    requiredRole: 'approver',
    payload: { candidate: 'neutral' },
    createdAt: fixedNow(),
    correlationId: `corr-${graphRunId}`,
  };
}

function usageRecord(graphRunId: string, nodeRunId: string, tokens: number, cost: string): PersistentUsageRecord {
  return {
    tenantId: TENANT_ID,
    profileId: PROFILE_ID,
    graphRunId,
    graphId: basicGraph().id,
    graphVersion: basicGraph().version,
    nodeRunId,
    tokens,
    costMicros: decimalToMicros(cost),
    currency: 'USD',
    reason: 'node_completed',
    createdAt: fixedNow(),
  };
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

test('database and migrations: clean database initialization creates an empty document', () => {
  const fixture = createRepository('clean');
  const document = fixture.repository.documentSnapshot();

  assert.equal(document.schemaVersion, 1);
  assert.deepEqual(document.graphRuns, []);
  assert.deepEqual(document.events, []);
});

test('database and migrations: migration application records the Phase 2 migration', () => {
  const fixture = createRepository('migration');
  const schema = fixture.repository.schemaInfo();

  assert.equal(schema.schemaVersion, 1);
  assert.equal(schema.migrations[0].id, '0001_phase2_graph_kernel_persistence');
});

test('database and migrations: repeated migration execution is idempotent', () => {
  const fixture = createRepository('migration-repeat');
  const first = fixture.repository.schemaInfo();
  const second = fixture.repository.initialize();

  assert.deepEqual(second, first);
});

test('database and migrations: schema version inspection reads applied schema metadata', () => {
  const fixture = createRepository('schema-inspect');
  const schema = inspectSchema(fixture.database);

  assert.equal(schema.schemaVersion, 1);
  assert.equal(schema.migrations.length, 1);
});

test('database and migrations: rollback is documented as forward-only recovery', () => {
  expectKernelError(() => rollbackLastMigration(), 'MIGRATION_ROLLBACK_UNSUPPORTED');
});

test('database and migrations: invalid configuration is rejected', () => {
  expectKernelError(
    () => new LocalJsonDatabase({ filePath: '   ' }).initialize(),
    'INVALID_PERSISTENCE_CONFIG',
  );
});

test('database and migrations: unavailable database path is rejected', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-phase2-unavailable-'));
  const blockedParent = path.join(directory, 'blocked-parent');
  fs.writeFileSync(blockedParent, 'not a directory', 'utf-8');

  expectKernelError(
    () => new LocalJsonDatabase({ filePath: path.join(blockedParent, 'db.json') }).initialize(),
    'PERSISTENCE_UNAVAILABLE',
  );
});

test('persistent events: append and read preserve event metadata', () => {
  const { repository } = createRegisteredRepository('events-append');
  appendCreated(repository, 'run-events-append');

  const events = repository.listEvents('run-events-append');

  assert.equal(events.length, 1);
  assert.equal(events[0].graphVersion, '1.0.0');
  assert.equal(events[0].correlationId, 'corr-run-events-append');
});

test('persistent events: monotonic sequence enforcement rejects gaps', () => {
  const { repository } = createRegisteredRepository('events-gap');
  appendCreated(repository, 'run-events-gap');

  expectKernelError(
    () => repository.appendEvent(event('run-events-gap', 'graph_run_started', 3)),
    'EVENT_SEQUENCE_GAP',
  );
});

test('persistent events: duplicate event ID is rejected', () => {
  const { repository } = createRegisteredRepository('events-duplicate-id');
  appendCreated(repository, 'run-events-duplicate-id');

  expectKernelError(
    () => repository.appendEvent(event('run-events-duplicate-id', 'graph_run_started', 2, {}, undefined, undefined, 'run-events-duplicate-id:000001:graph_run_created')),
    'DUPLICATE_EVENT',
  );
});

test('persistent events: sequence collision is rejected', () => {
  const { repository } = createRegisteredRepository('events-collision');
  appendCreated(repository, 'run-events-collision');
  repository.appendEvent(event('run-events-collision', 'graph_run_started', 2, {}, undefined, undefined, 'event-2-a'));

  expectKernelError(
    () => repository.appendEvent(event('run-events-collision', 'node_scheduled', 2, {}, 'start', 1, 'event-2-b')),
    'EVENT_SEQUENCE_COLLISION',
  );
});

test('persistent events: concurrent append attempts produce one ordered winner', async () => {
  const { repository } = createRegisteredRepository('events-concurrent');
  appendCreated(repository, 'run-events-concurrent');

  const results = await Promise.allSettled([
    Promise.resolve().then(() => repository.appendEvent(event('run-events-concurrent', 'graph_run_started', 2, {}, undefined, undefined, 'event-2-left'))),
    Promise.resolve().then(() => repository.appendEvent(event('run-events-concurrent', 'node_scheduled', 2, {}, 'start', 1, 'event-2-right'))),
  ]);

  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
  assert.equal(repository.listEvents('run-events-concurrent').length, 2);
});

test('persistent events: event ordering is deterministic by sequence', () => {
  const { repository } = createRegisteredRepository('events-order');
  appendCreated(repository, 'run-events-order');
  repository.appendEvent(event('run-events-order', 'graph_run_started', 2));
  repository.appendEvent(event('run-events-order', 'node_scheduled', 3, {}, 'start', 1));

  assert.deepEqual(repository.listEvents('run-events-order').map((item) => item.sequence), [1, 2, 3]);
});

test('persistent events: pagination returns deterministic cursors', () => {
  const { repository, query } = createRegisteredRepository('events-pagination');
  appendCreated(repository, 'run-events-pagination');
  repository.appendEvent(event('run-events-pagination', 'graph_run_started', 2));
  repository.appendEvent(event('run-events-pagination', 'node_scheduled', 3, {}, 'start', 1));

  const first = query.readTimeline('run-events-pagination', { limit: 2 });
  const second = query.readTimeline('run-events-pagination', { limit: 2, cursor: first.nextCursor });

  assert.deepEqual(first.items.map((item) => item.sequence), [1, 2]);
  assert.deepEqual(second.items.map((item) => item.sequence), [3]);
  assert.equal(second.nextCursor, undefined);
});

test('persistent events: retrieval after sequence reads only subsequent events', () => {
  const { repository, query } = createRegisteredRepository('events-after');
  appendCreated(repository, 'run-events-after');
  repository.appendEvent(event('run-events-after', 'graph_run_started', 2));
  repository.appendEvent(event('run-events-after', 'node_scheduled', 3, {}, 'start', 1));

  const page = query.readEventsAfter('run-events-after', 1, { limit: 10 });

  assert.deepEqual(page.items.map((item) => item.sequence), [2, 3]);
});

test('persistent events: process restart simulation reads stored events', () => {
  const fixture = createRegisteredRepository('events-restart');
  appendCreated(fixture.repository, 'run-events-restart');
  fixture.repository.appendEvent(event('run-events-restart', 'graph_run_started', 2));

  const reopened = reopenRepository(fixture.filePath);

  assert.deepEqual(reopened.repository.listEvents('run-events-restart').map((item) => item.type), [
    'graph_run_created',
    'graph_run_started',
  ]);
});

test('persistent state and checkpoints: atomic event and state commit updates both records', () => {
  const { repository } = createRegisteredRepository('state-atomic');
  createRun(repository, 'run-state-atomic');
  const nextState = createGraphState('1.0.0', { flag: false, log: [], result: 'committed' }, STATE_SCHEMA);

  repository.commitEventAndState({
    graphRunId: 'run-state-atomic',
    expectedStateRevision: 0,
    event: event('run-state-atomic', 'state_patch_applied', 1, { patch: { op: 'replace', path: '/result', value: 'committed' } }, 'start', 1),
    nextState,
  });

  assert.equal(repository.listEvents('run-state-atomic').length, 1);
  assert.deepEqual(repository.documentSnapshot().graphRuns.find((run) => run.graphRunId === 'run-state-atomic')?.currentState, nextState);
});

test('persistent state and checkpoints: optimistic concurrency failure leaves events unchanged', () => {
  const { repository } = createRegisteredRepository('state-stale');
  createRun(repository, 'run-state-stale');

  expectKernelError(
    () => repository.commitEventAndState({
      graphRunId: 'run-state-stale',
      expectedStateRevision: 7,
      event: event('run-state-stale', 'state_patch_applied', 1, {}, 'start', 1),
      nextState: graphState('late'),
    }),
    'OPTIMISTIC_CONCURRENCY_FAILURE',
  );
  assert.equal(repository.listEvents('run-state-stale').length, 0);
});

test('persistent state and checkpoints: checkpoint creation persists exact event and state revisions', () => {
  const { repository } = createRegisteredRepository('checkpoint-create');
  createRun(repository, 'run-checkpoint-create');
  repository.saveCheckpoint(checkpoint('run-checkpoint-create', 5));

  const stored = repository.latestCheckpoint('run-checkpoint-create');

  assert.equal(stored?.sequence, 5);
  assert.equal(stored?.state.revision, 0);
});

test('persistent state and checkpoints: checkpoint restoration returns the latest checkpoint', () => {
  const { repository } = createRegisteredRepository('checkpoint-restore');
  createRun(repository, 'run-checkpoint-restore');
  repository.saveCheckpoint(checkpoint('run-checkpoint-restore', 1, graphState('first')));
  repository.saveCheckpoint(checkpoint('run-checkpoint-restore', 2, graphState('second')));

  assert.equal(repository.latestCheckpoint('run-checkpoint-restore')?.state.data.result, 'second');
});

test('persistent state and checkpoints: corrupted checkpoint is rejected', () => {
  const { database, repository } = createRegisteredRepository('checkpoint-corrupt');
  createRun(repository, 'run-checkpoint-corrupt');
  const corrupt = {
    ...checkpoint('run-checkpoint-corrupt', 1),
    state: { schemaVersion: '1.0.0', revision: 1, data: [] as unknown as JsonObject },
    tenantId: TENANT_ID,
    profileId: PROFILE_ID,
    graphVersion: '1.0.0',
  } as PersistentCheckpointRecord;

  database.transaction((document) => {
    document.checkpoints.push(corrupt);
  });

  expectKernelError(
    () => repository.latestCheckpoint('run-checkpoint-corrupt'),
    'CORRUPTED_CHECKPOINT',
  );
});

test('persistent state and checkpoints: missing checkpoint returns undefined', () => {
  const { repository } = createRegisteredRepository('checkpoint-missing');

  assert.equal(repository.latestCheckpoint('run-missing-checkpoint'), undefined);
});

test('persistent state and checkpoints: incompatible graph version is rejected', () => {
  const { repository } = createRegisteredRepository('checkpoint-version');
  createRun(repository, 'run-checkpoint-version');
  const incompatible = {
    ...checkpoint('run-checkpoint-version', 1),
    state: createGraphState('2.0.0', { flag: false, log: [], result: 'wrong' }, STATE_SCHEMA),
  };

  expectKernelError(
    () => repository.saveCheckpoint(incompatible),
    'CHECKPOINT_GRAPH_VERSION_MISMATCH',
  );
});

test('persistent state and checkpoints: restored executor continues after reconstructed repositories', async () => {
  const graph = reviewGraph();
  const fixture = createRegisteredRepository('executor-restore', graph);
  const handlers = new NodeRegistry();
  handlers.registerNode('effect', () => ({ output: { ready: true } }));

  const firstExecutor = new GraphExecutor(
    compileGraph(graph),
    handlers,
    {
      events: new PersistentEventStore(fixture.repository),
      checkpoints: new PersistentCheckpointStore(fixture.repository),
    },
  );
  const suspended = await firstExecutor.start(
    {},
    {
      graphRunId: 'run-executor-restore',
      initialState: { flag: false, log: [], result: 'pending' },
      now: fixedNow,
      id: deterministicIds('restore-a'),
    },
  );

  const reopened = reopenRepository(fixture.filePath);
  reopened.repository.registerGraphDefinition(TENANT_ID, graph);
  const secondExecutor = new GraphExecutor(
    compileGraph(graph),
    handlers,
    {
      events: new PersistentEventStore(reopened.repository),
      checkpoints: new PersistentCheckpointStore(reopened.repository),
    },
  );
  const resumed = await secondExecutor.resolveReview(
    'run-executor-restore',
    suspended.pendingReviews[0].id,
    { action: 'approve', reviewerId: 'reviewer-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds('restore-b') },
  );

  assert.equal(resumed.status, 'completed');
  assert.equal(reopened.query.getGraphRun('run-executor-restore')?.status, 'completed');
});

test('persistent state and checkpoints: continuation does not duplicate completed side effects', async () => {
  const graph = reviewGraph();
  const fixture = createRegisteredRepository('executor-idempotent-effect', graph);
  const handlers = new NodeRegistry();
  let sideEffectInvocations = 0;
  handlers.registerNode('effect', () => {
    sideEffectInvocations += 1;
    return {
      output: { ready: true },
      sideEffects: [{ key: 'effect-once', description: 'Protected effect' }],
    };
  });

  const firstExecutor = new GraphExecutor(
    compileGraph(graph),
    handlers,
    {
      events: new PersistentEventStore(fixture.repository),
      checkpoints: new PersistentCheckpointStore(fixture.repository),
    },
  );
  const suspended = await firstExecutor.start(
    {},
    {
      graphRunId: 'run-effect-once',
      initialState: { flag: false, log: [], result: 'pending' },
      now: fixedNow,
      id: deterministicIds('effect-a'),
    },
  );
  const reopened = reopenRepository(fixture.filePath);
  reopened.repository.registerGraphDefinition(TENANT_ID, graph);
  const secondExecutor = new GraphExecutor(
    compileGraph(graph),
    handlers,
    {
      events: new PersistentEventStore(reopened.repository),
      checkpoints: new PersistentCheckpointStore(reopened.repository),
    },
  );

  await secondExecutor.resolveReview(
    'run-effect-once',
    suspended.pendingReviews[0].id,
    { action: 'approve', reviewerId: 'reviewer-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds('effect-b') },
  );

  assert.equal(sideEffectInvocations, 1);
  assert.equal(reopened.repository.listEvents('run-effect-once').filter((item) => item.type === 'side_effect_recorded').length, 1);
});

test('graph and node runs: graph-run creation stores tenant, profile, graph, and version', () => {
  const { repository } = createRegisteredRepository('run-create');
  const run = createRun(repository, 'run-create');

  assert.equal(run.tenantId, TENANT_ID);
  assert.equal(run.profileId, PROFILE_ID);
  assert.equal(run.graphId, basicGraph().id);
  assert.equal(run.graphVersion, '1.0.0');
});

test('graph and node runs: status transitions increment optimistic revision', () => {
  const { repository } = createRegisteredRepository('run-transition');
  const created = createRun(repository, 'run-transition');
  const running = repository.transitionGraphRun('run-transition', created.revision, 'running');

  assert.equal(running.status, 'running');
  assert.equal(running.revision, 1);
});

test('graph and node runs: illegal terminal transition is rejected', () => {
  const { repository } = createRegisteredRepository('run-terminal');
  const created = createRun(repository, 'run-terminal');
  const completed = repository.transitionGraphRun('run-terminal', created.revision, 'completed');

  expectKernelError(
    () => repository.transitionGraphRun('run-terminal', completed.revision, 'failed'),
    'ILLEGAL_TERMINAL_TRANSITION',
  );
});

test('graph and node runs: node-run lifecycle projects scheduled, running, and completed', () => {
  const { repository, query } = createRegisteredRepository('node-lifecycle');
  appendCreated(repository, 'run-node-lifecycle');
  repository.appendEvent(event('run-node-lifecycle', 'graph_run_started', 2));
  repository.appendEvent(event('run-node-lifecycle', 'node_scheduled', 3, {}, 'start', 1));
  repository.appendEvent(event('run-node-lifecycle', 'node_started', 4, {}, 'start', 1));
  repository.appendEvent(event('run-node-lifecycle', 'node_completed', 5, { output: { ok: true } }, 'start', 1));

  const nodes = query.listNodeRuns('run-node-lifecycle', { limit: 10 }).items;

  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].status, 'completed');
  assert.equal(nodes[0].attempt, 1);
});

test('graph and node runs: cancellation and completion cannot both become terminal outcomes', () => {
  const { repository } = createRegisteredRepository('run-cancel-complete');
  appendCreated(repository, 'run-cancel-complete');
  repository.appendEvent(event('run-cancel-complete', 'graph_run_cancelled', 2));

  expectKernelError(
    () => repository.appendEvent(event('run-cancel-complete', 'graph_run_completed', 3)),
    'ILLEGAL_TERMINAL_TRANSITION',
  );
});

test('graph and node runs: failure persistence is projected for runs and nodes', () => {
  const { repository, query } = createRegisteredRepository('run-failure');
  appendCreated(repository, 'run-failure');
  repository.appendEvent(event('run-failure', 'graph_run_started', 2));
  repository.appendEvent(event('run-failure', 'node_failed', 3, { code: 'FAILED', message: 'failed' }, 'start', 1));
  repository.appendEvent(event('run-failure', 'graph_run_failed', 4, { code: 'FAILED', message: 'failed' }, 'start', 1));

  assert.equal(query.getGraphRun('run-failure')?.status, 'failed');
  assert.equal(query.inspectFailures('run-failure')[0].failureCode, 'FAILED');
});

test('graph and node runs: retry persistence increments retry counters', () => {
  const { repository, query } = createRegisteredRepository('run-retry');
  appendCreated(repository, 'run-retry');
  repository.appendEvent(event('run-retry', 'graph_run_started', 2));
  repository.appendEvent(event('run-retry', 'node_failed', 3, { code: 'TRANSIENT', message: 'try again' }, 'start', 1));
  repository.appendEvent(event('run-retry', 'node_retry_scheduled', 4, { attempt: 2, delayMs: 10, code: 'TRANSIENT' }, 'start', 1));

  assert.equal(query.inspectRetries('run-retry')[0].retryCount, 1);
});

test('graph and node runs: suspended-run persistence is projected', () => {
  const { repository, query } = createRegisteredRepository('run-suspended');
  appendCreated(repository, 'run-suspended');
  repository.appendEvent(event('run-suspended', 'graph_run_started', 2));
  repository.appendEvent(event('run-suspended', 'graph_run_suspended', 3, { reason: 'human_review' }, 'review', 1));

  assert.equal(query.getGraphRun('run-suspended')?.status, 'suspended');
  assert.equal(query.listNodeRuns('run-suspended', { limit: 10 }).items[0].status, 'suspended');
});

test('graph definitions: version records are immutable after registration', () => {
  const { repository } = createRegisteredRepository('graph-immutable');
  const changed = { ...basicGraph(), purpose: 'Changed purpose after registration' };

  expectKernelError(
    () => repository.registerGraphDefinition(TENANT_ID, changed),
    'GRAPH_DEFINITION_IMMUTABLE',
  );
});

test('human review: persistent task creation stores pending review projection', () => {
  const { repository, query } = createRegisteredRepository('review-create');
  createRun(repository, 'run-review-create');
  repository.createReviewTask(reviewTask('run-review-create'));

  assert.equal(query.listPendingReviews({ limit: 10 }).items[0].id, 'run-review-create-review');
});

test('human review: pending task survives restart before resolution', () => {
  const fixture = createRegisteredRepository('review-restart');
  createRun(fixture.repository, 'run-review-restart');
  fixture.repository.createReviewTask(reviewTask('run-review-restart'));

  const reopened = reopenRepository(fixture.filePath);

  assert.equal(reopened.query.listPendingReviews({ limit: 10 }).items[0].graphRunId, 'run-review-restart');
});

test('human review: authorized resolution resolves exactly once', () => {
  const { repository } = createRegisteredRepository('review-authorized');
  createRun(repository, 'run-review-authorized');
  repository.createReviewTask(reviewTask('run-review-authorized'));
  const resolved = repository.resolveReviewTask({
    graphRunId: 'run-review-authorized',
    taskId: 'run-review-authorized-review',
    action: 'approve',
    reviewerId: 'reviewer-1',
    reviewerRole: 'approver',
  });

  assert.equal(resolved.status, 'approved');
  assert.equal(resolved.resolvedBy, 'reviewer-1');
});

test('human review: unauthorized resolution is rejected', () => {
  const { repository } = createRegisteredRepository('review-unauthorized');
  createRun(repository, 'run-review-unauthorized');
  repository.createReviewTask(reviewTask('run-review-unauthorized'));

  expectKernelError(
    () => repository.resolveReviewTask({
      graphRunId: 'run-review-unauthorized',
      taskId: 'run-review-unauthorized-review',
      action: 'approve',
      reviewerId: 'reviewer-1',
      reviewerRole: 'viewer',
    }),
    'REVIEW_ROLE_REQUIRED',
  );
});

test('human review: duplicate concurrent resolution allows one winner', async () => {
  const { repository } = createRegisteredRepository('review-concurrent');
  createRun(repository, 'run-review-concurrent');
  repository.createReviewTask(reviewTask('run-review-concurrent'));

  const results = await Promise.allSettled([
    Promise.resolve().then(() => repository.resolveReviewTask({
      graphRunId: 'run-review-concurrent',
      taskId: 'run-review-concurrent-review',
      action: 'approve',
      reviewerId: 'reviewer-1',
      reviewerRole: 'approver',
    })),
    Promise.resolve().then(() => repository.resolveReviewTask({
      graphRunId: 'run-review-concurrent',
      taskId: 'run-review-concurrent-review',
      action: 'reject',
      reviewerId: 'reviewer-2',
      reviewerRole: 'approver',
    })),
  ]);

  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
});

test('human review: exactly-once resumption emits a single resume event after approval', async () => {
  const graph = reviewGraph();
  const fixture = createRegisteredRepository('review-resume-once', graph);
  const handlers = new NodeRegistry();
  handlers.registerNode('effect', () => ({ output: { ready: true } }));
  const executor = new GraphExecutor(
    compileGraph(graph),
    handlers,
    {
      events: new PersistentEventStore(fixture.repository),
      checkpoints: new PersistentCheckpointStore(fixture.repository),
    },
  );
  const suspended = await executor.start(
    {},
    {
      graphRunId: 'run-review-resume-once',
      initialState: { flag: false, log: [], result: 'pending' },
      now: fixedNow,
      id: deterministicIds('resume-a'),
    },
  );

  const reopened = reopenRepository(fixture.filePath);
  reopened.repository.registerGraphDefinition(TENANT_ID, graph);
  const secondExecutor = new GraphExecutor(
    compileGraph(graph),
    handlers,
    {
      events: new PersistentEventStore(reopened.repository),
      checkpoints: new PersistentCheckpointStore(reopened.repository),
    },
  );
  await secondExecutor.resolveReview(
    'run-review-resume-once',
    suspended.pendingReviews[0].id,
    { action: 'approve', reviewerId: 'reviewer-1', reviewerRole: 'approver' },
    { now: fixedNow, id: deterministicIds('resume-b') },
  );

  assert.equal(reopened.repository.listEvents('run-review-resume-once').filter((item) => item.type === 'graph_run_resumed').length, 1);
});

test('human review: task/run mismatch is rejected', () => {
  const { repository } = createRegisteredRepository('review-mismatch');
  createRun(repository, 'run-review-owner');
  repository.createReviewTask(reviewTask('run-review-owner', 'shared-review-task'));

  expectKernelError(
    () => repository.resolveReviewTask({
      graphRunId: 'run-review-other',
      taskId: 'shared-review-task',
      action: 'approve',
      reviewerId: 'reviewer-1',
      reviewerRole: 'approver',
    }),
    'REVIEW_TASK_RUN_MISMATCH',
  );
});

test('idempotency: persistent key registration stores acquired key', () => {
  const { repository } = createRegisteredRepository('idempotency-register');
  const result = repository.acquireIdempotencyKey({
    tenantId: TENANT_ID,
    graphRunId: 'run-idempotency-register',
    key: 'effect-key',
    payload: { request: 'neutral' },
  });

  assert.equal(result.acquired, true);
  assert.equal(result.record.status, 'acquired');
});

test('idempotency: duplicate key after restart does not reacquire', () => {
  const fixture = createRegisteredRepository('idempotency-restart');
  fixture.repository.acquireIdempotencyKey({
    tenantId: TENANT_ID,
    graphRunId: 'run-idempotency-restart',
    key: 'effect-key',
    payload: { request: 'neutral' },
  });

  const reopened = reopenRepository(fixture.filePath);
  const result = reopened.repository.acquireIdempotencyKey({
    tenantId: TENANT_ID,
    graphRunId: 'run-idempotency-restart',
    key: 'effect-key',
    payload: { request: 'neutral' },
  });

  assert.equal(result.acquired, false);
});

test('idempotency: conflicting payload under the same key is rejected', () => {
  const { repository } = createRegisteredRepository('idempotency-conflict');
  repository.acquireIdempotencyKey({
    tenantId: TENANT_ID,
    graphRunId: 'run-idempotency-conflict',
    key: 'effect-key',
    payload: { request: 'one' },
  });

  expectKernelError(
    () => repository.acquireIdempotencyKey({
      tenantId: TENANT_ID,
      graphRunId: 'run-idempotency-conflict',
      key: 'effect-key',
      payload: { request: 'two' },
    }),
    'IDEMPOTENCY_PAYLOAD_CONFLICT',
  );
});

test('idempotency: completed side effect remains protected after restart', () => {
  const fixture = createRegisteredRepository('idempotency-completed');
  fixture.repository.acquireIdempotencyKey({
    tenantId: TENANT_ID,
    graphRunId: 'run-idempotency-completed',
    key: 'effect-key',
    payload: { request: 'neutral' },
  });
  fixture.repository.completeIdempotencyKey(TENANT_ID, 'effect-key', 'side-effect-1');

  const reopened = reopenRepository(fixture.filePath);
  const result = reopened.repository.acquireIdempotencyKey({
    tenantId: TENANT_ID,
    graphRunId: 'run-idempotency-completed',
    key: 'effect-key',
    payload: { request: 'neutral' },
  });

  assert.equal(result.acquired, false);
  assert.equal(result.record.status, 'completed');
  assert.equal(result.record.sideEffectKey, 'side-effect-1');
});

test('idempotency: duplicate side-effect completion cannot change the completed key', () => {
  const { repository } = createRegisteredRepository('idempotency-side-effect-conflict');
  repository.acquireIdempotencyKey({
    tenantId: TENANT_ID,
    graphRunId: 'run-idempotency-side-effect-conflict',
    key: 'effect-key',
    payload: { request: 'neutral' },
  });
  repository.completeIdempotencyKey(TENANT_ID, 'effect-key', 'side-effect-1');

  expectKernelError(
    () => repository.completeIdempotencyKey(TENANT_ID, 'effect-key', 'side-effect-2'),
    'DUPLICATE_SIDE_EFFECT',
  );
});

test('idempotency: concurrent acquisition of the same key has one acquirer', async () => {
  const { repository } = createRegisteredRepository('idempotency-concurrent');
  const results = await Promise.allSettled([
    Promise.resolve().then(() => repository.acquireIdempotencyKey({
      tenantId: TENANT_ID,
      graphRunId: 'run-idempotency-concurrent',
      key: 'effect-key',
      payload: { request: 'neutral' },
    })),
    Promise.resolve().then(() => repository.acquireIdempotencyKey({
      tenantId: TENANT_ID,
      graphRunId: 'run-idempotency-concurrent',
      key: 'effect-key',
      payload: { request: 'neutral' },
    })),
  ]);

  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 2);
  assert.equal(results.filter((result) => result.status === 'fulfilled' && result.value.acquired).length, 1);
});

test('accounting: token accumulation is persisted per run', () => {
  const { repository } = createRegisteredRepository('accounting-token');
  repository.recordUsage(usageRecord('run-accounting-token', 'node-1', 5, '0'));
  repository.recordUsage(usageRecord('run-accounting-token', 'node-2', 7, '0'));

  assert.equal(repository.usageSummary('run-accounting-token').tokens, 12);
});

test('accounting: financial cost accumulation uses micros', () => {
  const { repository } = createRegisteredRepository('accounting-cost');
  repository.recordUsage(usageRecord('run-accounting-cost', 'node-1', 0, '1.250001'));
  repository.recordUsage(usageRecord('run-accounting-cost', 'node-2', 0, '2.000002'));

  assert.equal(microsToDecimal(repository.usageSummary('run-accounting-cost').costMicros), '3.250003');
});

test('accounting: warning persistence is queryable from event projections', () => {
  const { repository } = createRegisteredRepository('accounting-warning');
  appendCreated(repository, 'run-accounting-warning');
  repository.appendEvent(event('run-accounting-warning', 'budget_warning', 2, { dimension: 'tokens', value: 8, limit: 10 }, 'start', 1));

  assert.equal(repository.documentSnapshot().usageRecords[0].reason, 'budget_warning');
});

test('accounting: exceeded-budget persistence is queryable from event projections', () => {
  const { repository } = createRegisteredRepository('accounting-exceeded');
  appendCreated(repository, 'run-accounting-exceeded');
  repository.appendEvent(event('run-accounting-exceeded', 'budget_exceeded', 2, { dimension: 'cost', value: 11, limit: 10 }, 'start', 1));

  assert.equal(repository.documentSnapshot().usageRecords[0].reason, 'budget_exceeded');
});

test('accounting: usage survives repository restart', () => {
  const fixture = createRegisteredRepository('accounting-restart');
  fixture.repository.recordUsage(usageRecord('run-accounting-restart', 'node-1', 9, '0.50'));

  const reopened = reopenRepository(fixture.filePath);

  assert.equal(reopened.repository.usageSummary('run-accounting-restart').tokens, 9);
  assert.equal(microsToDecimal(reopened.repository.usageSummary('run-accounting-restart').costMicros), '0.5');
});

test('accounting: exact decimal handling preserves micros without binary floating point authority', () => {
  assert.equal(decimalToMicros('0.000001'), '1');
  assert.equal(decimalToMicros('123.456789'), '123456789');
  assert.equal(microsToDecimal('123456789'), '123.456789');
});

test('accounting: per-node and per-run aggregation are deterministic', () => {
  const { repository, query } = createRegisteredRepository('accounting-aggregate');
  repository.recordUsage(usageRecord('run-accounting-aggregate', 'node-a', 3, '1'));
  repository.recordUsage(usageRecord('run-accounting-aggregate', 'node-a', 2, '0.25'));
  repository.recordUsage(usageRecord('run-accounting-aggregate', 'node-b', 5, '0.75'));
  const byNode = query.usageByNode('run-accounting-aggregate');

  assert.equal(repository.usageSummary('run-accounting-aggregate').tokens, 10);
  assert.equal(byNode['node-a'].tokens, 5);
  assert.equal(microsToDecimal(byNode['node-a'].costMicros), '1.25');
});

test('query services: filtering by status, graph identifier, version, and tenant works', () => {
  const { repository, query } = createRegisteredRepository('query-filter');
  createRun(repository, 'run-query-created');
  createRun(repository, 'run-query-running', basicGraph(), 'running');

  assert.deepEqual(query.listGraphRuns({ status: 'running', graphId: basicGraph().id, graphVersion: '1.0.0', tenantId: TENANT_ID }, { limit: 10 }).items.map((run) => run.graphRunId), [
    'run-query-running',
  ]);
});

test('query services: deterministic sorting orders by created time then run ID', () => {
  let currentNow = fixedNow();
  const fixture = createRegisteredRepository('query-sort', basicGraph(), () => currentNow);
  createRun(fixture.repository, 'run-query-b');
  createRun(fixture.repository, 'run-query-a');
  currentNow = laterNow();
  createRun(fixture.repository, 'run-query-c');

  assert.deepEqual(fixture.query.listGraphRuns({}, { limit: 10 }).items.map((run) => run.graphRunId), [
    'run-query-a',
    'run-query-b',
    'run-query-c',
  ]);
});

test('query services: pagination is explicit and deterministic', () => {
  const { repository, query } = createRegisteredRepository('query-pagination');
  createRun(repository, 'run-query-page-a');
  createRun(repository, 'run-query-page-b');
  createRun(repository, 'run-query-page-c');

  const first = query.listGraphRuns({}, { limit: 2 });
  const second = query.listGraphRuns({}, { limit: 2, cursor: first.nextCursor });

  assert.deepEqual(first.items.map((run) => run.graphRunId), ['run-query-page-a', 'run-query-page-b']);
  assert.deepEqual(second.items.map((run) => run.graphRunId), ['run-query-page-c']);
});

test('query services: empty results return an empty page', () => {
  const { query } = createRegisteredRepository('query-empty');

  assert.deepEqual(query.filterByStatus('completed', { limit: 10 }).items, []);
});

test('query services: nonexistent run returns undefined views', () => {
  const { query } = createRegisteredRepository('query-missing');

  assert.equal(query.getGraphRun('missing-run'), undefined);
  assert.equal(query.getCurrentState('missing-run'), undefined);
  assert.equal(query.getLatestCheckpoint('missing-run'), undefined);
});

test('query services: timeline ordering follows event sequence', () => {
  const { repository, query } = createRegisteredRepository('query-timeline');
  appendCreated(repository, 'run-query-timeline');
  repository.appendEvent(event('run-query-timeline', 'graph_run_started', 2));
  repository.appendEvent(event('run-query-timeline', 'node_scheduled', 3, {}, 'start', 1));

  assert.deepEqual(query.readTimeline('run-query-timeline', { limit: 10 }).items.map((item) => item.sequence), [1, 2, 3]);
});

test('query services: pending-review projection is returned through typed queries', () => {
  const { repository, query } = createRegisteredRepository('query-review');
  createRun(repository, 'run-query-review');
  repository.createReviewTask(reviewTask('run-query-review'));

  assert.equal(query.listPendingReviews({ limit: 10 }).items[0].gateId, 'phase2-review');
});

test('query services: failure projection returns failed nodes only', () => {
  const { repository, query } = createRegisteredRepository('query-failure');
  appendCreated(repository, 'run-query-failure');
  repository.appendEvent(event('run-query-failure', 'node_failed', 2, { code: 'FAILED', message: 'failed' }, 'start', 1));

  assert.deepEqual(query.inspectFailures('run-query-failure').map((node) => node.nodeId), ['start']);
});

test('query services: usage projection returns token and financial usage', () => {
  const { repository, query } = createRegisteredRepository('query-usage');
  repository.recordUsage(usageRecord('run-query-usage', 'node-a', 4, '1.5'));

  assert.equal(query.inspectUsage('run-query-usage').tokens, 4);
  assert.equal(microsToDecimal(query.inspectUsage('run-query-usage').costMicros), '1.5');
});

test('query services: model and tool call inspection returns deterministic records', () => {
  const { repository, query } = createRegisteredRepository('query-calls');
  appendCreated(repository, 'run-query-calls');
  repository.appendEvent(event('run-query-calls', 'model_call_completed', 2, { callId: 'call-model', provider: 'fake', tokenUsage: 2, cost: 0.1 }, 'start', 1));
  repository.appendEvent(event('run-query-calls', 'tool_call_completed', 3, { callId: 'call-tool', provider: 'fake-tool', tokenUsage: 0, cost: 0.2 }, 'start', 1));

  assert.deepEqual(query.inspectCalls('run-query-calls').map((call) => call.callId), ['call-model', 'call-tool']);
});

test('query services: policy decision inspection returns policy events', () => {
  const { repository, query } = createRegisteredRepository('query-policy');
  appendCreated(repository, 'run-query-policy');
  repository.appendEvent(event('run-query-policy', 'policy_decision', 2, { subjectId: 'start', allowed: true, code: 'ALLOWED', reason: 'test' }, 'start', 1));

  assert.equal(query.inspectPolicyDecisions('run-query-policy')[0].payload.code, 'ALLOWED');
});

test('query services: idempotency inspection is tenant-scoped and paginated', () => {
  const { repository, query } = createRegisteredRepository('query-idempotency');
  repository.acquireIdempotencyKey({ tenantId: TENANT_ID, graphRunId: 'run-query-idempotency', key: 'b-key', payload: { ok: true } });
  repository.acquireIdempotencyKey({ tenantId: TENANT_ID, graphRunId: 'run-query-idempotency', key: 'a-key', payload: { ok: true } });

  assert.deepEqual(query.inspectIdempotencyRecords(TENANT_ID, { limit: 1 }).items.map((record) => record.key), ['a-key']);
});

test('health checks: initialized repository reports healthy readiness', () => {
  const { repository } = createRegisteredRepository('health-ready');

  assert.equal(checkPersistenceHealth(repository).status, 'healthy');
  assert.equal(checkReadiness(repository).status, 'healthy');
});

test('telemetry: correlation propagation is preserved in structured logs', () => {
  const telemetry = new GraphTelemetry(new InMemoryStructuredLogger(), new InMemoryTracer(), fixedNow);
  telemetry.recordEvent(event('run-telemetry-correlation', 'graph_run_started', 1));

  assert.equal(telemetry.logs()[0].correlationId, 'corr-run-telemetry-correlation');
});

test('telemetry: causation propagation is preserved in structured logs', () => {
  const telemetry = new GraphTelemetry(new InMemoryStructuredLogger(), new InMemoryTracer(), fixedNow);
  telemetry.recordEvent(event('run-telemetry-causation', 'node_started', 2, {}, 'start', 1));

  assert.equal(telemetry.logs()[0].causationId, 'run-telemetry-causation:cause-1');
});

test('telemetry: structured log redaction removes sensitive payload fields', () => {
  const redacted = redactJson({
    safe: 'visible',
    token: 'secret-token',
    nested: { password: 'hidden', safe: 'nested-visible' },
  });

  assert.deepEqual(redacted, {
    safe: 'visible',
    token: '[REDACTED]',
    nested: { password: '[REDACTED]', safe: 'nested-visible' },
  });
});

test('telemetry: span creation emits OpenTelemetry-compatible span fields', () => {
  const telemetry = new GraphTelemetry(new InMemoryStructuredLogger(), new InMemoryTracer(), fixedNow);
  telemetry.recordEvent(event('run-telemetry-span', 'node_completed', 1, { output: { ok: true } }, 'start', 1));
  const span = telemetry.spans()[0];

  assert.equal(span.name, 'graph.node_completed');
  assert.equal(span.traceId, 'corr-run-telemetry-span');
  assert.equal(span.status, 'ok');
});

test('telemetry: failure telemetry is logged as an error span', () => {
  const telemetry = new GraphTelemetry(new InMemoryStructuredLogger(), new InMemoryTracer(), fixedNow);
  telemetry.recordEvent(event('run-telemetry-failure', 'node_failed', 1, { code: 'FAILED', message: 'failed' }, 'start', 1));

  assert.equal(telemetry.logs()[0].level, 'error');
  assert.equal(telemetry.spans()[0].status, 'error');
});

test('telemetry: sensitive state payload is not logged by default', () => {
  const telemetry = new GraphTelemetry(new InMemoryStructuredLogger(), new InMemoryTracer(), fixedNow);
  telemetry.recordEvent(event('run-telemetry-state', 'checkpoint_created', 1, {
    state: { secret: 'do-not-log', result: 'ok' },
    input: { value: 'hidden' },
    output: { value: 'hidden' },
  }));

  assert.equal(telemetry.logs()[0].attributes.state, '[REDACTED]');
  assert.equal(telemetry.logs()[0].attributes.input, '[REDACTED]');
  assert.equal(telemetry.logs()[0].attributes.output, '[REDACTED]');
});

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
      if (error instanceof Error) console.error(error.stack ?? error.message);
      else console.error(error);
    }
  }

  console.log(`Graph persistence tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
