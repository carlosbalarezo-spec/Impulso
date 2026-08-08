# P3-AI-002 requirement and test matrix

`READY` means credential-free implementation/test readiness, not a real-provider
pass. `OPEN` requires the user-selected live run or human judgment.

| Requirement | Implementation/evidence | Automated lane | State |
| --- | --- | --- | --- |
| Baseline and isolated branch | verified baseline commit and protected untracked inventory | Git inspection | READY |
| User-selected provider; no hard-coded vendor | BYOK settings and provider-neutral registry | model gateway registry tests | READY |
| Default zero-cost candidate | replaceable `DefaultZeroCostModelPolicy`; OpenRouter / `microsoft/mai-ds-r1:free` remains candidate-only | metadata/default-policy tests | READY locally; OpenRouter live evidence OPEN |
| Runtime zero-price authority | exact provider/model metadata across required price dimensions; `VERIFIED_ZERO_COST` / `PAID` / `UNKNOWN` / `STALE` | OpenRouter pricing tests | READY |
| Paid execution activation | provider/model/reasoning/pricing/run-budget fingerprint; mismatch blocks before transmission | gateway paid-policy tests | READY |
| OpenRouter routing/privacy | fallback off, required parameters, data collection denied, explicit ZDR eligibility, allowlisted upstream provenance | adapter/default-policy/persistence tests | READY; actual route OPEN |
| Current capability eligibility | probe fingerprint and required capability set | gateway + live validation tests | READY |
| Synthetic Lane A | `LiveProviderValidationService.runSyntheticSmoke` and `/api/alpha-live`; separate historical failure and successful Gemini observations | live validation tests plus one authorized `gemini-3.5-flash-lite` request | PASSED for Gemini; Lane B remains OPEN |
| Minimum relevant context/privacy notice | context selector and interview consent | live partial-context test | READY |
| Normalized reasoning provenance | requested/effective level plus policy audit | live provenance test | READY; real evidence OPEN |
| Exact cost and usage | integer micros, provider/local categories, pricing states | gateway + live aggregation tests | READY; real totals OPEN |
| Per-call/node/run safety | preflight and transactional reservation | gateway cost tests | READY |
| Latency stages | request/provider/validation/commit fields | live audit tests | READY; real stats OPEN |
| Safe PostgreSQL persistence | migrations 0005/0006/0007 and repository reconstruction | migration validation + real PostgreSQL lane | READY |
| Secret/session restart contract | server vault availability and no-secret audit schema | gateway + live tests | READY; human restart OPEN |
| No implicit fallback | disabled route and live precondition | gateway + live bounded-repair tests | READY |
| Structured output / bounded repair | native provider schemas, A-G diagnostic taxonomy, validation and capped repairs | gateway + live failure tests plus Gemini Lane A | PASSED for Gemini Lane A; historical truncation retained by inference |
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
