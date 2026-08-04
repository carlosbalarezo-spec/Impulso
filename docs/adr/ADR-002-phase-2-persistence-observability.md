# ADR-002: Phase 2 Persistence And Observability Foundation

Status: Accepted for Phase 2 implementation

Date: 2026-08-04

## Context

Phase 1 established a domain-neutral graph kernel with append-only execution
events, checkpoint interfaces, human review, idempotency, budgets, and
deterministic in-memory stores. Phase 2 must harden that kernel with
production-oriented persistence and operational visibility without beginning
IMPULSO business workflows.

The graph kernel domain must remain independent of Next.js, React, HTTP
objects, ORM-specific types, PostgreSQL-specific types, logging vendors, and
OpenTelemetry SDK classes.

## Decision

Use PostgreSQL as the preferred production persistence target and document the
relational schema in `db/migrations/graph-kernel/0001_phase2_persistence.sql`.

Implement the Phase 2 executable adapter as a deterministic local JSON database
behind repository, event-store, checkpoint-store, query, telemetry, and health
interfaces. This adapter is for local integration tests and deterministic
verification only. It is not the production database and it does not claim
PostgreSQL concurrency semantics.

Do not introduce an ORM, migration framework, distributed queue, real telemetry
SDK, real model provider, or real tool provider in Phase 2.

## Alternatives Considered

PostgreSQL with direct SQL migrations:

- Selected as the production target because it provides relational constraints,
  transactional writes, row-level locking options, durable storage, and a clear
  path for append-only event and projection tables.
- Lock-in risk is moderate and acceptable. The storage contract remains defined
  by internal repository interfaces and portable record shapes.
- Security implications are favorable because PostgreSQL supports mature access
  control, backups, encryption-at-rest options, and operational auditing.
- Operational complexity is real, but justified for graph-run durability.
- Exit strategy: keep graph definitions, events, checkpoints, review tasks, and
  idempotency records owned by IMPULSO contracts so another SQL store can be
  implemented behind the same interfaces.

SQLite:

- Rejected as the Phase 2 production target because local locking and
  concurrency behavior differ from PostgreSQL.
- Useful for deterministic local tests in some projects, but not selected here.

Local JSON file adapter:

- Selected only as deterministic Phase 2 local infrastructure.
- It proves adapter boundaries, restart restoration, append-only invariants,
  migrations, query projections, and sensitive-log redaction without internet,
  paid infrastructure, FFmpeg, or provider credentials.
- It is not appropriate production durable persistence.

ORM or migration framework:

- Deferred. Adding one now would create lock-in and maintenance surface before
  the persistence contract has operational evidence.
- Future adoption must include maintenance status, security review, migration
  safety, and an exit strategy.

Distributed queue:

- Rejected for Phase 2. No requirement needs a queue, and adding one would
  increase operational complexity without proving kernel durability.

OpenTelemetry SDK:

- Deferred. Phase 2 implements an OpenTelemetry-compatible span abstraction and
  structured logs without coupling the kernel to a vendor SDK.

## Consequences

Positive:

- graph definitions are immutable per tenant, graph ID, and graph version;
- graph runs reference exact graph versions;
- persistent event and checkpoint stores satisfy the Phase 1 boundaries;
- suspended runs can resume after reconstructing repositories and stores;
- idempotency records protect completed side effects after restart;
- query services expose typed operational views;
- sensitive payloads are redacted by default.

Negative:

- local JSON tests do not prove PostgreSQL row-lock behavior;
- no production database driver is installed yet;
- no telemetry backend is wired yet;
- retention and archival are documented but not automated.

## Implementation Notes

The Phase 2 local adapter is deterministic and file-backed. Transactions are
implemented as single-process read-mutate-write operations with atomic file
rename. This validates the repository contract, not distributed write safety.

PostgreSQL production implementation should use:

- one transaction for event and state commits;
- unique `(graph_run_id, sequence)` constraints for event ordering;
- primary keys for graph versions, checkpoints, calls, and idempotency keys;
- row-level optimistic revision checks for graph runs and materialized state;
- exact integer micros for financial cost.

## Security And Operations

Sensitive payload fields are redacted by default before structured logging.
The current default redaction set includes `apiKey`, `authorization`, `input`,
`output`, `password`, `secret`, `state`, and `token`.

Retention and archival are policy-level Phase 2 documentation. Automated
retention jobs, tenant-level deletion workflows, and compliance deletion flows
remain future work.
