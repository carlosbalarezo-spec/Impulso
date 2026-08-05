# ADR-004: Repeatable Graph Nodes And Review Resumption

Status: Accepted for Phase 3 implementation

Date: 2026-08-04

## Context

Phase 1 proved deterministic execution for acyclic technical graphs. Its event
stores reject a second completion for the same node ID, checkpoints track nodes
as a set, and `request_revision` deliberately leaves a run suspended. The
authorized Profile Anamnesis graph requires two explicit cycles: repeated
question/answer analysis and repeated identity review after a revision.

Implementing those cycles outside the Graph Kernel would make application code
the workflow authority and conflict with ADR-001, the Phase 3 entry contract,
and durable ReviewTask requirements.

## Decision

Extend the kernel backward-compatibly with opt-in repeatable node semantics:

- `NodeDefinition.repeatable` defaults to false;
- each execution receives a monotonically increasing execution ordinal and a
  distinct `nodeRunId`;
- duplicate completion remains prohibited per `nodeRunId`, while an explicitly
  repeatable node may complete more than once in one graph run;
- checkpoints persist execution ordinals and consumed review decisions;
- `resumeOnActions` allows a node to declare that `request_revision` resumes
  into graph routing; the existing default remains durable suspension;
- dynamic review actions/role/gate values are accepted only from validated
  human-review node input and must remain within the node's declared bounds.

The Phase 3 graph is compiled by the existing compiler and executed by the
existing executor using Phase 2 event and checkpoint stores. No independent
workflow state machine is introduced.

## Consequences

Positive:

- Anamnesis and revision loops remain explicit, versioned, replayable, and
  observable.
- Every repeat execution has distinct node-run provenance and accounting.
- Existing Phase 1 graphs and request-revision behavior are unchanged unless
  they opt in.

Negative:

- Checkpoint shape gains backward-compatible optional execution metadata.
- Event-store duplicate-completion validation becomes node-run-aware.
- Cyclic graph tests must prove restoration and no duplicate side effects.

## Alternatives Rejected

- Application-service loop: rejected because UI/application code would choose
  workflow statuses and next nodes.
- One GraphRun per answer: rejected because it fragments the interview,
  budgets, checkpoints, evidence, and exact graph provenance.
- Hidden recursion inside one node: rejected because questions, analysis,
  retries, and review gates would not be separately observable.

## Exit Strategy

If a future runtime replaces the internal executor, it must preserve these
repeatable-node, per-execution provenance, checkpoint, review, and idempotency
contract tests behind the Graph Kernel interfaces.

