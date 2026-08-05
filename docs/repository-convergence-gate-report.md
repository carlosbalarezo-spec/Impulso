# Repository Convergence Gate Report

Gate: RCG-001

Date: 2026-08-04

## Executive Decision

Converge into one canonical repository through controlled vertical slices.
`D:\Impulso` remains canonical. `D:\Impulso II` is a read-only donor snapshot,
not a second source of truth. Preserve useful product intent, deterministic
policy ideas, visual language, terminology, and behavioral expectations; reject
local JSON workflow authority, UI/API status mutation, boolean approvals,
whole-database snapshots, and cross-repository runtime coupling.

This gate did not migrate product code and did not begin Phase 3.

## Repository Evidence

| Role | Path | Evidence |
| --- | --- | --- |
| Canonical | `D:\Impulso` | baseline `36621bf3ff566650c03407697c0f66cb27ade9d7`; branch `codex/repository-convergence-gate` |
| Donor | `D:\Impulso II` | branch `codex/initial-impulso-mvp`; no commits; no remotes; staged prototype plus unstaged edits |

The canonical convergence branch was created directly from the verified Phase 2
commit after `git cat-file -e '<hash>^{commit}'` succeeded. The protected
canonical untracked artifacts `data/media/`, `lanzar_impulso.bat`, and `public/`
were present before the gate and remain outside the commit.

The donor has 34 staged additions and ten paths with further unstaged changes:
`.gitignore`, `next-env.d.ts`, analytics/ingest/publishing routes,
`dashboard-client.tsx`, `globals.css`, `layout.tsx`, `news/ingest.ts`, and the
test suite. It has no non-ignored untracked files. Relevant ignored product files
are `.env`, the local database, launcher, and two icons. Secret values were not
read or recorded.

## Inspection Scope

Canonical inspection covered repository history/status, Phase 0 schemas and
Profile Anamnesis example, ADRs, system/domain/execution/security/threat/
provenance/review/testing/migration architecture, Phase 1 kernel types/events/
stores/executor/observability/tests/matrix, Phase 2 DDL/types/repository/stores/
queries/telemetry/health/tests/matrix, legacy DB/ranking/compliance/editorial/
source/video modules, Route Handlers, UI, package/build configuration, tests, and
roadmap.

Donor inspection covered its index and working-tree differences, Git config,
branch/history/remotes, package/config/docs, App Router pages/layout/client/CSS,
all eight routes, every domain/persistence module, test suite and fixtures,
structure-only local data, responsive/accessibility markers, environment example,
ignored icons, launcher, and current working-tree hashes. The PNG icon was
visually inspected. `.env` values, raw database values, node_modules, `.next`,
and generated/irrelevant media were excluded.

## Source Snapshot Method

`architecture/convergence/impulso-ii-snapshot-manifest.json` records current
working-tree byte size and SHA-256, Git porcelain state, ignored state,
inspection status, and the staged Git blob ID where present. This preserves the
working snapshot and its difference from the index without modifying the donor.
The database entry records only hash, size, categories, fields, counts, and
status counts; it contains no raw content.

## Commands Executed

- Canonical: `git status --short --branch`, `git status --short --ignored`,
  `git log --oneline --decorate`, `git remote -v`, `git cat-file -e`,
  `git switch -c`, file inventories, focused `rg`, and read-only file reads.
- Donor: Git status (including ignored), staged/unstaged name and stat diffs,
  `git ls-files -s`, branch/log/remotes/local config, file inventories, focused
  `rg`, structure-only JSON summary, SHA-256 hashing, and read-only file reads.
- Donor validation: `npm.cmd run typecheck` passed; inspected unit tests passed
  16/16 after a sandbox-only `esbuild spawn EPERM` required an outside-sandbox
  rerun.
- Canonical baseline validation: Graph Kernel tests passed 97/97 and graph
  persistence tests passed 73/73.
- Gate validation: JSON parse/disposition/completeness checks, required-file
  checks, scope checks, donor/canonical Git-integrity checks, and
  `git diff --check` are recorded in the Validations section.

## Commands Deliberately Not Executed

- No donor `git add`, commit, reset, restore, checkout, clean, stash, rebase, or
  merge; these would alter the protected snapshot/index.
- No donor `npm.cmd run dev` or launcher; the running app can write local JSON.
- No donor `npm.cmd run build`; Next.js may rewrite the tracked `next-env.d.ts`
  and a build was unnecessary for this architecture gate.
- No package install, dependency change, API request, data migration, product
  server, external service, remote configuration, merge, or repository copy.
- No canonical build, lint, or typecheck was run because no source, schema,
  package, or build configuration changed; the focused 97-test kernel and
  73-test persistence baselines were the useful regression checks.
- No secret-value inspection and no raw local database output.

## Material Repository Differences

Canonical-only strengths are the verified graph kernel and persistence/
observability foundation, schema/version/event/checkpoint/review/idempotency/
budget contracts, operational query model, PostgreSQL DDL, tenant/profile fields,
RSS ingestion, and mature video orchestration, media storage, rendering, QA,
authorization, and export evidence.

Donor-only product evidence is a compact source-to-manual-preparation flow,
visible mock labeling, simple source/citation/disclosure rules, control-room
layout, responsive collapse, native action buttons, and placeholders describing
Measure/Learn intent. No radial navigator or Profile Anamnesis implementation was
found.

Duplicated capabilities include Next.js/TypeScript setup, dashboard UI, local
JSON, candidates/ranking, compliance, editorial artifacts, analytics concepts,
video planning, statuses, APIs, and deterministic tests. Canonical video code is
substantially more complete; donor simplicity is reference, not replacement.

Conflicts include JSON versus Phase 2 persistence, global status versus graph/
domain lifecycles, boolean approval versus ReviewTask, whole snapshots versus
scoped projections, action-shaped routes versus graph commands, false
`published` state, claimed learning without evidence, no tenant/profile/auth,
naive source trust, and UI buttons that directly advance workflow state.

## Disposition Totals

Component totals: REUSE 1, ADAPT 10, REIMPLEMENT 3, RETIRE 16, and
PRESERVE_AS_REFERENCE 9 (39 total). The machine-readable manifest contains the
evidence, dependencies, target paths/phases, risks, and test disposition.

All eight current donor API route shells retire. Their 20 operation concepts map
to 7 future query endpoints, 8 graph-run commands, 3 human-review commands, 1
development-only fixture, and 1 internal application service.

Donor test totals: 8 retain as behavioral acceptance expectations, 5 adapt to
graph/UI integration, 2 replace with graph contracts, and 1 retires as an unsafe
parser expectation. The suite-level manifest decision is
PRESERVE_AS_REFERENCE because the file cannot move unchanged.

## Product And UI Decisions

The donor's dark semantic tokens, restrained panels, native buttons, warnings,
mock labeling, and responsive intent may be adapted. Its all-in-one dashboard,
pill timeline, inline command coupling, and local snapshot model are not future
UI architecture.

The radial surface is a presentation navigator over a cyclical editorial route
model. It preserves parent context and reversible navigation, but selecting a
ray never executes, advances, retries, approves, publishes, or cancels work.
Commands, ReviewTask actions, query projections, and presentation state are
separate contracts.

Profile Anamnesis is a profile lifecycle outside the radial editorial cycle. A
new profile must obtain an approved IdentityVersion before entering the radial
workspace. Identity revision remains separate; the previous approved version
stays active until a successor is approved. Profile switching occurs in the App
Shell and clears profile-bound presentation state.

## Persistence Decision

Donor local JSON is retired as workflow authority. Phase 2 stores own graph
operations; Phase 3 must add tenant/profile-scoped identity domain repositories
linked to GraphRun/NodeRun/ReviewTask provenance. The Phase 2 file adapter is
test infrastructure only, not production persistence. No dual-write is allowed.

The inspected donor data is reference/migration-planning evidence only. Draft
artifacts may be future migration candidates, but approval, QA, publication,
trust, and learning statuses lack sufficient provenance and must not be imported
as facts.

## Security Findings

- Donor routes have no authentication, tenant/profile authorization, boundary
  schemas, idempotency, rate limits, or least-privilege projections.
- Human approvals are server-supplied booleans rather than reviewer decisions.
- External raw text is stored and scored without prompt-injection isolation,
  URL safety, retrieval provenance, or content hashes.
- Trust can be elevated by keywords such as `oficial`; IDs use time/randomness.
- Whole-file JSON writes can lose concurrent updates and cannot atomically pair
  domain writes with execution events.
- The current publication route creates a false status trail; analytics claims
  learning without evidence or model/policy version.
- Donor policy lists are useful but unversioned, incomplete, and English-centric.
- Phase 2 query methods that accept only graphRunId and unfiltered pending-review
  queries require a tenant/profile-scoped authorization facade before exposure.

## Migration Sequence

The approved future order is: preserve snapshot; normalize contracts; implement
the separately authorized Phase 3 profile slice and limited shell; establish
scoped read/review surfaces; build radial navigation as presentation in Phase 4;
migrate editorial slices; adapt canonical production/QA; implement publication/
Measure/Learn; then retire JSON authority and archive the donor after acceptance.
Every wave's prerequisites, exclusions, acceptance, rollback, tests, owner, and
risk are in `docs/convergence/migration-sequence.md`.

## Phase 3 Entry Contract Summary

Phase 3 may adapt only limited shell tokens/layout intent, relevant identity
safety policy intents, human-gate copy, and focused test expectations. It must
implement profile create/select, Anamnesis graph execution, interview evidence,
hypotheses/gaps/contradictions, identity draft/version, durable review, revision,
approval, persistence, observability, isolation, and accessibility as one slice.

It may not use donor APIs, JSON persistence/data, global statuses, approval
booleans, editorial routes or UI, radial navigation, production, publication,
metrics, learning, or integrations. Phase 4 is not authorized.

## Unresolved Questions

- Production authentication provider, tenant membership model, and reviewer-role
  administration.
- Production PostgreSQL adapter/migration runner and backup/retention operations.
- Exact Profile/Identity domain schemas and privacy/retention policy for
  interview evidence.
- Policy ownership, localization, and clinical/minor escalation roles.
- User validation of radial geometry, terminology, and mobile information density.
- Brand rights/approval for the donor icon.
- Whether legacy canonical dashboard/routes remain available during migration;
  any bridge requires a separately approved read-only or graph-command design.

## Risks And Technical Debt

Highest risks are cross-tenant query exposure, identity evidence privacy,
mistaking navigation for execution, importing unproven approvals, duplicated
canonical/donor video concepts, and premature donor archive. Existing canonical
legacy routes/UI still bypass graph authority and global lint debt remains legacy
technical debt. Phase 2 has no production PostgreSQL adapter or telemetry backend.
The donor's lack of a commit makes preservation dependent on this gate manifest.

## Files Created Or Modified

- Two manifests under `architecture/convergence/`.
- Twelve convergence documents under `docs/convergence/`.
- `docs/adr/ADR-003-repository-convergence.md`.
- This gate report.
- `docs/roadmap.md`.

No source code, schema, database migration, package file, lockfile, test file,
configuration file, API, Graph Kernel file, Phase 2 persistence file, donor file,
or protected canonical artifact was modified.

## Validations

- Required artifacts: PASS, 17/17 paths exist.
- JSON parse and permitted disposition values: PASS, 39 component records and
  42 snapshot records.
- Component/API/flow completeness: PASS, 39/39 material files, 8/8 routes, and
  12/12 MVP flow steps covered.
- Donor snapshot reconciliation: PASS, 39 current SHA-256/size checks and every
  staged index blob matched.
- Phase boundary and sensitive-data scan: PASS.
- Donor Git state unchanged: PASS before commit; final status is rechecked after
  commit.
- Canonical scope and protected artifacts: PASS; only 16 new gate files and the
  roadmap are in scope.
- Canonical Graph Kernel baseline: PASS, 97/97.
- Canonical graph persistence baseline: PASS, 73/73.
- `git diff --cached --check`: PASS with the complete 17-file gate scope staged.

## Final Commit Evidence

The single planned commit subject is `docs(architecture): complete repository
convergence gate`. Its exact hash is obtained with `git rev-parse HEAD` after the
commit and reported in the RCG-001 closure response. A commit cannot embed its
own final hash without changing that hash.

The actual post-commit canonical `git status --short` contract, to be verified
immediately after commit, is:

```text
?? data/media/
?? lanzar_impulso.bat
?? public/
```

The actual post-gate donor status must exactly retain 34 staged additions with
the same ten `AM` paths and the same relevant ignored files documented in the
baseline. The final closure response reports both exact statuses.

Neither repository was merged. No donor index or data changed. No product
migration occurred. Phase 3 did not begin.
