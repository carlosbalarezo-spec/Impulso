# ADR-001: Agentic Graph Foundation

Status: Accepted for Phase 0 architecture

Date: 2026-08-04

## Context

IMPULSO is intended to become a multi-profile platform for identity discovery,
editorial evaluation, script development, audiovisual production, QA,
publication, and learning. The risk is that such a system becomes a set of
loosely coordinated autonomous agents with implicit state, hidden delegation,
unclear provenance, and unsafe side effects.

The repository currently contains a sports editorial/video application with
useful deterministic policies and workflow-specific orchestration, but it is not
a generic graph kernel.

## Decision

IMPULSO will be founded on typed, stateful, observable execution graphs.

Agents are constrained workers assigned to graph nodes. They do not own workflow
control flow, create hidden delegation, mutate state directly, or decide
approval bypasses. The graph owns execution order, branching, parallelism,
joins, retries, budgets, checkpoints, suspension, human approvals, failure
propagation, recovery, auditability, provenance, and termination.

Every meaningful business process must be represented as a versioned graph
definition. A graph version is immutable after use. A graph run references the
exact graph version under which it began.

## Consequences

Positive:

- deterministic workflow structure;
- stronger auditability and provenance;
- enforceable human approval gates;
- testable state transitions and event ordering;
- safer model/tool access through capability contracts;
- clearer migration path from legacy workflow code.

Negative:

- more upfront schema and contract design;
- slower initial feature delivery;
- need to build or wrap a graph kernel before business workflows;
- more explicit persistence and observability requirements.

## Alternatives Considered

Autonomous agent swarm:

- Rejected because implicit coordination, hidden state, and unclear delegation
  conflict with auditability and approval requirements.

Direct adoption of a third-party graph runtime:

- Deferred. A runtime may be evaluated, but IMPULSO domain contracts must remain
  provider-neutral behind internal interfaces such as GraphCompiler,
  GraphExecutor, StateStore, EventStore, CheckpointStore, NodeRegistry, and
  CapabilityRegistry.

Keep extending the existing video pipeline:

- Rejected as foundation. The video implementation has adaptable patterns, but
  it is workflow-specific and cannot be treated as the system architecture.

Microservices first:

- Rejected for early phases. A modular monolith with explicit boundaries is a
  better fit until operational evidence justifies extraction.

## Exit Strategy

If a third-party graph runtime becomes useful, it must sit behind internal
interfaces and pass IMPULSO contract tests. Graph definitions, event records,
state patches, review tasks, and provenance records remain owned by IMPULSO.
