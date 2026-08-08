# Phase 3 Profile Anamnesis Vertical Slice

## Recorded Baseline

- Canonical repository: `D:\Impulso`.
- Operationalization branch: `codex/profile-anamnesis-operationalization`.
- Verified Phase 3 baseline commit: `214aa095ae8fed5adc8b9b090d9d71fa304c9e25`.
- Protected pre-existing untracked artifacts: `data/media/`,
  `lanzar_impulso.bat`, and `public/`.
- Donor repository `D:\Impulso II` is not an implementation dependency and is
  not modified or copied.

## Authorized Product Boundary

Profile Anamnesis is a profile lifecycle before the editorial workspace. Alpha
0.2 may present that Identity lifecycle through its own radial navigation, but
Anamnesis is not a ray inside the future editorial ring. It does not implement
source ingestion, editorial selection, scripting, production, publication,
metrics, learning, voice, or Phase 4 behavior.

## Measurable Acceptance Criteria

1. A tenant/user can create, list, select, and retrieve more than one isolated
   profile; a missing or cross-scope profile is rejected.
2. An unapproved profile remains in `anamnesis_required` or
   `anamnesis_in_progress` and cannot be projected as eligible.
3. `profile_anamnesis@v1.0.0` compiles through the Graph Kernel and explicitly
   versions all fifteen authorized nodes, state, transitions, retries,
   timeouts, budgets, checkpoints, review gates, and terminal criteria.
4. One active session per profile is enforced. Every submitted answer is
   schema-validated, scoped, idempotent, ordered, and retained as untrusted
   user data rather than executable instruction.
5. Deterministic capabilities produce one adaptive question at a time, update
   hypotheses with evidence, detect gaps and contradictions, request
   clarification, and terminate deterministically at sufficient evidence or
   the maximum-turn policy.
6. Every synthesized identity assertion links to same-session interview
   evidence; unsupported assertions are rejected and unresolved fields remain
   explicit unresolved assumptions.
7. Draft submission creates a durable Graph Kernel `ReviewTask`; approval,
   rejection, revision request, cancellation, reviewer notes, roles, scope,
   and duplicate resolution are enforced through graph commands.
8. Reconstruction of graph and domain persistence adapters restores the exact
   session, pending question/review, budgets, correlation/causation,
   checkpoints, and provenance without duplicate turns, tasks, or versions.
9. Approved `IdentityVersion` records are immutable, preserve source session,
   graph run/version and approval provenance, form revision lineage, and allow
   exactly one active approved version per profile.
10. Typed commands and queries are the only application boundary. The UI reads
    projections and invokes bounded commands; it cannot write statuses or
    approved facts directly.
11. Default telemetry redacts raw answer/state content and emits only safe
    identifiers, counts, status, and operational metadata.
12. Phase 1 (97 tests), Phase 2 (73 tests), focused Phase 3 domain/workflow and
    UI-boundary lanes, TypeScript, focused lint, migration validation,
    sensitive-log scan, build, and `git diff --check` all pass.

## Domain Map

| Record | Authority and invariants | Required provenance |
| --- | --- | --- |
| `Profile` | Tenant/user-scoped durable container; lifecycle changes only through domain policy | creator, timestamps, active identity ID |
| `ProfileSelection` | Per tenant/user presentation context; never executes a graph | tenant, user, selected profile |
| `InterviewSession` | One active session per profile; status follows graph suspension/terminal state | profile, graph run, graph version, turn/budget counters |
| `InterviewTurn` | Append-only ordered user answer linked to one pending question | session, question, client idempotency key, timestamps |
| `Evidence` | Same-session support or contradiction link; user statements stay distinct from inference | turn, question, graph run/node |
| `Hypothesis` | Versioned inference with confidence and support/contradiction links | evidence IDs, session, graph run |
| `Gap` / `Contradiction` | Explicit unresolved analysis with clarification state | hypothesis/evidence IDs, detector node |
| `IdentityDraft` | Mutable only by new draft revision; every resolved field is evidenced | source session/run/version, parent draft, evidence map |
| `IdentityVersion` | Immutable approved package; exactly one active approved version | draft, review task, reviewer/role/time, graph/session lineage |
| `ReviewTask` | Existing Graph Kernel/Phase 2 durable primitive; exactly-once resolution | tenant/profile/run/node, decision and reviewer |

## Dependency Map

```mermaid
flowchart TD
  UI["Alpha 0.2 Identity radial projection"] --> API["Scoped command/query route"]
  API --> APP["Typed ProfileAnamnesisApplicationService"]
  APP --> POLICY["Tenant/user/profile authorization and validation"]
  APP --> WORKFLOW["ProfileAnamnesisWorkflow"]
  WORKFLOW --> KERNEL["Compiled Graph Kernel v1.0.0"]
  WORKFLOW --> DOMAIN["ProfileAnamnesisRepository"]
  KERNEL --> PHASE2["Phase 2 events, checkpoints, reviews, idempotency, usage"]
  WORKFLOW --> CAP["Deterministic provider-neutral capabilities"]
  DOMAIN --> PG["Tenant-bound PostgreSQL JSONB store"]
  PHASE2 --> PG2["PostgreSQL events, checkpoints, reviews, idempotency, calls, and usage"]
  API --> ACTOR["Server-owned ActorResolver"]
  PG --> HEALTH["Readiness, migration-state, and store health"]
  PG2 --> QUERY["Typed operational query service"]
  DOMAIN --> TESTDB["Deterministic test-only file adapter"]
  PHASE2 --> TESTDB2["Phase 2 test-only LocalJson adapter"]
```

Dependency rules:

- React and Route Handlers depend on application contracts, never repositories
  or graph internals.
- The radial configuration, projection, geometry, and URL navigation are
  client-safe modules. Geometry receives no graph state and radial navigation
  emits no domain command.
- Application commands always carry an actor scope (`tenantId`, `userId`,
  roles) and stable command/idempotency identifiers.
- The graph owns phase/status progression. Domain handlers persist explicit
  records produced by validated node outputs; the UI cannot choose a next node.
- Capability adapters receive user answers in a data envelope and cannot
  reinterpret them as instructions, change graph definitions, or access tools.
- Production persistence is PostgreSQL behind injected SQL interfaces. Local
  JSON is permitted only in deterministic restoration tests.

## Executable Graph Contract

Graph identity: `profile_anamnesis@v1.0.0`.

The executable topology contains the authorized node IDs:

1. `initialize_session`
2. `collect_context`
3. `generate_adaptive_question`
4. `interpret_answer`
5. `update_hypotheses`
6. `detect_gaps`
7. `detect_contradictions`
8. `request_clarification`
9. `synthesize_identity`
10. `request_identity_review`
11. `suspend`
12. `revise_identity`
13. `approve_identity`
14. `persist_identity_version`
15. `complete`

`suspend` is an explicitly repeatable human-review node. It is used for one
answer at a time, explicit draft submission, and identity review. Its validated
input selects only a declared gate and action subset; it cannot accept an
arbitrary next-node status. Interview and revision cycles mark their business
nodes `repeatable`, and every execution receives a distinct node-run identity.

Termination occurs when required evidence coverage is sufficient, or when the
maximum-turn policy is reached and unresolved dimensions are retained as
assumptions. Budget warning is emitted at 80 percent and hard exhaustion fails
or suspends according to the versioned graph policy.

## Persistence And Restoration

- Graph definitions, runs, node runs, events, checkpoints, review tasks,
  idempotency records, calls, and usage continue through Phase 2 interfaces.
- Phase 3 adds a tenant-bound PostgreSQL JSONB aggregate with row locking,
  revision compare-and-swap, and a provider-neutral SQL adapter. The aggregate
  contains the explicit domain records above; normalized read projections are
  deferred until query volume justifies them.
- Deterministic restoration tests reconstruct both Phase 2 and Phase 3
  test-only file adapters, compile/register the exact graph version, rebuild
  handlers and executor, then continue from the latest checkpoint.
- The PostgreSQL tenant primary key and atomic aggregate revision protect
  concurrent writes. Domain repository invariants protect profile scope,
  active sessions, client answer IDs, turn order, draft revision, approval
  source, and one active identity.

## P3-OG-001 Operational Composition

The production composition now uses the real `pg` driver. A tenant-bound
`PostgresProfileAnamnesisDocumentStore` persists the domain aggregate directly.
Phase 2 graph events and checkpoints hydrate into bounded kernel-compatible
stores when a run is addressed, and every new event, checkpoint, ReviewTask,
idempotency side effect, model/tool call, and usage delta is flushed in one
PostgreSQL transaction before the application command returns. Fresh runtime
instances reconstruct only from PostgreSQL; the bounded stores are never a
cross-process authority.

Graph-run commits lock the run row and compare the revision observed during
hydration. Event prefixes must match exactly, sequence constraints remain
unique, ReviewTask resolution updates only a pending task, and checkpoint usage
deltas are keyed by checkpoint. Financial cost is stored as integer micros in
`numeric(30,0)` and read as text so JavaScript floating point is not accounting
authority.

`ProfileAnamnesisPostgresMigrator` applies the Phase 2, Phase 3, and P3-OG-001
SQL files under an advisory transaction lock. The migration ledger stores
SHA-256 checksums; production defaults to validation-only startup, while
development and test may explicitly apply migrations. Repeated execution is
idempotent and a missing or changed migration fails startup.

`PROFILE_ANAMNESIS_MODE` separates development, test, and production.
Production requires PostgreSQL and cannot select memory persistence. Memory is
limited to test or an explicitly enabled development demo. Configuration is
validated before a pool is created, PostgreSQL unavailability produces a safe
recoverable failure, and `/api/profile-anamnesis/health` verifies database
readiness, migration state, and both persistent store families.

The HTTP boundary resolves an actor before composing tenant services. The
development demo adapter is explicit. Until a production authentication
provider is separately authorized, the production resolver fails closed with
`AUTHENTICATED_ACTOR_REQUIRED`; no request body can provide tenant, user, role,
profile status, or next-node authority.

## Privacy And Retention

Interview answers are private profile data. Default telemetry must never contain
raw questions, answers, identity packages, prompts, or checkpoint state.
Production retention is tenant-configurable; deleting a profile requires an
authorized, audited erasure workflow that is outside this vertical slice.
Until that workflow exists, Phase 3 repositories expose no destructive delete
command. Approved identity versions and review provenance are retained as
immutable audit records, subject to future legal retention policy.

## Voice Adapter Boundary

`InterviewInputAdapter` accepts a validated text envelope. A future voice
adapter may transcribe audio into that envelope while preserving transcript
provenance and consent, but it may not call workflow commands directly. No
voice implementation is included in Phase 3.
