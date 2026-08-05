# ADR-005: Phase 3 PostgreSQL Operational Composition

Status: Accepted for P3-OG-001

Date: 2026-08-05

## Context

The verified Phase 3 vertical slice persisted its domain through a
provider-neutral PostgreSQL document-store port, but its preview server used
in-memory graph stores and hard-coded demo actors. Phase 2 kernel store methods
are intentionally synchronous, while the real PostgreSQL `pg` driver is
asynchronous. P3-OG-001 must prove real persistence and reconstruction without
changing the established graph or domain behavior and without beginning Phase
4.

## Decision

Use the real `pg` driver and the Phase 2 relational schema as production
authority.

- Persist the tenant domain aggregate directly through
  `PostgresProfileAnamnesisDocumentStore` with `SELECT ... FOR UPDATE` and
  revision compare-and-swap.
- Hydrate PostgreSQL graph events and checkpoints into bounded stores before a
  run is inspected or resumed.
- Flush the complete new event suffix and checkpoints in one PostgreSQL
  transaction before each application command returns.
- Project ReviewTasks, node runs, side-effect idempotency records, model/tool
  calls, and exact usage accounting from the durable event/checkpoint suffix.
- Lock and revision-check graph runs so two reconstructed runtimes cannot both
  commit from the same observed revision.
- Keep PostgreSQL operational queries tenant/profile scoped.
- Apply forward-only SQL through a checksum ledger and advisory migration lock.
- Require PostgreSQL in production and prohibit automatic memory fallback.
- Resolve actors through a server-owned interface. Permit fixed actors only in
  an explicit development demo; fail closed in production until an
  authentication provider is separately authorized.

## Alternatives Rejected

- Refactor every Graph Kernel store method to asynchronous I/O: rejected in
  this gate because it would broadly alter the already verified 97-test kernel
  behavior rather than operationalize the Phase 3 slice.
- Keep module-level in-memory stores as authority: rejected because process
  reconstruction would lose runs, reviews, budgets, and checkpoints.
- Local JSON in production: rejected by the Phase 3 entry contract and this
  gate.
- SQLite or a PostgreSQL mock: rejected because neither proves PostgreSQL
  JSONB, numeric, transaction, row-lock, or concurrency behavior.
- Accept tenant/user/roles from the command body: rejected because the HTTP
  client must not own actor scope.

## Consequences

Positive:

- Runtime A→B→C→D reconstruction uses only a real PostgreSQL database.
- Events, checkpoints, pending questions, ReviewTasks, budgets, calls,
  idempotency keys, and approved identity versions survive fresh pools and
  service instances.
- Optimistic conflicts and row-lock blocking are proven against PostgreSQL
  17.10.
- Production configuration and actor resolution fail closed.

Negative:

- The synchronous kernel contract requires a bounded per-runtime buffer; the
  PostgreSQL flush is the durability boundary for a completed command.
- Domain aggregate mutations and graph operational flushes are separate
  transactions. A process crash inside a command can require reconciliation;
  cross-store atomicity is deferred rather than hidden.
- The tenant JSONB aggregate serializes mutations for a tenant and may become a
  contention point at larger scale.
- Structured telemetry is vendor-neutral stdout JSON; a managed telemetry
  backend is not selected.

## Exit Strategy

A future asynchronous kernel persistence contract may replace the bounded
buffer if it preserves event ordering, checkpoints, review semantics,
idempotency, accounting, and all regression tests. A future normalized domain
model may replace the tenant aggregate behind the repository interface. Both
changes require separately authorized migrations and reconstruction evidence.
