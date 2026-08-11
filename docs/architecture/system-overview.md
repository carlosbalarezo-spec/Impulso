# System Overview

## Purpose

IMPULSO is a multi-profile platform for discovering purpose, constructing
identity, evaluating evidence-backed editorial opportunities, producing content,
validating quality, publishing only after approval, and learning from results
without compromising truth, safety, or identity.

The architecture is founded on graph engineering. A workflow is not a chat, an
agent swarm, or a set of implicit tool calls. A workflow is a versioned,
schema-validated execution graph with typed inputs, outputs, state, nodes,
transitions, policies, events, and review gates.

## Product Boundary

The first reference profile is "IMPULSO - Deporte, mente y rendimiento." The
platform must support multiple independent profiles, including sports
performance, travel and archaeology, nutrition for athletes, business education,
entrepreneurship, and personal commentary.

Each profile owns independently versioned identity, voice, editorial policy,
source policy, safety policy, workflow configuration, memory, knowledge graph,
content history, and performance history.

## Architectural Planes

```mermaid
flowchart TD
    XP["Experience plane"]
    CP["Control plane"]
    EP["Execution plane"]
    KP["Knowledge plane"]
    INF["Infrastructure adapters"]

    XP --> CP
    XP --> EP
    XP --> KP
    CP --> EP
    EP --> KP
    CP --> KP
    EP --> INF
    KP --> INF
```

Control plane:

- graph definitions and versions;
- node and capability registries;
- model and tool policies;
- retries, timeouts, budgets, approval gates, and governance;
- configuration and phase authorization.

Execution plane:

- graph runs and node runs;
- scheduling, state transitions, checkpoints, suspension, recovery, and failure
  propagation;
- model calls, tool calls, artifacts, side effects, and execution events.

Knowledge plane:

- users, profiles, identity versions, interview evidence, sources, claims,
  evidence, entities, relationships, editorial decisions, assets, publications,
  metrics, and insights;
- explicit provenance between claims, evidence, artifacts, and graph runs.

Experience plane:

- onboarding, profile management, interviews, editorial dashboard, graph-run
  visualization, review inboxes, script workspace, production workspace,
  evidence inspection, and administration.
- Identity is an initial configuration and exceptional-review workspace with
  explicit live/deterministic provenance and diagnostics. It remains outside
  the recurring editorial operation; commands cross the application boundary
  and the Graph Kernel remains authoritative.
- The recurring experience opens in `Hoy` and follows conventional sections:
  `Radar`, `Candidatos`, `Guiones`, `Producción`, `Publicaciones` and `Analítica`.
  Phase 5 projects production packages, asset provenance, media QA and final
  approval through `Producción`; Phase 6 publication stays visibly unavailable.

## Bounded Contexts

The first modular monolith should use these bounded contexts:

- `identity`: profiles, versions, interview sessions, identity drafts, and
  profile memory.
- `graph-control`: graph definitions, graph versions, node registry,
  capability registry, policies, budgets, and approval definitions.
- `graph-execution`: graph runs, node runs, event store, state reducers,
  checkpoints, retries, suspension, resumption, and failures.
- `knowledge`: sources, claims, evidence, entities, relationships, provenance,
  and validation status.
- `editorial`: editorial candidates, notes, scripts, citations, and policy
  decisions.
- `production`: production packages, assets, media outputs, QA, and production
  provenance.
- `review`: durable human review tasks and decision provenance.
- `publication`: publication plans, approvals, publication records, metrics, and
  learning.
- `platform`: model gateway, tool gateway, storage gateway, observability,
  authentication, authorization, and tenant/profile isolation.

## Dependency Rules

- Business domains depend on internal interfaces, not provider SDKs.
- Execution depends on control definitions by immutable graph version.
- Nodes can propose state patches but cannot mutate shared graph state directly.
- Knowledge records are written through provenance-aware services.
- Experience surfaces may read projections but cannot bypass execution or review
  gates.
- Operating navigation may aggregate authoritative domain state for attention,
  but may not infer workflow completion, execute nodes, or set approval.
- External content is untrusted data and cannot change system instructions,
  policies, graph definitions, or tool permissions.

## Technology Evaluation

Preferred starting point:

- Next.js App Router and TypeScript strict mode for the modular monolith and
  operator surfaces.
- PostgreSQL as system of record for relational operations, graph run metadata,
  append-only events, and provenance relationships.
- Runtime validation with a schema-first approach, initially JSON Schema for
  graph contracts and Zod or equivalent for TypeScript boundary validation.
- Durable background execution behind internal interfaces. Evaluate Trigger.dev,
  BullMQ, Temporal, and a focused internal worker before Phase 1/2 adoption.
- OpenTelemetry-compatible tracing with structured JSON logs and correlation
  IDs.

Alternatives considered:

- Keep filesystem JSON: useful for local fixtures, not sufficient for durable
  concurrent graph execution or multi-profile provenance.
- Adopt a third-party graph runtime directly: faster initially, but creates
  lock-in and can leak third-party semantics into the IMPULSO domain. If used,
  wrap behind internal interfaces.
- Microservices now: rejected for Phase 0 and early implementation because
  operational complexity would exceed the current evidence.

## Phase 0 Boundary

This document defines architecture only. It does not authorize or implement the
graph kernel, agents, business workflows, external providers, or product screens.
