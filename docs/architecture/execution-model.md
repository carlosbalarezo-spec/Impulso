# Execution Model

## Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Created
    Created --> Started
    Started --> NodeScheduled
    NodeScheduled --> NodeRunning
    NodeRunning --> StatePatchProposed
    StatePatchProposed --> StatePatchCommitted
    StatePatchCommitted --> NodeCompleted
    NodeRunning --> NodeFailed
    NodeFailed --> RetryScheduled
    RetryScheduled --> NodeScheduled
    NodeCompleted --> Suspended
    Suspended --> Resumed
    Resumed --> NodeScheduled
    NodeCompleted --> Completed
    NodeFailed --> Failed
    Started --> Cancelled
    Completed --> [*]
    Failed --> [*]
    Cancelled --> [*]
```

## Execution Authority

The graph executor schedules nodes according to a compiled graph version. A node
receives typed input, scoped state projection, capability constraints, budget,
timeout, and idempotency context. A node returns typed output, artifacts, and
proposed state patches. It does not directly mutate graph state.

## Event Model

Required event types include:

- graph_run_created
- graph_run_started
- graph_run_suspended
- graph_run_resumed
- graph_run_completed
- graph_run_failed
- graph_run_cancelled
- node_scheduled
- node_started
- node_completed
- node_failed
- retry_scheduled
- timeout_triggered
- checkpoint_created
- checkpoint_restored
- model_call_requested
- model_call_completed
- model_call_failed
- tool_call_requested
- tool_call_completed
- tool_call_failed
- state_patch_proposed
- state_patch_committed
- review_requested
- review_resolved
- budget_warning_raised
- budget_exceeded
- artifact_created
- policy_decision_recorded

Every event contains event ID, event type, graph run ID, graph identifier, graph
version, optional node run ID, sequence number, timestamp, actor, causation ID,
correlation ID, payload schema version, validated payload, and integrity hash
when appropriate.

## Deterministic Ordering

Within a graph run, event sequence numbers are strictly increasing. Parallel
branches may run concurrently, but their committed events receive deterministic
sequence numbers at the event store boundary. Tests must prove ordering,
idempotent replay, and projection determinism.

## State Projection

Current graph state is a materialized projection from append-only events.
Projection rebuilds must produce the same state for the same ordered event log.

State patch commits require:

- previous state version;
- validated patch;
- reducer or patch strategy identifier;
- resulting state version;
- actor and node;
- causation and correlation IDs.

## Suspension and Recovery

Human review, budget exhaustion, configuration requirements, and recoverable
tool/model failures can suspend a graph run. Suspension is durable and includes
resume conditions. Resumption emits graph_run_resumed and continues from the
last checkpoint without replaying completed external side effects.

## Side Effects

Side effects are explicit node outputs. A side effect must have an idempotency
key, a read-before-write check, or a compensation strategy. A completed external
side effect is recorded before any retry can be scheduled.

## Phase Boundary

This model is a proposal for Phase 1. No functional executor is implemented in
Phase 0.
