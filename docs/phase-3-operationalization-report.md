# Phase 3 Operationalization Gate Report — P3-OG-001

## Status And Baseline

- Gate: `P3-OG-001`.
- Verified baseline: `214aa095ae8fed5adc8b9b090d9d71fa304c9e25`.
- Branch: `codex/profile-anamnesis-operationalization`.
- Final intentional commit: reported in the final Codex response after the
  commit is created. A commit cannot contain its own hash without changing that
  hash.
- Workspace: `D:\Impulso` only. `D:\Impulso II` was not read, modified, or
  used as a donor.
- Protected untracked artifacts preserved: `data/media/`,
  `lanzar_impulso.bat`, and `public/`.

P3-OG-001 is an operationalization of the proven Phase 3 Profile Anamnesis
slice. It does not authorize or begin Phase 4.

## Outcome

The application server now composes Profile Anamnesis with real PostgreSQL
persistence outside explicit test/development-demo memory mode. The composition
persists the tenant domain aggregate, graph events, checkpoints, node runs,
ReviewTasks, side-effect idempotency, model/tool calls, exact usage accounting,
graph state, and migration state. Typed operational queries and a health route
inspect those records without treating module state as authority.

The existing Graph Kernel and Profile Anamnesis graph definition were not
changed. The HTTP allowlist remains closed; request bodies cannot set tenant,
user, roles, lifecycle status, graph status, or next node.

## PostgreSQL Execution Evidence

- Execution method: Docker Desktop 28.2.2, dedicated disposable container
  `impulso-p3-og-postgres` using image `postgres:17-alpine`.
- PostgreSQL server: 17.10, 64-bit Alpine build.
- Test database: dedicated `impulso_p3_og` database in the disposable
  container.
- Integration isolation: each test execution created a cryptographically unique
  `p3og_*` schema, set it as `search_path`, and dropped only that schema in a
  `finally` block.
- Deployment-command evidence: apply and validate-only migration commands ran
  against the disposable database. No SQLite, mock PostgreSQL, or user database
  was used.

The real driver executed:

1. `0001_phase2_persistence`;
2. `0002_phase3_profile_anamnesis`;
3. `0003_phase3_operationalization`.

The migration runner uses a PostgreSQL advisory transaction lock and records a
SHA-256 checksum for every forward migration. A clean run applied all three;
the repeated run was idempotent; production-style validation matched all three;
an intentional checksum mismatch was rejected.

## Runtime Reconstruction Evidence

The real PostgreSQL test lane constructed fresh pools and service graphs:

1. Runtime A created one profile, started Anamnesis, submitted the first answer,
   and recorded the next pending question/ReviewTask and budget.
2. Runtime A was closed. Runtime B reconstructed the same profile, session,
   ordered turn, pending question, ReviewTask, graph events, checkpoint, and
   budget from PostgreSQL. Retrying the old answer did not add a turn.
3. Runtime B continued the adaptive flow to a structured draft, submitted it,
   and persisted the identity approval ReviewTask.
4. Runtime B was closed. Runtime C, using the reviewer actor, reconstructed that
   exact pending review and approved it once with full provenance.
5. Runtime C was closed. Runtime D reconstructed the immutable approved
   IdentityVersion, one active version, and the eligible profile state.
6. A fresh reviewer runtime could not resolve the completed task again and no
   duplicate IdentityVersion appeared.

The same lane proved strict turn and event order, checkpoint restoration,
ReviewTask resolution, call records, side-effect idempotency, JSONB round-trip,
integer-micros accounting beyond JavaScript's safe integer range, stale-runtime
optimistic conflict, observed `SELECT ... FOR UPDATE` blocking, tenant/user
isolation, unavailable-database behavior, invalid configuration, migration
mismatch, production memory-fallback refusal, and fail-closed production actor
resolution.

## Configuration And Actor Boundary

`PROFILE_ANAMNESIS_MODE` has explicit `development`, `test`, and `production`
modes. PostgreSQL is the default outside test and is mandatory in production.
Memory persistence is accepted only in test mode or when the development demo
is explicitly enabled. Database URL, pool size, statement timeout, persistence
mode, migration mode, and demo settings are validated before pool creation.

Production defaults to migration validation rather than automatic DDL. Startup
fails safely when PostgreSQL is unavailable, the migration ledger differs, or
the required store tables are unreadable. The health route checks database
readiness, migration state, and both domain and graph store families.

The route obtains the actor from `ActorResolver` before tenant composition.
Fixed actors exist only in `DevelopmentDemoActorResolver`. The production
resolver deliberately returns `AUTHENTICATED_ACTOR_REQUIRED` until a real
authentication provider is separately authorized; it never accepts actor scope
from the JSON command body.

## Files Created

```text
db/migrations/profile-anamnesis/0003_phase3_operationalization.sql
docs/adr/ADR-005-phase-3-postgresql-operational-composition.md
docs/phase-3-operationalization-report.md
docs/phase-3-operationalization-test-matrix.md
src/app/api/profile-anamnesis/health/route.ts
src/lib/profile-anamnesis/actorResolver.ts
src/lib/profile-anamnesis/configuration.ts
src/lib/profile-anamnesis/operationalTelemetry.ts
src/lib/profile-anamnesis/postgres.ts
src/lib/profile-anamnesis/postgresHealth.ts
src/lib/profile-anamnesis/postgresMigrations.ts
src/lib/profile-anamnesis/postgresOperationalQuery.ts
src/lib/profile-anamnesis/postgresOperationalStores.ts
src/tests/profile_anamnesis_postgres_integration_tests.ts
src/tests/profile_anamnesis_postgres_migrate.ts
```

## Files Modified

```text
.env.example
docs/architecture/profile-anamnesis-phase-3.md
docs/roadmap.md
package-lock.json
package.json
src/app/api/profile-anamnesis/route.ts
src/lib/profile-anamnesis/application.ts
src/lib/profile-anamnesis/index.ts
src/lib/profile-anamnesis/serverRuntime.ts
src/lib/profile-anamnesis/workflow.ts
src/tests/profile_anamnesis_app_boundary_tests.ts
src/tests/profile_anamnesis_migration_validation.ts
src/tests/profile_anamnesis_sensitive_log_scan.ts
```

No file under the protected untracked artifacts was modified or staged.

## Commands Executed And Final Results

```text
git switch -c codex/profile-anamnesis-operationalization 214aa095ae8fed5adc8b9b090d9d71fa304c9e25
PASS

npm.cmd install pg @types/pg --save
PASS — real driver and TypeScript types installed.

docker run --rm --name impulso-p3-og-postgres ... postgres:17-alpine
PASS — dedicated disposable PostgreSQL container.

docker exec impulso-p3-og-postgres pg_isready ...
PASS — accepting connections; server 17.10.

npm.cmd run test:graph-kernel
PASS — 97 passed, 0 failed.

npm.cmd run test:graph-persistence
PASS — 73 passed, 0 failed.

npm.cmd run test:profile-anamnesis
PASS — 55 passed, 0 failed.

npm.cmd run test:profile-anamnesis-app
PASS — 6 passed, 0 failed.

npm.cmd run test:profile-anamnesis-postgres
PASS — 28 passed, 0 failed against PostgreSQL 17.10.

npm.cmd run lint:graph-kernel
PASS — no errors or warnings.

npm.cmd run lint:graph-persistence
PASS — no errors or warnings.

npm.cmd run lint:profile-anamnesis
PASS — no errors or warnings.

npx.cmd tsc --noEmit --pretty false
PASS.

npm.cmd run validate:graph-persistence-migrations
PASS.

npm.cmd run validate:profile-anamnesis-migrations
PASS.

npm.cmd run migrate:profile-anamnesis:postgres  (apply mode)
PASS — all three migrations applied; health green.

npm.cmd run migrate:profile-anamnesis:postgres  (production validate mode)
PASS — all three checksums matched; health green.

npm.cmd run scan:graph-persistence-sensitive-logs
PASS.

npm.cmd run scan:profile-anamnesis-sensitive-logs
PASS.

npm.cmd run build
PASS — Next.js 16.2.11 compiled, type-checked, and generated 14 static pages;
the final build produced no warnings.

git diff --check
PASS (recorded immediately before commit).
```

The individual real PostgreSQL results and requirement mapping are recorded in
`docs/phase-3-operationalization-test-matrix.md`.

## Failures Found And Resolved

- The initial live migration exposed that `pg` returns an array of results for
  a multi-statement SQL file. Result normalization now handles both single and
  multi-statement driver results without weakening public error sanitization.
- The first integration pass expected a generic access error while the existing
  domain contract correctly returned `USER_SCOPE_VIOLATION`; the test was
  aligned with the established behavior.
- The first successful build warned that an arbitrary migration root caused
  broad output tracing. Migration paths are now statically scoped to the three
  exact SQL files, and the final build is warning-free.

## Unresolved Risks

- A real production authentication provider is intentionally absent. Production
  actor resolution fails closed until that separately authorized integration
  exists.
- Domain aggregate mutations and graph operational commits use separate
  PostgreSQL transactions. Completed commands are durable, but a process crash
  inside a command can require reconciliation between those two store families.
- Production TLS policy, credential rotation, backup/restore, failover, and
  connection-pool sizing depend on the deployment environment and were not
  proven by the local disposable container.
- The tenant JSONB aggregate serializes tenant mutations and may become a
  contention point under future high concurrency.

## Technical Debt

- Evaluate an asynchronous kernel persistence contract or an outbox/unit-of-work
  design to eliminate the cross-store command crash window without changing
  graph semantics.
- Add deployment CI that provisions PostgreSQL and always runs the 28-test real
  database lane.
- Select a production structured-log/OpenTelemetry sink; current telemetry is
  redacted vendor-neutral JSON.
- Add backup restoration and migration rollback-recovery drills. Migrations
  intentionally remain forward-only.
- Normalize domain projections only if measured query volume or contention
  justifies replacing the tenant aggregate.

## Git Status And Scope Confirmation

The exact expected post-commit status is limited to the three protected
pre-existing untracked artifacts:

```text
## codex/profile-anamnesis-operationalization
?? data/media/
?? lanzar_impulso.bat
?? public/
```

The final Codex response records the actual post-commit status and final commit
hash after the intentional commit exists.

No radial navigation, editorial workflow/dashboard, source ingestion,
candidate scoring, editorial note, script, production planning, video,
publication, analytics, learning, real model provider, realtime voice,
production authentication provider, donor migration, or local-JSON production
persistence was implemented. Phase 4 did not begin.
