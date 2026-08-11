# ADR 0005: Identity radial navigation is a read-only projection

- Status: superseded by ADR-008 on 2026-08-11
- Date: 2026-08-08

## Context

IMPULSO uses circular processes as a primary navigation metaphor, but the Graph
Kernel is the sole workflow authority. A radial UI that independently derived
completion or transitions would duplicate the state machine and make review
and recovery unsafe.

## Decision

Identity radial navigation is a typed, client-safe projection over Phase 3
query contracts.

- Semantic tree configuration is independent of SVG geometry.
- Projection maps identity, evidence, hypotheses, gaps, contradictions,
  ReviewTask, and versions to display statuses.
- Geometry receives only ordered node identifiers.
- Navigation produces only local `navigate` and `inspect` effects and stores
  them in URL history.
- Domain changes continue through the existing allowlisted commands.
- The SVG is visual only; native HTML buttons and a linear representation carry
  interaction and accessibility.

## Consequences

Historical note: this decision governed P3-UX-001 and remains as implementation
history. IMP-CX-0006 rejects the radial presentation itself; its valid domain,
evidence and ReviewTask boundaries remain preserved under ADR-008.

The radial system is reusable for Identity without becoming a generic workflow
engine. Domain schema changes must update typed configuration and projection
tests. A future editorial radial workspace requires separate authorization and
must not reuse Identity configuration as a hidden Phase 4 implementation.

No database migration is needed because radial location is not durable domain
state.
