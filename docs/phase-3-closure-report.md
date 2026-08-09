# Phase 3 Closure Report

Final status (2026-08-09): **PHASE_3_CLOSED**. The original deterministic
closure evidence below remains historical. The final extension gate added
P3-OG-001, P3-AI-001, P3-UX-001, and P3-AI-002; the concluding evidence is in
the addendum at the end of this report.

## Status And Baseline

Phase 3 — Profile Anamnesis Vertical Slice is implemented on branch:

```text
codex/profile-anamnesis-phase-3
```

Canonical baseline:

```text
c85bb2e57f9bfe4d2435f197d9a793df38f231ef
```

Intentional Phase 3 milestone commits created before closure:

```text
40c440316194500dea7b06e26bae6f2be419c004 feat(profile): implement anamnesis domain workflow
201b7d8d1c460985dcda15f01cd4ff86e32e628e feat(app): add profile anamnesis experience
```

The final closure commit hash is necessarily reported after creating the
commit, because a Git commit cannot contain its own hash. The exact final hash
and actual post-commit status are reported in the final Codex response.

## Graph Implemented

`profile_anamnesis@v1.0.0` is an executable Graph Kernel definition with the
15 authorized nodes:

```text
initialize_session -> collect_context -> generate_adaptive_question -> suspend
suspend -> interpret_answer -> update_hypotheses -> detect_gaps
detect_gaps -> detect_contradictions -> request_clarification | next question | synthesis
synthesize_identity -> suspend -> request_identity_review -> suspend
suspend -> revise_identity -> request_identity_review
suspend -> approve_identity -> persist_identity_version -> complete
```

Cycles are explicit and opt-in. Every repeated business-node execution has a
distinct node-run identity. Review actions and roles are declared on the graph,
and only `request_revision` may resume the repeatable review cycle. Budgets,
timeouts, retries, checkpoints, idempotency, events, capability boundaries,
and state mutation paths remain versioned and explicit.

The executable TypeScript source is
`src/lib/profile-anamnesis/graph.ts`; the machine-readable contract is
`architecture/examples/profile-anamnesis.graph.v1.json`.

## Profile And Identity Model

The domain includes tenant/user-scoped Profile, immutable ProfileVersion,
InterviewSession, AdaptiveQuestion, ordered InterviewTurn, Evidence,
Hypothesis, Gap, Contradiction, IdentityDraft, ApprovalProvenance, and immutable
IdentityVersion records.

Each synthesized field has a value or explicit unresolved reason, confidence,
status (`supported`, `inference`, or `unresolved`), and evidence references.
Approval records reviewer ID, reviewer role, review task, notes, and timestamp,
plus exact source session, graph run, and graph version. A later approved
identity supersedes rather than overwrites the previous version; one version is
explicitly active.

## Persistence And Restoration

- Phase 2 EventStore and CheckpointStore remain graph authority.
- A tenant-bound PostgreSQL JSONB aggregate adapter uses `SELECT ... FOR UPDATE`
  and revision compare-and-swap for atomic domain mutations.
- The PostgreSQL driver is injected through a provider-neutral transaction
  port; no database vendor library was added.
- Local JSON appears only in `src/lib/profile-anamnesis/testing/` for
  deterministic reconstruction tests and is never product persistence.
- Tests reconstruct domain and Phase 2 graph repositories, event/checkpoint
  stores, workflow handlers, and application services, then resume the exact
  graph run without resetting budgets, questions, review, or provenance.

## Human Review And Versioning Evidence

The identity draft submission creates a durable ReviewTask and suspends the
graph. The application checks tenant, profile, run, task, gate, role, and
available action before resolution. Approval, rejection, cancellation, and
revision request are durable review decisions. Duplicate task resolution is
rejected. Revision produces a new draft with parent lineage and a fresh review
task. Approval persists one immutable IdentityVersion under an idempotent tool
side effect, activates it exactly once, and records full human provenance.

## UI Boundary Evidence

The minimal App Router UI includes profile creation/selection, start/resume or
cancel, one-question-at-a-time text input, adaptive progress, answer history,
hypotheses, gaps, contradictions, draft inspection, durable review actions,
approved identity, and immutable version history.

The Route Handler has a closed command allowlist and constructs server-owned
actor scopes. It never accepts a next node or arbitrary workflow status. React
renders interview content as text and does not use raw HTML. A rendered browser
inspection verified the desktop flow and a 390px viewport: no horizontal
overflow, semantic labels, one live status region, visible focus rules, native
keyboard controls, and touch targets above 44px.

The preview composition is intentionally in memory. A production composition
must inject the PostgreSQL domain store, durable Phase 2 stores, and real
authentication; the UI itself is not persistence authority.

## Files Created And Modified

Created:

```text
architecture/examples/profile-anamnesis.graph.v1.json
db/migrations/profile-anamnesis/0002_phase3_profile_anamnesis.sql
docs/adr/ADR-004-repeatable-graph-nodes-and-review-resumption.md
docs/architecture/profile-anamnesis-phase-3.md
docs/phase-3-closure-report.md
docs/phase-3-requirement-test-matrix.md
src/app/api/profile-anamnesis/route.ts
src/app/profile-anamnesis-client.tsx
src/lib/profile-anamnesis/application.ts
src/lib/profile-anamnesis/capabilities.ts
src/lib/profile-anamnesis/graph.ts
src/lib/profile-anamnesis/handlers.ts
src/lib/profile-anamnesis/index.ts
src/lib/profile-anamnesis/postgresDocumentStore.ts
src/lib/profile-anamnesis/repository.ts
src/lib/profile-anamnesis/serverRuntime.ts
src/lib/profile-anamnesis/testing/fileDocumentStore.ts
src/lib/profile-anamnesis/types.ts
src/lib/profile-anamnesis/validation.ts
src/lib/profile-anamnesis/workflow.ts
src/tests/profile_anamnesis_app_boundary_tests.ts
src/tests/profile_anamnesis_migration_validation.ts
src/tests/profile_anamnesis_sensitive_log_scan.ts
src/tests/profile_anamnesis_tests.ts
```

Modified:

```text
architecture/schemas/review-task.schema.json
docs/roadmap.md
package.json
src/app/globals.css
src/app/layout.tsx
src/app/page.tsx
src/lib/graph-kernel/executor.ts
src/lib/graph-kernel/observability.ts
src/lib/graph-kernel/persistence/repository.ts
src/lib/graph-kernel/persistence/telemetry.ts
src/lib/graph-kernel/stores.ts
src/lib/graph-kernel/types.ts
src/lib/graph-kernel/validation.ts
```

## Commands Executed And Results

```text
npm.cmd run test:graph-kernel
Graph kernel tests: 97 passed, 0 failed.

npm.cmd run test:graph-persistence
Graph persistence tests: 73 passed, 0 failed.

npm.cmd run test:profile-anamnesis
Profile Anamnesis tests: 55 passed, 0 failed.

npm.cmd run test:profile-anamnesis-app
Profile Anamnesis application/UI boundary tests: 6 passed, 0 failed.

npm.cmd run lint:graph-kernel
Passed with no errors or warnings.

npm.cmd run lint:graph-persistence
Passed with no errors or warnings.

npm.cmd run lint:profile-anamnesis
Passed with no errors or warnings.

npx.cmd tsc --noEmit --pretty false
Passed.

npm.cmd run validate:graph-persistence-migrations
Passed.

npm.cmd run validate:profile-anamnesis-migrations
Passed.

npm.cmd run scan:graph-persistence-sensitive-logs
Passed.

npm.cmd run scan:profile-anamnesis-sensitive-logs
Passed.

npm.cmd run build
Passed. Next.js 16.2.11 compiled, type-checked, and generated 13 static pages.

git diff --check
Passed.
```

## Individual Phase 3 Test Results

Every test below passed:

1. profile lifecycle: create profile persists an unapproved profile and immutable initial profile version
2. profile lifecycle: multiple profiles are listed and command retry is idempotent
3. profile lifecycle: tenant isolation rejects a cross-tenant read
4. profile lifecycle: user isolation rejects another non-reviewer user
5. profile lifecycle: profile selection is per tenant and user
6. profile lifecycle: nonexistent profile is rejected
7. profile lifecycle: invalid direct eligible transition is not exposed and repository rejects protected status
8. profile lifecycle: unapproved profile cannot masquerade as eligible
9. interview lifecycle: start session compiles the real graph and suspends with one initial question
10. interview lifecycle: duplicate start command and a second start do not create duplicate active sessions
11. interview lifecycle: valid answer is ordered and the next pending question is restored as a projection
12. interview lifecycle: owner cancellation durably resolves the answer gate and permits a new session
13. interview lifecycle: malformed empty answer is rejected before graph mutation
14. interview lifecycle: answer for another session is rejected
15. interview lifecycle: answer for another profile is rejected
16. interview lifecycle: duplicate answer submission cannot duplicate a turn
17. interview lifecycle: active session, question, graph state, and budgets restore after adapter reconstruction
18. interview lifecycle: restored checkpoint continues without replaying completed nodes
19. adaptive flow: initial context question targets profile purpose and impulse
20. adaptive flow: answer updates hypotheses and detects unresolved gaps
21. adaptive flow: deterministic contradiction detector preserves supporting and contradicting links
22. adaptive flow: blocking gap enters clarification branch and a later answer returns to analysis
23. adaptive flow: sufficient evidence takes deterministic synthesis branch after three turns
24. adaptive flow: incomplete evidence terminates at maximum-turn policy with unresolved fields
25. adaptive flow: token budget warning is emitted without pretending the questionnaire is fixed
26. adaptive flow: hard token budget exhaustion prevents unbounded continuation
27. evidence and hypotheses: support links and confidence are persisted against interview turns
28. evidence and hypotheses: unresolved assumption remains explicit and never becomes approved fact automatically
29. evidence and hypotheses: invalid evidence reference is rejected
30. evidence and hypotheses: cross-session evidence is rejected
31. identity synthesis: valid structured draft preserves unresolved fields and evidence mapping
32. identity synthesis: deterministic answers produce the same identity package
33. identity synthesis: malformed structured model output suspends and creates no draft
34. identity synthesis: unsupported generated assertion is rejected
35. identity synthesis: revision creates a new draft with explicit parent lineage
36. review: draft submission creates a durable review task and graph remains suspended
37. review: authorized approval completes exactly once and records reviewer provenance
38. review: unauthorized reviewer cannot resolve identity approval
39. review: rejection is durable and leaves the profile ineligible
40. review: revision request creates a new pending task and old task is no longer pending
41. review: duplicate resolution is prevented
42. review: profile/run/task mismatch is rejected
43. review: pending identity review survives full persistence reconstruction
44. versioning: approved identity is immutable and one active version is selected
45. versioning: a later approved revision supersedes but never overwrites the active version
46. versioning: exact session, graph version, graph run, review, role, and time provenance is preserved
47. versioning: restart and retry do not duplicate approved identity versions
48. queries and UI boundary: profile list, current session, pending question, unresolved items, and draft are scoped projections
49. queries and UI boundary: approved identity projection appears only after durable approval
50. security: prompt-injection-like answer remains quoted user data and cannot change graph routing or tools
51. security: strict structured command validation rejects unknown fields and invalid identifiers
52. security: default telemetry redacts raw sensitive interview payloads
53. security: review action remains tenant-scoped even for an authorized role
54. profile persistence: PostgreSQL adapter executes tenant-bound atomic repository mutations
55. profile persistence: PostgreSQL adapter surfaces optimistic revision conflicts
56. app boundary: profile creation and selection use typed services
57. app boundary: adaptive interview reaches a reviewable structured draft
58. app boundary: durable revision and approval complete through allowlisted commands
59. app boundary: arbitrary workflow status mutation is rejected
60. UI boundary: safe text rendering and semantic form labels are present
61. UI boundary: keyboard focus, touch targets, and mobile layout are explicit

The requirement-to-test mapping is in
`docs/phase-3-requirement-test-matrix.md`.

## Failures Introduced And Resolved

- Initial Phase 3 test compilation exposed incorrect telemetry export imports
  and an async assertion signature; both were corrected.
- Budget tests exposed that graph-level hard budget failure could be converted
  into a node suspension. The executor now preserves the graph-level terminal
  decision before node failure behavior.
- Reviewer rejection exposed that lifecycle projection must execute under the
  profile-owner scope while retaining reviewer provenance in the decision.
- Sensitive-log verification exposed answer text nested inside review payloads;
  the default recursive redaction set now covers interview text and notes.
- UI boundary testing exposed a redundant revision submission assumption; the
  executable graph correctly creates the next identity approval task directly.
- Rendered browser inspection exposed duplicate success live-region
  announcements and English/camel-case dimension labels; both were corrected.

## Pre-Existing Failures And Repository State

No required Phase 1, Phase 2, or Phase 3 validation lane has a known failure.
The repository still contains pre-existing editorial and video API routes that
are outside Phase 3; the Phase 3 page does not call or expose them. Protected
pre-existing untracked artifacts (`data/media/`, `lanzar_impulso.bat`, and
`public/`) were not modified or staged.

## Unresolved Risks

- Production authentication and server-owned tenant/user discovery remain
  deferred; the local preview uses fixed demo actors.
- PostgreSQL was exercised on version 17.10 with isolated schemas, checksum
  mismatch detection, row locks, reconstruction, and restart smoke. Production
  deployment operations remain environment-specific.
- Tenant JSONB aggregates optimize vertical-slice atomicity, not large-scale
  analytical querying; normalized read projections may be needed later.
- Authorized audited profile erasure and legal retention configuration remain
  future work; destructive deletion is deliberately not exposed.
- Deterministic capabilities remain the safe default. Real Gemini and
  OpenRouter adapters have synthetic live evidence, but human quality and
  private-data routing remain separate product-validation concerns.

## Technical Debt

- Add live PostgreSQL integration tests in deployment infrastructure.
- Compose production repositories and authentication through environment-owned
  dependency injection instead of the local preview runtime.
- Add browser automation with an accessibility engine when that dependency is
  selected; Phase 3 currently uses semantic source assertions and rendered
  viewport inspection.
- Add voice only behind `InterviewInputAdapter`, with consent and transcript
  provenance, in a separately authorized phase.

## Proposed Phase 4 Scope — Not Authorized

The exact proposed Phase 4 boundary is: manual source-item import, candidate
evaluation, corroboration, editorial notes, claim provenance, script
generation, spoken and on-screen citations, and editorial/script approvals.
It must remain outside the Profile Anamnesis workspace and requires explicit
user authorization before implementation.

No radial editorial navigator, source ingestion, candidate scoring, editorial
package, script generation, production planning, media QA, publication,
analytics, learning loop, realtime voice, or Phase 4 workflow was implemented
as part of Phase 3. The only external-provider scope added was the explicit
BYOK model boundary and its synthetic validation.

## Final extension closure addendum — 2026-08-09

The extension audit confirmed that the original Profile vertical slice,
PostgreSQL operationalization, provider-neutral gateway, Identity radial UX,
and live-provider validation now satisfy their recorded contracts.

P3-AI-002 concluded with two controlled OpenRouter observations against the
same Gemma/Darkbloom request. The endpoint-advertised `max_tokens=128` variant
passed with HTTP 200, schema-valid JSON, router attempt 1, caller cost USD 0,
and no retry/fallback. The final `max_completion_tokens=128` variant was
filtered with HTTP 404 at router attempt 0 before Darkbloom. This establishes a
route-specific compatibility contract without weakening the default adapter
for other models. Omitting ZDR is allowed only for the exact synthetic fixture;
the adapter blocks every other use before transport.

The temporary inference actions were removed from the model-settings Route
Handler. Dynamic free-model behavior remains RESOLVE → VALIDATE → PIN; an
unavailable pinned model pauses rather than changing silently.

Before and after PostgreSQL restart and migration validation, the preserved
`Dato contra relato` Profile remained eligible with active approved
IdentityVersion 1, 3 interview turns, 8 evidence records, 8 hypotheses, 11
gaps, and 0 active contradictions.

Final current gates:

- 31 core, 97 Graph Kernel, 73 graph persistence, 55 Profile Anamnesis, 10
  App/UI boundary, 109 Model Gateway, 11 live-provider mock, 61 Identity radial,
  and 13 Alpha readiness tests passed;
- PostgreSQL 17.10 integration passed 36/36 and Alpha restart smoke passed 6/6;
- migrations 0001–0009 applied and validated with checksums;
- global ESLint, TypeScript, all sensitive-data scans, Next.js 16.2.11
  production build, and `git diff --check` passed;
- one of two authorized final probes was consumed, with zero retries, zero
  fallback, no real user data, and no observed non-zero caller cost.

Human Lane B and subjective quality scoring are retained as separately
authorized product validation. They do not reopen the engineering phase.
Phase 4 remains unstarted and requires explicit authorization.
