# Phase 2 Requirement-To-Test Matrix

All Phase 2 tests are deterministic, local, and domain-neutral. They do not use
internet access, paid APIs, FFmpeg, FFprobe, model credentials, external tools,
or IMPULSO business workflow fixtures.

## Test Commands

```text
npm.cmd run test:graph-kernel
Graph kernel tests: 97 passed, 0 failed.

npm.cmd run test:graph-persistence
Graph persistence tests: 73 passed, 0 failed.

npm.cmd run validate:graph-persistence-migrations
[PASS] migration validation: Phase 2 SQL migration contains required tables and invariants

npm.cmd run scan:graph-persistence-sensitive-logs
[PASS] sensitive log scan: telemetry redacts sensitive payload fields by default
```

## Matrix

| Requirement | Test evidence |
| --- | --- |
| Clean database initialization | `database and migrations: clean database initialization creates an empty document` |
| Migration application | `database and migrations: migration application records the Phase 2 migration` |
| Repeated migration execution | `database and migrations: repeated migration execution is idempotent` |
| Schema version inspection | `database and migrations: schema version inspection reads applied schema metadata` |
| Rollback or forward-only recovery | `database and migrations: rollback is documented as forward-only recovery` |
| Invalid configuration | `database and migrations: invalid configuration is rejected` |
| Unavailable database | `database and migrations: unavailable database path is rejected` |
| Append and read events | `persistent events: append and read preserve event metadata` |
| Monotonic sequence enforcement | `persistent events: monotonic sequence enforcement rejects gaps` |
| Duplicate event ID | `persistent events: duplicate event ID is rejected` |
| Sequence collision | `persistent events: sequence collision is rejected` |
| Concurrent append attempts | `persistent events: concurrent append attempts produce one ordered winner` |
| Event ordering | `persistent events: event ordering is deterministic by sequence` |
| Pagination | `persistent events: pagination returns deterministic cursors`; `query services: pagination is explicit and deterministic` |
| Retrieval after sequence | `persistent events: retrieval after sequence reads only subsequent events` |
| Process-restart simulation | `persistent events: process restart simulation reads stored events` |
| Atomic event and state commit | `persistent state and checkpoints: atomic event and state commit updates both records` |
| Optimistic concurrency failure | `persistent state and checkpoints: optimistic concurrency failure leaves events unchanged` |
| Checkpoint creation | `persistent state and checkpoints: checkpoint creation persists exact event and state revisions` |
| Checkpoint restoration | `persistent state and checkpoints: checkpoint restoration returns the latest checkpoint` |
| Corrupted checkpoint | `persistent state and checkpoints: corrupted checkpoint is rejected` |
| Missing checkpoint | `persistent state and checkpoints: missing checkpoint returns undefined`; Phase 1 `checkpoint semantics: missing checkpoint is rejected` |
| Incompatible graph version | `persistent state and checkpoints: incompatible graph version is rejected` |
| Restoration after reconstructed repositories | `persistent state and checkpoints: restored executor continues after reconstructed repositories` |
| No duplicated side effects after restoration | `persistent state and checkpoints: continuation does not duplicate completed side effects` |
| Persistent graph-run creation | `graph and node runs: graph-run creation stores tenant, profile, graph, and version` |
| Status transitions | `graph and node runs: status transitions increment optimistic revision` |
| Illegal terminal transition | `graph and node runs: illegal terminal transition is rejected` |
| Node-run lifecycle | `graph and node runs: node-run lifecycle projects scheduled, running, and completed` |
| Cancellation/completion race | `graph and node runs: cancellation and completion cannot both become terminal outcomes` |
| Failure persistence | `graph and node runs: failure persistence is projected for runs and nodes` |
| Retry persistence | `graph and node runs: retry persistence increments retry counters` |
| Suspended-run persistence | `graph and node runs: suspended-run persistence is projected` |
| Immutable graph definitions | `graph definitions: version records are immutable after registration` |
| Persistent review task creation | `human review: persistent task creation stores pending review projection` |
| Restart before review resolution | `human review: pending task survives restart before resolution` |
| Authorized review resolution | `human review: authorized resolution resolves exactly once` |
| Unauthorized review resolution | `human review: unauthorized resolution is rejected` |
| Duplicate concurrent review resolution | `human review: duplicate concurrent resolution allows one winner` |
| Exactly-once review resumption | `human review: exactly-once resumption emits a single resume event after approval` |
| Review task/run mismatch | `human review: task/run mismatch is rejected` |
| Persistent idempotency key registration | `idempotency: persistent key registration stores acquired key` |
| Duplicate key after restart | `idempotency: duplicate key after restart does not reacquire` |
| Conflicting idempotency payload | `idempotency: conflicting payload under the same key is rejected` |
| Completed side effect after restart | `idempotency: completed side effect remains protected after restart` |
| Duplicate side-effect key | `idempotency: duplicate side-effect completion cannot change the completed key` |
| Concurrent idempotency acquisition | `idempotency: concurrent acquisition of the same key has one acquirer` |
| Token accumulation | `accounting: token accumulation is persisted per run` |
| Financial cost accumulation | `accounting: financial cost accumulation uses micros` |
| Warning persistence | `accounting: warning persistence is queryable from event projections` |
| Exceeded-budget persistence | `accounting: exceeded-budget persistence is queryable from event projections` |
| Accounting after restart | `accounting: usage survives repository restart` |
| Exact decimal money handling | `accounting: exact decimal handling preserves micros without binary floating point authority` |
| Per-node and per-run aggregation | `accounting: per-node and per-run aggregation are deterministic` |
| Filtering by status, graph, version, tenant | `query services: filtering by status, graph identifier, version, and tenant works` |
| Deterministic sorting | `query services: deterministic sorting orders by created time then run ID` |
| Empty query results | `query services: empty results return an empty page` |
| Nonexistent run | `query services: nonexistent run returns undefined views` |
| Timeline ordering | `query services: timeline ordering follows event sequence` |
| Pending-review projection | `query services: pending-review projection is returned through typed queries` |
| Failure projection | `query services: failure projection returns failed nodes only` |
| Usage projection | `query services: usage projection returns token and financial usage` |
| Model and tool call inspection | `query services: model and tool call inspection returns deterministic records` |
| Policy decision inspection | `query services: policy decision inspection returns policy events` |
| Idempotency record inspection | `query services: idempotency inspection is tenant-scoped and paginated` |
| Health and readiness checks | `health checks: initialized repository reports healthy readiness` |
| Correlation propagation | `telemetry: correlation propagation is preserved in structured logs` |
| Causation propagation | `telemetry: causation propagation is preserved in structured logs` |
| Structured log redaction | `telemetry: structured log redaction removes sensitive payload fields`; `scan:graph-persistence-sensitive-logs` |
| Span creation | `telemetry: span creation emits OpenTelemetry-compatible span fields` |
| Failure telemetry | `telemetry: failure telemetry is logged as an error span` |
| No sensitive state payload logged by default | `telemetry: sensitive state payload is not logged by default`; `scan:graph-persistence-sensitive-logs` |
| SQL migration invariants | `validate:graph-persistence-migrations` |
| Phase 1 compatibility | `npm.cmd run test:graph-kernel` |
