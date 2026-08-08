# P3-AI-002 requirement and test matrix

`READY` means credential-free implementation/test readiness, not a real-provider
pass. `OPEN` requires the user-selected live run or human judgment.

| Requirement | Implementation/evidence | Automated lane | State |
| --- | --- | --- | --- |
| Baseline and isolated branch | verified baseline commit and protected untracked inventory | Git inspection | READY |
| User-selected provider; no hard-coded vendor | BYOK settings and provider-neutral registry | model gateway registry tests | READY |
| Current capability eligibility | probe fingerprint and required capability set | gateway + live validation tests | READY |
| Synthetic Lane A | `LiveProviderValidationService.runSyntheticSmoke` and `/api/alpha-live` | live validation tests | READY; real call OPEN |
| Minimum relevant context/privacy notice | context selector and interview consent | live partial-context test | READY |
| Normalized reasoning provenance | requested/effective level plus policy audit | live provenance test | READY; real evidence OPEN |
| Exact cost and usage | integer micros, provider/local categories, pricing states | gateway + live aggregation tests | READY; real totals OPEN |
| Per-call/node/run safety | preflight and transactional reservation | gateway cost tests | READY |
| Latency stages | request/provider/validation/commit fields | live audit tests | READY; real stats OPEN |
| Safe PostgreSQL persistence | migration 0005 and repository reconstruction | migration validation + real PostgreSQL lane | READY |
| Secret/session restart contract | server vault availability and no-secret audit schema | gateway + live tests | READY; human restart OPEN |
| No implicit fallback | disabled route and live precondition | gateway + live bounded-repair tests | READY |
| Structured output / bounded repair | schemas, validation and capped repairs | gateway + live failure tests | READY; natural real outcome OPEN |
| Evidence and quotation fidelity | active-session reference validation | Profile + gateway evidence tests | READY; real result OPEN |
| Graph/model authority boundary | Graph Kernel transitions and mandatory ReviewTask | Profile + gateway authority tests | READY |
| Live adaptive Anamnesis and synthesis | existing real adapter for all declared capabilities | adapter contract tests | READY; Lane B OPEN |
| Run diagnostics | safe aggregate report and radial secondary panel | live report tests | READY; real report OPEN |
| Restart durability | PostgreSQL runtime reconstruction and runtime IDs | real PostgreSQL lane | READY; in-run restart OPEN |
| Human review and immutable IdentityVersion | existing ReviewTask command path/versioning | Profile + PostgreSQL tests | READY; live outcome OPEN |
| Human quality | Alpha 0.3 evaluation form | human-only | OPEN |
| Preserved `Dato contra relato` | explicit exclusion and before/after verification protocol | post-run safe verification | OPEN |
| Phase 4 exclusion | no authorized Phase 4 code or workflow | diff review | READY |

Credential-free regression commands include TypeScript, lints, Graph Kernel,
persistence, Profile, application boundary, gateway, radial, Alpha readiness,
migration/security validation, production build, and real PostgreSQL. Actual
counts belong in the closure report after the final post-live run.
