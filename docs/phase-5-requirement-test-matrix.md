# Phase 5 Requirement-to-Test Matrix

## Result

**PHASE_5_CLOSED**. Production Package and QA, plus RCG-001 Wave 6, are
implemented without starting Phase 6. Final evidence comprises 27
domain/workflow cases, 15 API/UI boundary checks, 9 real PostgreSQL checks, 55
canonical video checks, all 545 prior assertions, Alpha smoke, TypeScript,
lint, build, migrations, security scans and desktop/390 px/320 px QA.

| Requirement | Evidence | Result |
|---|---|---|
| Consume only approved immutable ScriptVersion | ApprovedScriptPort, canonical hash verification, domain and API boundary tests | PASS |
| Use a separate production graph | `production_package_qa@v1.0.0`, graph compilation and PostgreSQL normalized run | PASS |
| Produce a versioned ProductionPackage | Deterministic adapter, integrity hash and domain tests | PASS |
| Preserve storyboard-to-script linkage | Scene segment IDs, narration and citation-link assertions | PASS |
| Preserve asset provenance, rights and checksums | AssetManifest domain checks, UI projection and PostgreSQL round trip | PASS |
| Declare provider-neutral production adapters | `ProductionAdapter`; deterministic zero-cost implementation | PASS |
| Keep legacy JSON out of workflow authority | Migration/store boundary assertions; normalized graph and ReviewTask rows | PASS |
| Require human plan approval | `production_plan_approval_gate` role and provenance tests | PASS |
| Require authorized media submission | `media_validation_gate`, production-operator role and strict parser | PASS |
| Validate media properties | Fourteen-control report plus 55 real FFmpeg/ffprobe video checks | PASS |
| Compare transcript with approved narration | Normalized exact-comparison passing and failure-loop tests | PASS |
| Validate spoken citations | QA check and script/storyboard provenance assertions | PASS |
| Validate on-screen citations | QA check and UI/API boundary assertions | PASS |
| Validate branding | Required token set and passing/failing QA | PASS |
| Validate disclosure | Asset flag, required text and QA control | PASS |
| Loop failed QA without approval | Failed-report persistence, fresh ReviewTask and zero approved-version test | PASS |
| Require final human approval | `final_media_approval_gate`; checksum-bound approval test | PASS |
| Persist immutable ApprovedMediaVersion | Canonical hash, exact link set and runtime D reconstruction | PASS |
| Preserve idempotency | Command receipts, graph side-effect keys and replay assertion | PASS |
| Reconstruct suspended workflows | PostgreSQL runtime A→B→C→D lane | PASS |
| Isolate tenant/profile/user data | Repository fingerprint, scoped projection and real PostgreSQL test | PASS |
| Handle concurrency durably | Row lock, revision CAS and prior real PostgreSQL concurrency regressions | PASS |
| Keep graph at zero cost without fallback | Graph budget, deterministic adapter and no external probe | PASS |
| Keep radial navigation command-free | API/UI source assertions and browser POST monitoring | PASS |
| Activate Visualizar and production Verificar | UI boundary and visual QA | PASS |
| Label synthetic output visibly | `SIMULADO` projection and boundary assertion | PASS |
| Support desktop, 390 px and 320 px | Local Chrome screenshots, DOM metrics and interaction QA | PASS |
| Keep publication/metrics/learning out | Closed API allowlist and unavailable Phase 6 UI | PASS |
| Apply migration from clean, repeat and updated state | PostgreSQL 17.10 isolated schemas plus preserved Alpha apply/validate | PASS |
| Preserve BYOK and security invariants | prior 545 regressions, sensitive scans, no credential/provider call | PASS |

## Final Commands

```text
npm.cmd run test:production-workflow                 # 27
npm.cmd run test:production-workflow-app             # 15
npm.cmd run test:production-workflow-postgres        # 9
npm.cmd run test:video                               # 55
powershell -File scripts/alpha/validate-postgres-regression.ps1 # 37 + 7 + 9
npm.cmd run test                                      # 31
npm.cmd run test:graph-kernel                         # 97
npm.cmd run test:graph-persistence                    # 73
npm.cmd run test:profile-anamnesis                    # 55
npm.cmd run test:profile-anamnesis-app                # 10
npm.cmd run test:identity-radial                      # 61
npm.cmd run test:editorial-workflow                  # 27
npm.cmd run test:editorial-workflow-app              # 14
npm.cmd run test:model-gateway                       # 109
npm.cmd run test:live-provider-validation            # 11
npm.cmd run test:alpha-readiness                     # 13
npm.cmd run alpha:smoke                               # 6
npm.cmd run validate:production-workflow-migrations
npm.cmd run scan:production-workflow-sensitive-logs
npm.cmd run lint:production-workflow
npm.cmd run lint
npx.cmd tsc --noEmit
npm.cmd run build
git diff --check
```
