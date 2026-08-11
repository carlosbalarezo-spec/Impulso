# ADR-008 — Editorial core and conventional workspace

Status: Accepted for IMP-CX-0006

Date: 2026-08-11

## Context

IMPULSO proved Profile Anamnesis, editorial and production vertical slices, but
its recurring entry remained dominated by Identity and two radial navigation
experiments. That presentation obscured the already durable editorial work and
made occasional setup look like the product core.

## Decision

IMPULSO is a supervised operating system for recurring audiovisual content.
The product model has three layers: occasional setup/identity, recurring
editorial operations, and analytics-driven learning. An eligible project opens
the editorial workspace and answers “¿Qué vamos a publicar hoy?”. A project
without a minimum approved IdentityVersion enters linear onboarding.

The active information architecture is conventional and responsive: **Hoy,
Radar, Candidatos, Guiones, Producción, Publicaciones and Analítica**. Queues,
cards, tables and explicit next actions present domain projections. An
unimplemented capability is labeled unavailable with its prerequisite.

The identity and editorial radial interfaces, geometry, URL state, copy and
tests are removed. They are not retained as an alternate view or future motif;
Git history is the archive. Profile, IdentityVersion, evidence, ReviewTask,
graph, editorial and production domain contracts remain authoritative.

The first realigned operational slice reuses `editorial_vertical_slice@v1.0.0`:
a human registers real manual source metadata and evidence, a candidate is
persisted and restored, and an editorial reviewer advances or rejects it at the
first durable ReviewTask. The UI exposes IDs, source status and decision state
without becoming workflow authority.

## Automation and human authority

The system may import, score, draft, validate and project. Humans retain source
verification, claim/editorial/script/production approvals, publication and any
identity reconsideration. Content, evidence, production, publication and
analytics states remain separate.

Identity may be reconsidered only after sustained analytics indicate mismatch
and a human authorizes it. Ordinary optimization changes the next editorial
cycle, not the active IdentityVersion.

## Consequences

- Identity remains operational but secondary.
- Product routing follows project maturity instead of a radial destination.
- Current Phase 4/5 domain and PostgreSQL investments become visible in the
  recurring workspace.
- Historical radial reports and ADRs remain readable and explicitly
  superseded; active code has one navigation system.
- New identity features are frozen during this gate except for security, data
  integrity and basic runtime stability.

## Next slice

Start from a candidate advanced through the first gate. Exit with an approved
evidence-grounded ScriptVersion, explicit platform adaptations, an approved
exportable production package and a later verified metric set. No identity
refinement is required to enter or complete that slice.
