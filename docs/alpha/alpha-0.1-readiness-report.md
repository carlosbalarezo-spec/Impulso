# Alpha 0.1 Identity readiness report

Date: 2026-08-05

Baseline: `5df609384298887564cc48729442c9008f9fd5b4`

Branch: `codex/alpha-0.1-identity-readiness`

## Readiness decision

Alpha 0.1 is scoped to local Profile Anamnesis lifecycle testing with real PostgreSQL. It retains the Phase 3 business graph and deterministic capabilities. No Phase 4 workflow, provider, navigation, publishing, video, analytics, or learning feature is introduced.

## Implemented controls

- Dedicated, ownership-labeled Docker container, network, volume, database, ports, and server-owned Alpha tenant.
- PostgreSQL bound to `127.0.0.1:55432`; Next.js bound to `127.0.0.1:3101` using the supported Next.js 16 CLI hostname option.
- Generated ignored credential file; no committed password or secret-bearing connection string.
- Offline-safe, locally available `postgres:17-alpine` image behavior (`--pull never`) with explicit Docker/image prerequisite errors.
- Idempotent setup, Docker health polling, migration apply plus checksum validation, status, stop, reset, and smoke commands.
- Stop preserves the Alpha volume. Reset refuses without `--confirm`, validates ownership labels, and deletes only the exact Alpha container and volume before recreating an empty database.
- Explicit Alpha configuration requires development mode, PostgreSQL, and fixed server-owned actors. Memory fallback is rejected.
- Browser Alpha label, persistence and deterministic-engine labels, loading/retry/error states, visible profile/interview status, resume action, durable approval confirmation, artifact distinctions, and collapsed diagnostics for raw IDs.
- Real-PostgreSQL smoke design covering two container restarts, revision, approval, profile isolation, tenant isolation, version restoration, and unrelated-container invariance.
- Human protocol, feedback template, limitations, and requirement-to-test matrix.

## Safety review

- Protected untracked paths remain outside all Alpha scripts: `data/media/`, `lanzar_impulso.bat`, and `public/`.
- `D:\Impulso II` is not referenced or modified.
- P3-OG schemas are not reused. Automated Alpha smoke uses a random `alpha_smoke_*` schema inside the dedicated Alpha database and drops only that schema.
- No command enumerates and stops/removes containers. Destructive reset targets exact names only after two ownership-label checks.
- The workflow does not accept tenant, user, or role values from browser command bodies.
- No external model or provider credential is required.

## Validation record

Validation ran on Windows against Docker Engine 28.2.2 and PostgreSQL 17.10. Final reruns after code changes are the release authority.

| Gate | Result |
|---|---|
| `test:graph-kernel` | PASS — 97 tests |
| `test:graph-persistence` | PASS — 73 tests |
| `test:profile-anamnesis` | PASS — 55 tests |
| `test:profile-anamnesis-app` | PASS — 6 tests |
| `test:profile-anamnesis-postgres` | PASS — 28 tests on a fresh temporary schema in the dedicated Alpha database |
| `test:alpha-readiness` | PASS — 12 tests, including refusal and confirmed-reset fake-Docker execution |
| `alpha:smoke` | PASS — 6 real-PostgreSQL checks with two exact Alpha-container restarts |
| Repeated `alpha:setup` | PASS — resources reused, migrations reapplied idempotently and validated |
| `alpha:status` | PASS — PostgreSQL healthy, migrations valid, web ready, PostgreSQL-only persistence |
| Graph and Profile Anamnesis migration validators | PASS |
| Graph and Profile Anamnesis sensitive-log scans | PASS |
| Graph kernel, graph persistence, Profile Anamnesis, and Alpha lint scopes | PASS |
| `npx.cmd tsc --noEmit --pretty false` | PASS |
| `npm.cmd run build` | PASS — Next.js 16.2.11 Turbopack production build |
| `git diff --check` | PASS |

The live in-app browser check confirmed the settled Alpha label and PostgreSQL/deterministic indicator, an empty-state orientation, and no console warnings or errors. At an explicit 390×844 viewport, the 375px content width stayed within the viewport with no horizontal overflow, the Alpha indicator remained visible, and the smallest measured button height was 47.75px.

The unconfirmed reset command refused as required. The confirmed path was executed against a temporary fake-Docker harness rather than a real volume: the recorded removals were exactly `impulso-alpha-0-1-postgres` and `impulso-alpha-0-1-postgres-data`, followed by exact resource recreation. A real confirmed reset was intentionally not used as a release test because it is destructive; the application smoke used disposable `alpha_smoke_*` schemas instead.

The final commit, post-commit Git status, protected-untracked status, and final container running state are recorded in the completion handoff because they can only be authoritative after the intentional commit.

## Honest interpretation

A green readiness result proves only local workflow, usability affordances, PostgreSQL persistence, isolation, review, versioning, and operational repeatability. The deterministic interview and synthesis behavior is test scaffolding for the lifecycle; it is not evidence of real adaptive interview intelligence or identity-writing quality. Production authentication and public deployment remain out of scope.
