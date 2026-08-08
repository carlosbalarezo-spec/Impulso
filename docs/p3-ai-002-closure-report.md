# P3-AI-002 closure report

Status: **technical readiness implemented; no real credential or provider was
called during readiness implementation. Stage 1 and Stage 2 remain open.**

This report must not be interpreted as live-provider closure. It will be
completed only from persisted real-run evidence and the user's own evaluation.

## Identity and scope

- Baseline branch: `codex/identity-radial-ring-p3-ux-001`
- Baseline commit: `d5c00358606c1ddf41d8ebea3a794a3e9ee6a1e7`
- Working branch: `codex/live-provider-validation-p3-ai-002`
- Readiness commit: pending at the time this document was authored
- Final closure commit: not tested / open
- Phase 4: explicitly deferred; not begun
- Preserved Profile `Dato contra relato`: protected; post-live hash/query
  verification remains open

## Technical readiness evidence

Implemented: current endpoint/model capability eligibility; minimum-context
selection; explicit relevant-data consent; real/deterministic provenance;
per-call/node/run cost checks; unknown-pricing acknowledgement; safe PostgreSQL
execution audits; provider/local usage distinction; timing stages; Lane A
synthetic smoke; opt-in status/smoke/report commands; restart-visible runtime
identity; mandatory live-smoke fingerprint; secondary radial diagnostics; and
credential-free tests for failure, privacy, accounting, fallback, and authority
boundaries.

No production persona is inserted and no live provider is selected by code.

### Credential-free readiness regression evidence — 2026-08-08

| Lane | Result |
| --- | --- |
| Graph Kernel | 97 passed, 0 failed |
| Graph persistence | 73 passed, 0 failed |
| Profile Anamnesis | 55 passed, 0 failed |
| Profile application/UI boundary | 6 passed, 0 failed |
| Model Gateway | 48 passed, 0 failed |
| Identity radial | 61 passed, 0 failed |
| Alpha 0.3 readiness | 13 passed, 0 failed |
| P3-AI-002 live orchestration | 11 passed, 0 failed |
| Real PostgreSQL 17.10 integration | 34 passed, 0 failed |
| Isolated Alpha PostgreSQL restart smoke | 6 passed, 0 failed |
| Legacy core regression | 31 passed, 0 failed |
| Migration validations / sensitive scans | 5 lanes passed |
| Relevant targeted lints | 7 lanes passed |
| TypeScript / production build / `git diff --check` | passed |

The repository-wide legacy `npm.cmd run lint` is not a clean gate: it reports
17 errors and 5 warnings in unchanged legacy editorial/source files outside
this authorization. Every scoped Graph, persistence, Profile, gateway, radial,
Alpha, and live-validation lint passed. No excluded file was modified to hide
that inherited result.

## Stage 1 — technical live validation

| Required evidence | Result |
| --- | --- |
| Provider actually tested | not tested / open |
| Model actually tested | not tested / open |
| Normalized reasoning / effective policy | not tested / open |
| Credential storage mode / remains stored | not tested / open |
| Current probe and Lane A structured smoke | not tested / open |
| Real calls; successful/failed; retries/repairs | not tested / open |
| Input/output/cached/reasoning tokens | not tested / open |
| Estimated/provider-reported/reconciled cost | not tested / open |
| Latency and graph-commit timing | not tested / open |
| Schema/evidence/unsupported assertion failures | not tested / open |
| New real Anamnesis and identity synthesis | not tested / open |
| Restart recovery and credential behavior | not tested / open |
| ReviewTask and approval/revision outcome | not tested / open |
| Immutable approved IdentityVersion | not tested / open |
| `Dato contra relato` unchanged | not tested / open |

## Stage 2 — human quality validation

Outcome: not tested / open. The user must complete
`docs/alpha/alpha-0.3-human-evaluation.md`; Codex cannot supply the scores or
free-text judgment.

If Stage 1 later passes while Stage 2 remains open, this report must say exactly:
“Technical live-provider validation passed; human Alpha 0.3 quality validation
remains open.”

## Known limitations and deferrals

All unselected providers/models are deferred; one real provider is sufficient.
Private model comparison is not automatically executed. Production auth/TLS,
public deployment, streaming optimization, provider-funded billing, editorial
workflows, source ingestion, scripts, video, publishing, analytics, learning,
and the future editorial radial workspace are deferred.
