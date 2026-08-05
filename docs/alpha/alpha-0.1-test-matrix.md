# Alpha 0.1 Identity test matrix

| Requirement | Automated or human evidence | Lane / artifact |
|---|---|---|
| Clean Docker state setup | Conditional creation of owned network, volume, and container; real clean schema migration | `test:alpha-readiness`, `alpha:smoke` |
| Repeated setup | Existing resources are reused; migrations apply twice with identical manifest | `test:alpha-readiness`, `alpha:smoke` |
| PostgreSQL health detection | Docker health polling plus SQL readiness, migration, and store checks | `alpha:status`, `alpha:smoke` |
| Migration apply and validation | Apply followed by checksum validation on every setup; clean smoke schema | `alpha:setup`, `alpha:smoke`, existing migration lanes |
| Data preserved after stop/start | Exact session/question after first container restart; approved version after second | `alpha:smoke`, human guide steps 5–6 and 13 |
| Reset refuses without confirmation | Script exits 64 before loading Docker helpers | `test:alpha-readiness` |
| Reset affects only Alpha data | Exact ownership labels required before exact container/volume removal | `test:alpha-readiness`; operator inspection |
| Application refuses memory fallback | Alpha configuration rejects `memory` and start sets `postgres` | `test:alpha-readiness` |
| Local actor remains server-owned | Injected body actor ignored; fixed Alpha owner/reviewer returned | `test:alpha-readiness`, app boundary tests |
| Alpha health/status reporting | Browser health metadata and PowerShell status output | `test:alpha-readiness`, `alpha:status` |
| Profile creation through restart | Real PostgreSQL Profile A, two answers, container restart, exact resume | `alpha:smoke` |
| Draft revision and approval | Deterministic draft, requested revision lineage, durable approval | `alpha:smoke`, app boundary tests |
| Profile isolation | Profile B begins without Profile A session, turns, or draft | `alpha:smoke`, human guide step 14 |
| Tenant isolation | Other smoke tenant sees no profiles | `alpha:smoke`, PostgreSQL integration lane |
| Immutable version restoration | One approved version restored after second container restart | `alpha:smoke` |
| No n8n or unrelated-container interaction | Non-Alpha container start/restart/status snapshot unchanged | `alpha:smoke`; static command scan |
| No protected-artifact mutation | Alpha scripts contain no protected paths; before/after Git status recorded | `test:alpha-readiness`; readiness report |
| Browser loading/error/readiness states | Loading, retry, friendly error, diagnostic details, visible Alpha/persistence labels | app boundary test, lint, build, human guide |
| Keyboard and 390px mobile usability | Semantic controls, 44px targets, focus styles, single-column layout, visible Alpha label | app boundary test, CSS lint, human inspection |
| Sensitive-log safety | Existing Profile Anamnesis and graph-persistence scans | required sensitive-log lanes |

## Required regression and release gates

- `npm.cmd run test:graph-kernel`
- `npm.cmd run test:graph-persistence`
- `npm.cmd run test:profile-anamnesis`
- `npm.cmd run test:profile-anamnesis-app`
- `npm.cmd run test:profile-anamnesis-postgres`
- `npm.cmd run test:alpha-readiness`
- `npm.cmd run alpha:smoke`
- `npm.cmd run lint:graph-kernel`
- `npm.cmd run lint:graph-persistence`
- `npm.cmd run lint:profile-anamnesis`
- `npm.cmd run lint:alpha-readiness`
- `npx.cmd tsc --noEmit --pretty false`
- `npm.cmd run build`
- `npm.cmd run validate:graph-persistence-migrations`
- `npm.cmd run validate:profile-anamnesis-migrations`
- `npm.cmd run scan:graph-persistence-sensitive-logs`
- `npm.cmd run scan:profile-anamnesis-sensitive-logs`
- `git diff --check`
