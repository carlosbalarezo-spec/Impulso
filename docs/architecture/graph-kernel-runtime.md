# Graph Kernel Runtime

## Purpose

Phase 1 turns the Phase 0 graph architecture into a reusable runtime kernel. The kernel is intentionally domain-neutral: it can compile, validate, execute, suspend, resume, replay, and observe technical graphs, but it does not implement Profile Anamnesis, editorial workflows, video orchestration, external providers, APIs, UI, or persistence beyond in-memory contracts.

## Boundary

Included in `src/lib/graph-kernel`:

- graph definition, node, edge, capability, state, review, budget, checkpoint, and event types;
- runtime graph validation and compilation;
- node and capability registries;
- typed JSON state with validated patches;
- append-only execution events;
- deterministic in-memory event and checkpoint stores;
- graph execution state machine;
- conditional routing;
- deterministic logical branch fan-out and deterministic joins;
- retry limits and deterministic backoff eventing;
- timeout handling through `AbortSignal`;
- cancellation;
- failure propagation;
- idempotent side-effect recording and duplicate prevention;
- checkpoint-based suspension and resumption through shared in-memory stores;
- human review tasks with approval, rejection, revision request, and cancellation;
- token and cost budget enforcement;
- policy decisions for capability/tool use;
- deterministic fake model and tool adapters for tests;
- tracing events and observability projection.

Excluded from Phase 1:

- business workflow definitions and fixtures;
- Profile Anamnesis execution;
- identity generation;
- Continuous Discovery;
- editorial evaluation;
- script generation;
- production planning;
- media QA;
- publication;
- analytics;
- real model, tool, media, or provider integrations;
- graph-run APIs, dashboards, durable production databases, and operator UX.

## Module Map

- `types.ts`: kernel contracts and error types.
- `validation.ts`: graph shape validation and runtime value-schema validation.
- `compiler.ts`: graph compilation, reachability checks, terminal checks, join checks, cycle checks, and capability policy enforcement.
- `registry.ts`: node-handler and capability registries.
- `state.ts`: JSON-pointer reads, typed state creation, patch validation, patch application, and event replay.
- `events.ts`: event construction, event type validation, and JSON payload normalization.
- `stores.ts`: event-store and checkpoint-store interfaces plus deterministic in-memory implementations.
- `executor.ts`: run lifecycle, node execution, retries, timeouts, routing, branch/join handling, review suspension/resolution, budget enforcement, side-effect idempotency, cancellation, checkpoints, and restore.
- `adapters.ts`: deterministic fake model and fake tool adapters.
- `observability.ts`: event-derived run projection for status, timeline, review, budget, retry, policy, trace, side-effect, and checkpoint views.
- `index.ts`: public kernel export surface.

## Runtime Flow

1. `compileGraph` validates the definition shape, node/edge references, entry and terminal nodes, reachability, cycle policy, join definitions, and capability-policy decisions.
2. `GraphExecutor.start` validates input, creates typed graph state, appends run-start events, emits allowed capability policy decisions, and begins execution at the entry node.
3. Each node is scheduled, started, executed, validated, patched, costed, checkpointed, and completed through append-only events.
4. Conditional edges read from state, node output, or review decision payloads.
5. Multiple selected outgoing edges are allowed only from explicit `branch` nodes. They are treated as deterministic logical fan-out and are executed in edge order until they converge at one join.
6. Joins enforce their `waitFor` policy before continuing.
7. Failures propagate to the graph unless retry, suspension, or review policy says otherwise.
8. Human-review nodes create pending review tasks and suspend the run. Approval resumes, rejection fails, revision keeps the task suspended, and cancellation cancels the run.
9. Checkpoints capture run status, state, completed nodes, outputs, pending reviews, review decisions, side-effect keys, budget usage, and resume targets.
10. `replayStateFromEvents` reconstructs graph state from the initial state and append-only patch events.
11. `projectGraphRun` builds an observability view from events without mutating runtime state.

## Acceptance Criteria

The Phase 1 kernel is accepted when:

- invalid graphs are rejected before execution;
- schema-defined input, output, and graph state values are validated at runtime;
- schema references from Phase 0 remain proposal artifacts and are not bypassed by business-specific runtime assumptions;
- state mutations require explicit allowed JSON-pointer paths;
- stale state patches fail;
- execution events are append-only, ordered, and duplicate-protected;
- replay reconstructs state from events;
- checkpoints can suspend and restore a run;
- conditional routing selects expected paths;
- branch fan-out and joins are deterministic;
- retry limits and backoff are recorded;
- timeouts abort work and propagate failure after retry exhaustion;
- cancellation records terminal cancellation state;
- human review supports approval, rejection, revision request, and cancellation;
- budgets emit warnings and enforce limits;
- side-effect keys prevent duplicate external work;
- deterministic fake adapters support kernel tests without real providers;
- observability projection summarizes runtime state from events;
- `npm.cmd run test:graph-kernel`, `npm.cmd run lint:graph-kernel`, `npx.cmd tsc --noEmit --pretty false`, and `npm.cmd run build` complete without Phase 1 regressions.

## Parallelism Semantics

The Phase 1 kernel implements deterministic logical fan-out, not actual concurrent handler execution. When a `branch` node selects multiple outgoing edges, the executor evaluates branch paths serially in deterministic edge order and joins their outputs into a stable `branches` array. The kernel does not claim race handling, concurrent state conflict detection, or real worker-level parallelism.

## Retry Semantics

`maxAttempts` means retry attempts after the initial handler invocation. For example, `maxAttempts: 2` allows up to three handler invocations: the initial attempt plus two retries. Backoff is deterministic and recorded in `node_retry_scheduled` events.

## Checkpoint Persistence Limitation

The provided `InMemoryEventStore` and `InMemoryCheckpointStore` are not process-durable persistence. They support resumption through shared in-memory stores within the same process or test harness. Production durable storage, process recovery, database persistence, graph-run APIs, and operator dashboards remain outside Phase 1 and require explicit Phase 2 authorization.

## Schema And Runtime Alignment

No material contradiction was found between Phase 0 schema proposals and this Phase 1 kernel boundary. The Phase 0 schemas remain non-executable architecture contracts. Phase 1 introduces typed runtime contracts that preserve the same concepts while staying generic and independent from business workflows.

No new ADR is required for Phase 1 closure because the implementation does not reverse, narrow, or contradict the accepted graph-first architecture decision in `docs/adr/ADR-001-agentic-graph-foundation.md`.
