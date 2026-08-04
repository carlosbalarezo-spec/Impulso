# Graph Engineering Principles

## Doctrine

The graph is the architecture. Agents are constrained workers assigned to graph
nodes. They do not own workflow control flow, coordinate hidden work, or mutate
state outside graph contracts.

Every meaningful business process must be represented as a versioned execution
graph. No workflow may depend on undocumented conversational state.

## Graph Definition Requirements

Every graph definition must declare:

- graph identifier and immutable graph version;
- purpose and owner domain;
- typed input, output, and shared state schemas;
- node definitions and node input/output contracts;
- allowed state mutations;
- entry node and terminal nodes;
- allowed transitions, conditional edges, parallel branches, and join semantics;
- retry, timeout, cancellation, checkpoint, suspension, and recovery policies;
- human approval gates;
- idempotency and compensation strategy for side effects;
- error taxonomy, budget policy, provenance requirements, audit events, and
  acceptance criteria.

## Versioning Rules

- A graph version becomes immutable after first execution.
- A graph run always references the exact graph version under which it began.
- A running graph must not silently migrate to a newer graph definition.
- Corrections are modeled as a new graph version plus explicit migration or
  resume policy.

## State Rules

- Graph state is explicit, typed, validated, and versioned.
- Append-only execution events are the authoritative history.
- Materialized state is a projection derived from events.
- Nodes propose validated patches or reducer inputs.
- Every committed state mutation records actor, node, previous version, patch,
  resulting version, causation ID, correlation ID, timestamp, and schema version.

## Execution Rules

- Scheduling is deterministic and testable.
- Parallel branches and joins are declared by graph definition, not discovered by
  agent improvisation.
- Retries and timeouts are policy decisions with audit events.
- Suspension is a durable graph state, especially for human review.
- External side effects require idempotency keys or explicit compensation.

## Agent Rules

- Capabilities are narrow and registered before use.
- A capability declares allowed nodes, tools, model classes, schemas, budgets,
  instructions, prohibited actions, escalation rules, and failure behavior.
- Agents cannot create or delegate to other agents unless the graph explicitly
  models that behavior.
- No speculative agent is created for an unauthorized phase or workflow.

## Validation Rules

- Graph definitions are machine-readable and schema-validated.
- Invalid graphs fail before execution.
- Acceptance criteria live in the graph contract and are verified by
  deterministic tests.
- Phase 0 schemas and examples are non-executable proposals, not a runtime.
