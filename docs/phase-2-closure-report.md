# Phase 2 Closure Report

## Status

Phase 2 - Persistence and Operational Visibility is implemented on branch
`codex/persistence-observability-phase-2`.

Baseline commit:

```text
bd2e4cd60fd83cdf2d65c13dddcb961480730c3f
```

Phase 2 milestone commits before closure:

```text
a9b53d7d1bfaa94917c31eb03f5d4a0f84d922e5 feat(graph-kernel): add phase 2 persistence foundation
```

Final commit evidence:

```text
Pending until final commit creation. A Git commit cannot contain its own final
hash because the hash is computed from the committed file contents. The exact
final Phase 2 commit hash is reported after commit creation in the final Codex
response.
```

## Technology Selected

Production persistence target:

- PostgreSQL, represented by the SQL migration at
  `db/migrations/graph-kernel/0001_phase2_persistence.sql`.

Deterministic local verification adapter:

- `LocalJsonDatabase` file-backed store behind repository interfaces.

Telemetry:

- vendor-neutral structured logger and OpenTelemetry-compatible span records.

No ORM, migration framework, queue library, telemetry SDK, real provider, or
external tool integration was added.

## Alternatives Rejected

- SQLite as production target: rejected because its local locking and
  concurrency semantics do not match PostgreSQL.
- Local JSON as production target: rejected; retained only for deterministic
  local tests.
- ORM or migration framework: deferred until the persistence contract has more
  operational evidence.
- Distributed queue: rejected as unnecessary Phase 2 operational complexity.
- OpenTelemetry SDK: deferred; Phase 2 adds a compatible abstraction only.

## Files Created And Modified

Created:

- `db/migrations/graph-kernel/0001_phase2_persistence.sql`
- `docs/adr/ADR-002-phase-2-persistence-observability.md`
- `docs/architecture/phase-2-persistence-and-observability.md`
- `docs/phase-2-requirement-test-matrix.md`
- `docs/phase-2-closure-report.md`
- `src/lib/graph-kernel/persistence/decimal.ts`
- `src/lib/graph-kernel/persistence/health.ts`
- `src/lib/graph-kernel/persistence/index.ts`
- `src/lib/graph-kernel/persistence/localJsonDatabase.ts`
- `src/lib/graph-kernel/persistence/migrations.ts`
- `src/lib/graph-kernel/persistence/query.ts`
- `src/lib/graph-kernel/persistence/repository.ts`
- `src/lib/graph-kernel/persistence/stores.ts`
- `src/lib/graph-kernel/persistence/telemetry.ts`
- `src/lib/graph-kernel/persistence/types.ts`
- `src/tests/graph_persistence_migration_validation.ts`
- `src/tests/graph_persistence_sensitive_log_scan.ts`
- `src/tests/graph_persistence_tests.ts`

Modified:

- `docs/roadmap.md`
- `package.json`
- `src/lib/graph-kernel/events.ts`
- `src/lib/graph-kernel/executor.ts`
- `src/lib/graph-kernel/types.ts`

## Phase 2 Scope Completed

- persistent graph definitions and graph versions;
- persistent graph runs and node runs;
- persistent append-only event store;
- persistent checkpoint store;
- persistent review task storage;
- persistent idempotency records;
- persistent model-call and tool-call records;
- token and financial-cost accounting;
- exact integer micros for financial cost;
- event/state atomic commit method;
- optimistic concurrency checks;
- restart restoration through reconstructed repositories, stores, and executor;
- typed operational query service;
- structured logging with default sensitive payload redaction;
- OpenTelemetry-compatible tracing abstraction;
- health and readiness checks;
- SQL migration contract and migration validation;
- retention and archival policy documentation.

## Explicit Non-Scope

No Profile Anamnesis, identity synthesis, editorial workflow, source ingestion,
script generation, production planning, media QA, publication, analytics
learning loop, real model provider, real external tool, social-platform
integration, graph-run API route, React UI, or product-facing dashboard was
implemented.

## Database And Migration Strategy

PostgreSQL is the preferred production target. Phase 2 includes forward-only
DDL for the production table layout and deterministic local migrations for the
test adapter.

Rollback is documented as restore-from-backup plus corrected forward migration.
The Phase 2 test adapter does not pretend to have PostgreSQL cross-process
locking semantics.

## Process-Restart Proof

`persistent state and checkpoints: restored executor continues after
reconstructed repositories` proves a suspended review graph can resume and
complete after reconstructing repository, event store, checkpoint store, and
executor instances from the same persistent file.

`persistent state and checkpoints: continuation does not duplicate completed
side effects` proves a side effect completed before the checkpoint is not
executed again after restart.

## Concurrency Guarantees

Guaranteed by Phase 2 local tests and repository checks:

- stale state revisions are rejected;
- duplicate event IDs are rejected;
- duplicate event sequences are rejected;
- sequence gaps are rejected;
- one concurrent append attempt wins a duplicated sequence;
- duplicate review resolution has exactly one winner;
- duplicate idempotency acquisition returns the existing record;
- conflicting idempotency payloads are rejected;
- cancellation and completion cannot both become terminal outcomes.

Not guaranteed by the local adapter:

- cross-process locking;
- distributed writer safety;
- PostgreSQL row-lock behavior.

Those remain production adapter responsibilities.

## Validation Evidence

Passed:

```text
npm.cmd run test:graph-kernel
Graph kernel tests: 97 passed, 0 failed.

npm.cmd run test:graph-persistence
Graph persistence tests: 73 passed, 0 failed.

npm.cmd run validate:graph-persistence-migrations
[PASS] migration validation: Phase 2 SQL migration contains required tables and invariants

npm.cmd run scan:graph-persistence-sensitive-logs
[PASS] sensitive log scan: telemetry redacts sensitive payload fields by default

npm.cmd run lint:graph-kernel
Passed with no errors or warnings.

npm.cmd run lint:graph-persistence
Passed with no errors or warnings.

npx.cmd tsc --noEmit --pretty false
Passed.

npm.cmd run build
Passed. Next.js 16.2.11 compiled successfully and generated 12 static pages.

git diff --check
Passed.
```

## Individual Test Names And Results

The complete requirement-to-test matrix is committed in:

```text
docs/phase-2-requirement-test-matrix.md
```

Current Phase 2 persistence lane result:

```text
73 passed, 0 failed.
```

## Pre-Existing Failures

No Phase 2 validation failure is currently known. Legacy full-repository lint
and video-media prerequisites noted in the Phase 1 report remain outside Phase
2 scope unless separately authorized.

## Failures Introduced And Resolved

During Phase 2 verification, a new idempotency test exposed that a completed
idempotency key could be completed again with a different side-effect key. The
repository now returns the existing record for the same completed side effect
and rejects a different side-effect key with `DUPLICATE_SIDE_EFFECT`.

## Unresolved Risks And Technical Debt

- The local JSON adapter is deterministic local infrastructure, not production
  durable storage.
- PostgreSQL driver integration and transaction tests are not implemented.
- Automated retention and archival jobs are documented but not implemented.
- Query services are internal and do not include access control.
- Telemetry is vendor-neutral and in-memory; no external sink is wired.
- Cross-process concurrent writer behavior remains a production adapter risk.
- Cost accounting stores exact micros, but provider billing reconciliation is
  future work.

## Proposed Phase 3 Scope

Phase 3 should remain explicitly unauthorized until approved. The proposed next
scope is a Profile Anamnesis vertical slice that defines a real business graph
for profile creation, interview turns, hypothesis updates, gap detection,
identity draft creation, review, revision, approval, and versioned identity
package persistence.

## Post-Commit Status

Post-commit Git status must be reported after the final commit. The
pre-existing untracked local artifacts remain intentionally unstaged:

```text
?? data/media/
?? lanzar_impulso.bat
?? public/
```
