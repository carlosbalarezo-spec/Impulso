# Phase 4 Requirement-to-Test Matrix

## Result

**PHASE_4_CLOSED**. The canonical Editorial Vertical Slice and RCG-001 Waves 4
and 5 are implemented and validated. Final evidence comprises 27
domain/workflow cases, 14 application/API/UI boundary checks, 7 Phase 4 real
PostgreSQL checks, 37 Profile PostgreSQL regressions, the canonical regression
lanes, Alpha smoke, TypeScript, lint, production build, migrations, security
scans and production visual QA.

| Requirement | Evidence | Result |
|---|---|---|
| Require an active approved IdentityVersion | Domain eligibility test; production eligibility port; PostgreSQL reconstruction | PASS |
| Import manual sources as unverified | Strict parser rejects owner-supplied verification; UI emits `manual_unverified`; PostgreSQL persistence check | PASS |
| Keep untrusted source text inert | Prompt-like source test; React text rendering; no `dangerouslySetInnerHTML` | PASS |
| Evaluate candidates under a versioned policy | Scoring/policy tests; `EDITORIAL_POLICY_VERSION` | PASS |
| Make scoring deterministic | Injected graph clock and deterministic replay assertions | PASS |
| Fail closed for unsupported claims | Corroboration and citation coverage tests | PASS |
| Require independent human-verified corroboration | Distinct normalized URL and publisher checks; repeatable corroboration cycle | PASS |
| Preserve source-verification provenance | Source reviewer/time/task fields; existing-source verification test; PostgreSQL round trip | PASS |
| Preserve source, evidence, claim and citation provenance | Domain provenance tests and scoped projections | PASS |
| Produce spoken and on-screen citations | Script/citation coverage test | PASS |
| Create editorial notes only after corroboration | Graph ordering and suspension tests | PASS |
| Use ReviewTask as the only editorial approval authority | Editorial approval/rejection/revision tests | PASS |
| Use ReviewTask as the only script approval authority | Script approval/rejection/cancellation tests | PASS |
| Persist immutable approved ScriptVersions | Canonical hash, mutation detection and PostgreSQL reconstruction | PASS |
| Preserve revision lineage and idempotency | Revision and duplicate-command tests | PASS |
| Restore suspended runs after process reconstruction | PostgreSQL runtime A→B→C integration lane | PASS |
| Isolate tenant and profile data | Repository and PostgreSQL scope tests | PASS |
| Keep Phase 4 at zero provider calls and zero cost | Deterministic capability telemetry and source scan | PASS |
| Retire legacy JSON as Phase 4 authority | Application/API boundary test | PASS |
| Keep radial selection reversible and command-free | Boundary assertions and Playwright navigation with zero `POST` requests | PASS |
| Preserve an equivalent accessible list | Semantic DOM/source boundary and production browser QA | PASS |
| Support desktop, 390 px and 320 px | Production screenshots, readable layouts and zero-overflow metrics | PASS |
| Label mock/synthetic sources visibly | UI boundary assertion and `data-mock` presentation | PASS |
| Keep Phase 5 and 6 unavailable | Boundary assertion and production browser interaction | PASS |
| Apply migrations from clean and updated PostgreSQL | 7 Phase 4 checks, 37 Profile checks and Alpha apply/validate | PASS |
| Preserve the validated Alpha Profile | Isolated smoke schema; visual QA issued no editorial command; exact restart restoration | PASS |

## Final Commands

```text
npm.cmd run test:editorial-workflow                 # 27 passed
npm.cmd run test:editorial-workflow-app             # 14 passed
npm.cmd run test:editorial-workflow-postgres        # 7 passed
npm.cmd run test:profile-anamnesis-postgres         # 37 passed
npm.cmd run test                                    # 31 passed
npm.cmd run test:graph-kernel                       # 97 passed
npm.cmd run test:graph-persistence                  # 73 passed
npm.cmd run test:profile-anamnesis                  # 55 passed
npm.cmd run test:profile-anamnesis-app              # 10 passed
npm.cmd run test:identity-radial                    # 61 passed
npm.cmd run test:model-gateway                      # 109 passed
npm.cmd run test:live-provider-validation           # 11 passed
npm.cmd run test:alpha-readiness                    # 13 passed
npm.cmd run alpha:smoke                             # 6 passed
npm.cmd run validate:editorial-workflow-migrations
npm.cmd run validate:profile-anamnesis-migrations
npm.cmd run validate:graph-persistence-migrations
npm.cmd run scan:editorial-workflow-sensitive-logs # 23 files
npm.cmd run scan:profile-anamnesis-sensitive-logs
npm.cmd run scan:graph-persistence-sensitive-logs
npm.cmd run lint:editorial-workflow
npm.cmd run lint
npx.cmd tsc --noEmit
npm.cmd run build
git diff --check
```
