# Phase 3 Operationalization Test Matrix — P3-OG-001

## Aggregate Result

| Lane | Result |
| --- | --- |
| Graph Kernel regression | 97 passed, 0 failed |
| Phase 2 persistence regression | 73 passed, 0 failed |
| Phase 3 Profile Anamnesis domain/workflow | 55 passed, 0 failed |
| Phase 3 application/UI boundary | 6 passed, 0 failed |
| Real PostgreSQL operationalization | 28 passed, 0 failed |
| Graph Kernel lint | PASS |
| Phase 2 persistence lint | PASS |
| Profile Anamnesis lint | PASS |
| TypeScript | PASS |
| Phase 2 and Phase 3 migration validators | PASS |
| PostgreSQL apply and validate-only migration commands | PASS |
| Phase 2 and Phase 3 sensitive-log scans | PASS |
| Next.js production build | PASS, no warnings |
| `git diff --check` | PASS |

## Required Real PostgreSQL Requirements

| Requirement | Real PostgreSQL evidence | Result |
| --- | --- | --- |
| Migration on a clean database | Unique isolated schema received all three SQL migrations through `pg` | PASS |
| Repeated migration execution | Second advisory-locked migration run retained the same three ledger rows | PASS |
| Profile persistence | Runtime A profile returned with the same ID and data in runtime B | PASS |
| Session persistence | Runtime B restored the exact session and graph run | PASS |
| Interview-turn ordering | Turn ordinals remained contiguous after repeated commands/reconstruction | PASS |
| Graph event persistence | Operational timeline restored a contiguous sequence and correlation/causation data | PASS |
| Checkpoint restoration | Fresh runtime appended `checkpoint_restored` and continued from the latest checkpoint | PASS |
| Pending-question restoration | Runtime B restored the exact pending question ID recorded by runtime A | PASS |
| Pending ReviewTask restoration | Runtimes B and C restored the exact pending task IDs and gate types | PASS |
| Exactly-once review resolution | One pending row changed to approved; retry in a fresh runtime was rejected | PASS |
| Immutable identity version | Runtime D returned the byte-equivalent approved record and one version only | PASS |
| Active-version selection | Profile active version ID matched the sole approved active IdentityVersion | PASS |
| Duplicate-command idempotency after restart | Reusing the create command returned the same profile and did not add a profile | PASS |
| Duplicate-answer protection after restart | Old question/task/client answer retry failed and turn count remained one | PASS |
| Duplicate-approved-version protection after restart | Repeated approval failed and version count remained one | PASS |
| Optimistic concurrency conflict | Two hydrated persistence instances committed from one revision; the stale one failed | PASS |
| Row-lock behavior | A second real connection blocked on `SELECT ... FOR UPDATE` until the first committed | PASS |
| Tenant isolation | Other tenant saw no profile and no operational graph run | PASS |
| User isolation | Other non-reviewer user saw no profile and direct retrieval was rejected | PASS |
| Unavailable database | Closed local port produced a safe database-unavailable error and no fallback | PASS |
| Invalid configuration | Non-PostgreSQL URL failed before pool creation | PASS |
| Migration mismatch | Modified ledger checksum caused validation failure; restored checksum passed | PASS |
| Production refuses memory fallback | Production + memory configuration failed validation | PASS |
| JSONB behavior | Information schema and `jsonb_typeof` proved real JSONB object storage | PASS |
| Exact decimal accounting | `9007199254740993` micros round-tripped exactly as PostgreSQL numeric text | PASS |
| Persistent idempotency | Side-effect idempotency row remained queryable after reconstruction | PASS |
| Persistent call/accounting records | Real model/tool call rows survived through runtime D | PASS |
| Production actor fail-closed | Resolver without authenticated production context returned `AUTHENTICATED_ACTOR_REQUIRED` | PASS |

## A→B→C→D Reconstruction Sequence

| Runtime | Action before destruction | Evidence after reconstruction | Result |
| --- | --- | --- | --- |
| A | Create profile, start session, submit answer | B restored profile/session/turn/next question/review/budget | PASS |
| B | Continue to draft and create identity ReviewTask | C restored exact pending approval task and draft | PASS |
| C | Approve exactly once | D restored approved immutable version and eligible active profile | PASS |
| D | Inspect history and retry protection | New reviewer runtime could not create a second resolution/version | PASS |

## HTTP And Configuration Boundary

| Requirement | Evidence | Result |
| --- | --- | --- |
| Existing route uses server composition | Route resolves actor and composes actor-tenant runtime before invoking typed application services | PASS |
| Closed command allowlist | Existing 6-test application lane rejects `set_status`; no generic mutation action exists | PASS |
| No next-node/status authority | Route accepts only typed action fields and never graph next node or workflow status | PASS |
| Server-owned actor | Route receives actor only from `ActorResolver`; JSON body does not supply actor scope | PASS |
| Development demo is explicit | Memory + fixed actors require development mode and explicit demo flag | PASS |
| Production fails closed | PostgreSQL mandatory, migrations validate-only by default, no actor means 401, database failure means 503 | PASS |
| Health/readiness | Health checks database query, migration ledger, domain table, and graph table | PASS |
| Structured telemetry | Database operations emit redacted identifiers/counts/durations only | PASS |

## Regression Preservation

The unchanged Graph Kernel definition and Profile Anamnesis domain behavior are
covered by the pre-existing individual test sets:

- 97 Graph Kernel tests;
- 73 Phase 2 persistence/observability tests;
- 55 Phase 3 domain/workflow tests;
- 6 application/UI boundary tests.

All remained green. No Phase 4 route, graph, domain record, command, query,
screen, provider, or workflow was added.
