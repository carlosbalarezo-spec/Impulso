# Phase 2 Persistence And Operational Visibility

Phase 2 adds durable-storage-oriented contracts and deterministic local
verification infrastructure to the Phase 1 graph kernel. It does not add
Profile Anamnesis, editorial workflow, media workflow, external providers, API
routes, React UI, or product-facing dashboards.

## Baseline

Branch:

```text
codex/persistence-observability-phase-2
```

Baseline commit:

```text
bd2e4cd60fd83cdf2d65c13dddcb961480730c3f
```

## Architecture Boundary

The graph kernel domain continues to depend on internal interfaces:

- `EventStore`;
- `CheckpointStore`;
- `GraphPersistenceRepository`;
- `GraphOperationalQueryService`;
- `GraphTelemetry`;
- `InMemoryStructuredLogger`;
- `InMemoryTracer`.

It does not depend on PostgreSQL client classes, ORM classes, Next.js, HTTP
request objects, React, logging vendor classes, or OpenTelemetry SDK classes.

Persistence-specific record types are imported from
`src/lib/graph-kernel/persistence`. The top-level graph-kernel export remains
focused on the domain kernel.

## Dependency Map

Runtime kernel:

- `GraphExecutor` creates versioned events with correlation, causation, and
  node-run identifiers.
- `PersistentEventStore` implements the existing `EventStore` interface.
- `PersistentCheckpointStore` implements the existing `CheckpointStore`
  interface.

Persistence adapter:

- `LocalJsonDatabase` supplies deterministic local storage for tests.
- `GraphPersistenceRepository` owns migrations, graph definitions, graph runs,
  event append invariants, checkpoints, review tasks, idempotency records,
  calls, usage, and materialized projections.
- `db/migrations/graph-kernel/0001_phase2_persistence.sql` documents the
  intended PostgreSQL production model.

Operational visibility:

- `GraphOperationalQueryService` exposes typed query methods for runs, nodes,
  timelines, state, checkpoints, reviews, retries, failures, calls, usage,
  policies, and idempotency records.
- `GraphTelemetry` converts events into structured logs and
  OpenTelemetry-compatible spans.
- `checkPersistenceHealth` and `checkReadiness` validate initialized
  infrastructure.

Verification:

- `src/tests/graph_persistence_tests.ts` contains the deterministic integration
  tests.
- `src/tests/graph_persistence_migration_validation.ts` checks migration
  invariants.
- `src/tests/graph_persistence_sensitive_log_scan.ts` checks default redaction.

## Persistence Semantics

Graph definitions:

- are tenant-scoped;
- are immutable by graph ID and graph version;
- must be registered before persistent graph runs or events reference them.

Graph runs:

- store tenant and profile identifiers;
- reference an exact graph ID and graph version;
- use optimistic revision checks for status and state updates;
- reject conflicting terminal outcomes.

Events:

- are append-only;
- require unique IDs;
- require monotonic sequence numbers per graph run;
- preserve graph version, correlation ID, causation ID, and node-run ID when
  applicable;
- reject duplicate node completion events.

Checkpoints:

- reference exact graph run, graph ID, graph version, event sequence, and state
  revision;
- restore suspended runs through reconstructed repositories and stores;
- reject corrupted or incompatible checkpoint payloads.

Idempotency:

- is tenant-scoped;
- rejects conflicting payloads for an existing key;
- keeps completed side effects protected after restart;
- rejects attempts to complete the same idempotency key with a different
  side-effect key.

Accounting:

- token usage is accumulated as integers;
- financial cost is represented as integer micros in storage;
- decimal conversion helpers are the authoritative money boundary.

## Process-Restart Proof

The Phase 2 tests start a review-gated graph through `PersistentEventStore` and
`PersistentCheckpointStore`, suspend at human review, reconstruct the database,
repository, event store, checkpoint store, executor, and handlers, then approve
the review and complete the run.

A separate test proves that a completed side effect before the checkpoint is not
executed a second time after reconstruction.

## Concurrency Semantics

The deterministic local JSON adapter serializes writes in a single process and
uses atomic file replacement. It validates monotonic sequence checks,
optimistic revision checks, duplicate event rejection, exactly-once review
resolution, and idempotency conflict handling.

It does not prove cross-process locking or PostgreSQL row-lock behavior.
The PostgreSQL production implementation must enforce the same invariants with
transactions, unique constraints, and row-level optimistic checks.

## Telemetry Semantics

Structured logs preserve:

- graphRunId;
- graphId;
- graphVersion;
- nodeRunId when applicable;
- correlationId;
- causationId;
- event sequence;
- timestamp.

Sensitive fields are redacted before logging by default. Spans use a
vendor-neutral shape with `spanId`, `traceId`, `parentSpanId`, name, timestamps,
status, and attributes.

## Retention And Archival Policy

Phase 2 records an `archivedRunIds` collection in the deterministic local
document and documents retention as a policy concern. Persistent stores do not
implement destructive deletion or automated retention jobs.

Future production retention should:

- archive completed terminal runs before deletion;
- preserve compliance-critical events and review decisions;
- protect graph definitions referenced by historical runs;
- use tenant-aware retention settings;
- test restore-from-backup before destructive retention is enabled.
