# Phase 1 Requirement-To-Test Matrix

Validation command:

```text
npm.cmd run test:graph-kernel
Graph kernel tests: 97 passed, 0 failed.
```

## Graph Compiler Validation

| Requirement | Test name | Result |
| --- | --- | --- |
| Invalid graph baseline | `compiler rejects invalid graphs before runtime execution` | Passed |
| Missing entry node field | `compiler validation: missing entry node field is rejected` | Passed |
| Unknown entry node | `compiler validation: unknown entry node is rejected` | Passed |
| Missing terminal node list | `compiler validation: missing terminal node list is rejected` | Passed |
| Unknown terminal node | `compiler validation: unknown terminal node is rejected` | Passed |
| Unreachable node | `compiler validation: unreachable node is rejected` | Passed |
| Illegal cycle | `compiler validation: illegal cycle is rejected` | Passed |
| Explicitly allowed cycle | `compiler validation: explicitly allowed cycle compiles` | Passed |
| Invalid join configuration | `compiler validation: invalid join configuration is rejected` | Passed |
| Incompatible node input/output schemas | `compiler validation: incompatible node input/output schemas are rejected` | Passed |
| Invalid retry policy | `compiler validation: invalid retry policy is rejected` | Passed |
| Invalid timeout policy | `compiler validation: invalid timeout policy is rejected` | Passed |
| Duplicate edge identifier | `compiler validation: duplicate edge identifier is rejected` | Passed |

## State Validation

| Requirement | Test name | Result |
| --- | --- | --- |
| Typed patches and replay baseline | `linear execution applies typed state patches and replays append-only events` | Passed |
| Stale revisions and unauthorized paths | `state patches reject stale revisions and unauthorized paths` | Passed |
| Invalid initial state | `state validation: invalid initial state is rejected` | Passed |
| Invalid patch value type | `state validation: invalid patch value type is rejected` | Passed |
| Invalid append target | `state validation: invalid append target is rejected` | Passed |
| Schema-version mismatch | `state validation: schema-version mismatch is rejected` | Passed |
| Deterministic reconstruction from longer patch sequence | `state validation: longer patch sequence reconstructs deterministically` | Passed |

## Routing

| Requirement | Test name | Result |
| --- | --- | --- |
| Conditional routing baseline | `conditional routing selects the matching transition only` | Passed |
| True branch | `conditional routing: true branch is selected` | Passed |
| False branch | `conditional routing: false branch is selected` | Passed |
| No matching edge | `conditional routing: no matching edge fails the graph` | Passed |
| Multiple matching edges when node is not a branch | `conditional routing: multiple matching edges fail when node is not a branch` | Passed |

## Branching And Joins

| Requirement | Test name | Result |
| --- | --- | --- |
| Deterministic all-join baseline | `parallel branches execute in deterministic edge order and converge through an all-join` | Passed |
| Successful all-join | `branching and joins: successful all-join completes` | Passed |
| Branch failure with `fail_graph` | `branching and joins: branch failure with fail_graph fails the graph` | Passed |
| Branch failure with allowed alternative policy | `branching and joins: branch failure can continue when policy allows an alternative` | Passed |
| Deterministic join input | `branching and joins: join input is deterministic by edge order` | Passed |
| Logical fan-out is not actual concurrency | `branching and joins: logical fan-out is deterministic and not concurrent execution` | Passed |

## Retries

| Requirement | Test name | Result |
| --- | --- | --- |
| Retry baseline | `retry policy records deterministic backoff and stops at configured limits` | Passed |
| Exact `maxAttempts` definition | `retries: maxAttempts means retries after the initial attempt` | Passed |
| Exact handler invocation count | `retries: exact handler invocation count is enforced` | Passed |
| Backoff sequence | `retries: backoff sequence is deterministic` | Passed |
| Non-retryable error | `retries: non-retryable error does not retry` | Passed |
| Retry exhaustion | `retries: retry exhaustion fails the graph` | Passed |
| Node-level policy overrides graph-level policy | `retries: node-level policy overrides graph-level policy` | Passed |

## Timeouts And Cancellation

| Requirement | Test name | Result |
| --- | --- | --- |
| Timeout retry baseline | `timeouts abort running nodes and propagate failure after retry budget is exhausted` | Passed |
| Timeout with fail policy | `timeouts and cancellation: timeout with fail policy does not retry` | Passed |
| Timeout with retry policy | `timeouts and cancellation: timeout with retry policy retries before failure` | Passed |
| Cancellation while node actively executes | `timeouts and cancellation: cancellation while a node is actively executing aborts the signal` | Passed |
| AbortSignal propagation | `timeouts and cancellation: AbortSignal propagation reaches handlers` | Passed |
| No completion after cancellation | `timeouts and cancellation: cancellation while a node is actively executing aborts the signal` | Passed |

## Events And Replay

| Requirement | Test name | Result |
| --- | --- | --- |
| Event ordering baseline | `event store enforces deterministic event order and duplicate side-effect prevention` | Passed |
| Sequence numbers | `events and replay: sequence numbers are contiguous` | Passed |
| Causation IDs | `events and replay: causation IDs connect events after the first event` | Passed |
| Correlation IDs | `events and replay: correlation IDs are stable for a run` | Passed |
| Duplicate completion rejection | `events and replay: duplicate completion is rejected` | Passed |
| Invalid replay ordering | `events and replay: invalid replay ordering is rejected` | Passed |
| Replay from complete history | `events and replay: complete history reconstructs state` | Passed |
| Replay from checkpoint plus subsequent events | `events and replay: checkpoint plus subsequent events reconstructs state` | Passed |

## Checkpoints

| Requirement | Test name | Result |
| --- | --- | --- |
| Shared in-memory restore baseline | `shared in-memory suspension can restore from checkpoint and continue in a new executor instance` | Passed |
| Missing checkpoint | `checkpoint semantics: missing checkpoint is rejected` | Passed |
| Corrupted checkpoint | `checkpoint semantics: corrupted checkpoint is rejected` | Passed |
| Graph-version mismatch | `checkpoint semantics: graph-version mismatch is rejected` | Passed |
| Newly constructed executor restore | `checkpoint semantics: restoration uses a newly constructed executor` | Passed |

## Idempotency

| Requirement | Test name | Result |
| --- | --- | --- |
| Side-effect baseline | `side-effect keys and fake tool idempotency prevent duplicate external work` | Passed |
| Duplicate node execution request | `idempotency: duplicate graph start request does not re-execute completed nodes` | Passed |
| Duplicate tool call | `idempotency: duplicate tool call returns cached response` | Passed |
| Duplicate side-effect key | `idempotency: duplicate side-effect key records only one side effect` | Passed |
| Checkpoint recovery without replaying completed side effect | `idempotency: checkpoint recovery does not replay a completed side effect` | Passed |

## Human Review

| Requirement | Test name | Result |
| --- | --- | --- |
| Review baseline | `human review supports revision, approval resumption, rejection, and cancellation` | Passed |
| Authorized approval | `human review: authorized approval completes the run` | Passed |
| Unauthorized reviewer role | `human review: unauthorized reviewer role is rejected` | Passed |
| Duplicate resolution | `human review: duplicate resolution is rejected` | Passed |
| Unknown review task | `human review: unknown review task is rejected` | Passed |
| Review task belonging to another run | `human review: review task belonging to another run is rejected` | Passed |
| Approval | `human review: approval resumes exactly once` | Passed |
| Rejection | `human review: rejection fails the run` | Passed |
| Revision request | `human review: revision request remains suspended` | Passed |
| Cancellation | `human review: cancellation cancels the run` | Passed |
| Resumption exactly once | `human review: approval resumes exactly once` | Passed |

## Budgets

| Requirement | Test name | Result |
| --- | --- | --- |
| Budget baseline | `budgets emit warnings, enforce limits, and surface observability state` | Passed |
| Token warning | `budgets: token warning is emitted at warning threshold` | Passed |
| Token exceeded | `budgets: token exceeded fails the graph` | Passed |
| Financial-cost warning | `budgets: financial-cost warning is emitted at warning threshold` | Passed |
| Financial-cost exceeded | `budgets: financial-cost exceeded fails the graph` | Passed |
| Combined token and cost limits | `budgets: combined token and cost limits are evaluated` | Passed |
| Exact boundary behavior | `budgets: exact boundary at max is not exceeded` | Passed |

## Adapters

| Requirement | Test name | Result |
| --- | --- | --- |
| Model integration baseline | `deterministic fake model adapter and tracing events are projected for observability` | Passed |
| Deterministic model success | `adapters: deterministic model success returns scripted output` | Passed |
| Deterministic tool success | `adapters: deterministic tool success returns scripted output` | Passed |
| Model failure | `adapters: model failure is deterministic` | Passed |
| Tool failure | `adapters: tool failure is deterministic for missing tool` | Passed |
| Adapter timeout | `adapters: adapter timeout propagates AbortSignal cancellation` | Passed |
| Malformed model output | `adapters: malformed model output is rejected` | Passed |
| Malformed tool output | `adapters: malformed tool output is rejected` | Passed |

## Observability

| Requirement | Test name | Result |
| --- | --- | --- |
| Observability baseline | `deterministic fake model adapter and tracing events are projected for observability` | Passed |
| Active nodes | `observability: active nodes are projected from started-but-unfinished events` | Passed |
| Completed nodes | `observability: completed nodes are projected` | Passed |
| Pending nodes | `observability: pending nodes are projected from scheduled-but-not-started events` | Passed |
| Pending reviews | `observability: pending reviews are projected` | Passed |
| Retries | `observability: retries are projected` | Passed |
| Failures | `observability: failures are projected` | Passed |
| Token usage | `observability: token usage and financial cost are projected` | Passed |
| Financial cost | `observability: token usage and financial cost are projected` | Passed |
| Traces | `observability: traces are projected` | Passed |
| Policy decisions | `observability: policy decisions are projected` | Passed |
| Terminal status | `observability: terminal status is projected` | Passed |

## Additional Policy Coverage

| Requirement | Test name | Result |
| --- | --- | --- |
| Capability policy decisions | `capability registry resolves policy decisions and blocks prohibited integrations` | Passed |
