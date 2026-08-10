# Phase 4 Closure Report

Closure result (2026-08-10): **PHASE_4_CLOSED**.

## Baseline And Canonical Scope

Phase 4 was implemented on `codex/phase-4-editorial-vertical-slice` from the
clean, verified Phase 3 closure at
`c33cee4c65cb8e7487c4f351c09f6aa1eb084cd5`.

The canonical definition was consistent across `docs/roadmap.md`, the Phase 3
closure, RCG-001 and convergence Waves 4 and 5: manual source-item import,
candidate evaluation, corroboration, editorial note, claim provenance, script
generation, spoken/on-screen citations, editorial/script approvals and the
command-free editorial radial presentation. No material product decision was
required. `D:\Impulso II` was not modified or evolved in parallel.

## Delivered Result

- `editorial_vertical_slice@v1.0.0` owns source import through immutable script
  completion, with zero retries and deterministic zero-cost capabilities.
- An active approved IdentityVersion is a fail-closed prerequisite.
- SourceItem, Evidence, Claim, Citation, Candidate, PolicyDecision,
  EditorialNote, ScriptDraft and ScriptVersion retain exact run/profile/tenant
  provenance.
- Manual sources always enter as `manual_unverified`. Only the corroboration
  ReviewTask can attach human-verification provenance.
- Claims require two distinct human-verified source URLs from distinct named
  publishers plus spoken and on-screen citations before script completion.
- Corroboration, editorial and script decisions suspend durably and resume only
  through authorized ReviewTasks. Rejection, cancellation and revision remain
  explicit without degrading an already approved editorial note.
- Immutable ScriptVersions use an order-independent canonical JSON hash.
- PostgreSQL migration 0010 adds a tenant aggregate with exact profile-scoped
  records, row locking, revision CAS and reconstruction alongside normalized
  graph and ReviewTask stores.
- The API exposes a scoped projection and four allowlisted commands; Phase 4
  legacy routes no longer use filesystem JSON as workflow authority.
- `/editorial` implements the eight-root radial taxonomy, reversible child
  drill-down, equivalent list, breadcrumbs, manual import, evaluation,
  narration/citation and review panels, visible synthetic labels and explicit
  Phase 5/6 unavailable states.

## Final-Gate Corrections

The closure rerun exposed and corrected two bounded defects:

1. the start-command parser once again rejects owner-supplied
   `human_verified`; manual imports can only start as `manual_unverified`;
2. `apply_corroboration` is repeatable, so a resumed corroboration cycle applies
   newly approved evidence instead of skipping an already completed node.

Both corrections are covered by the final 27-case domain/workflow suite and by
the real PostgreSQL reconstruction lane. No Phase 5 behavior was added.

## Security And Failure Behavior

Server-owned actors preserve tenant/user/role authority. Strict parsers reject
unknown fields, malformed IDs, URL credentials and cross-scope references.
Source text is untrusted data and is never rendered as HTML. The expanded
Phase 4 sensitive-log scan covered 23 files; the Profile and graph-persistence
scans also passed. A missing identity, unauthorized review, corrupt
aggregate/hash, unsupported claim or persistence failure fails closed with a
typed error; infrastructure failures are not relabeled as editorial
ineligibility.

No real model/provider probe was executed, no credential was used and Phase 4
incurred USD 0. The canonical source audit performed six read-only public-feed
checks; it made no authenticated request, write or provider call and is not
used as live-provider evidence.

## Final Validation Evidence

All evidence below was produced after the final hardening:

- editorial domain/workflow: **27 passed, 0 failed**;
- editorial application/API/UI boundary: **14 passed, 0 failed**;
- Phase 4 real PostgreSQL: **7 passed, 0 failed**;
- Profile Anamnesis real PostgreSQL regression: **37 passed, 0 failed**;
- baseline application: **31 passed, 0 failed**;
- graph kernel: **97 passed, 0 failed**;
- graph persistence: **73 passed, 0 failed**;
- Profile Anamnesis domain/workflow: **55 passed, 0 failed**;
- Profile Anamnesis application boundary: **10 passed, 0 failed**;
- Identity radial: **61 passed, 0 failed**;
- model gateway: **109 passed, 0 failed**;
- live-provider validation contracts, without a live probe: **11 passed, 0 failed**;
- Alpha readiness: **13 passed, 0 failed**;
- Alpha 0.3 real PostgreSQL smoke: **6 passed, 0 failed**;
- source audit: **6 sources successful, 0 failed, 246 items**;
- TypeScript, targeted ESLint, global ESLint and Next.js 16.2.11 production
  build: passed;
- Phase 4, Profile Anamnesis and graph-persistence migration validators:
  passed;
- Phase 4, Profile Anamnesis and graph-persistence sensitive-log scans:
  passed;
- `git diff --check`: passed.

The assertion-bearing test lanes total **545 passed, 0 failed**, plus the six
Alpha smoke checks and the source audit.

## PostgreSQL And Migrations

Real PostgreSQL 17.10 ran in isolated schemas. The final lanes proved:

- migrations 0001–0010 from a clean schema;
- repeated execution is idempotent;
- the updated-schema path adds the Phase 4 JSONB aggregate;
- real JSONB, tenant/profile isolation, row locking, revision CAS and runtime
  A→B→C reconstruction;
- exact restoration of pending ReviewTasks and one immutable ScriptVersion;
- Alpha `apply` and `validate` modes against the preserved local database;
- two Alpha container restarts with exact Profile/Identity restoration.

The Alpha smoke used only synthetic data in an isolated schema and removed that
schema afterward. Visual QA sent no editorial command (`POST` count: 0), so the
preserved Profile, IdentityVersion and ReviewTask data were not changed.

## Production Visual QA

The in-app browser policy rejected the local URL, so the authorized local
Playwright fallback exercised the final production build in Chrome at
1440×1000, 390×844 and 320×800. Manual screenshot inspection and DOM metrics
confirmed:

- all eight root sectors and the equivalent accessible route list;
- reversible four-child radial drill-down;
- readable desktop, 390 px and 320 px layouts;
- the complete manual-import form without clipping;
- zero horizontal overflow at every viewport;
- explicit Phase 5 unavailability without executing a node or creating data;
- zero page exceptions and zero failed page responses.

The only controls smaller than 44 px were native checkboxes; each is wrapped by
its full clickable label. A generic browser-level 404 console line appeared in
the first cold desktop context without a corresponding failed page response and
did not recur in either mobile context.

## Exclusions And Residual Risk

Phase 5 production packages, media adapters/QA, publication, analytics,
learning, automatic feeds, external source connectors and production identity
administration remain excluded. Phase 4 intentionally uses manual source
metadata and deterministic script drafting; editorial quality still depends on
human source verification and review. The bounded JSONB aggregate is suitable
for this vertical slice but may need relational read models if future volume or
cross-run discovery grows.

## Next Gate

The recommended next milestone is a separately authorized Phase 5 entry
contract that consumes only approved immutable ScriptVersions and defines the
production-package graph, asset provenance, media validation and final human QA.
