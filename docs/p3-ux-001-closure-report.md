# P3-UX-001 closure report

## Identity

- Gate: P3-UX-001 — Identity Radial Ring Experience
- Product label: Alpha 0.2 — Identity Radial Experience
- Baseline commit: `54ae9160d22aa54337e627a460685faf43d8bdad`
- Branch: `codex/identity-radial-ring-p3-ux-001`
- Closure commit: the immutable commit containing this report; its exact hash
  is reported by Git at handoff because a commit cannot contain its own hash.
- Phase 4: not begun and not authorized.

## Scope delivered

The closure changes 45 authorized files: 21 existing files and 24 new files.
They are grouped under radial domain/navigation code, radial React/CSS UI,
Profile projection and Alpha labels, focused tests, architecture/ADR material,
Alpha 0.2 user-test documents, and closure evidence. Protected pre-existing
`data/media/`, `lanzar_impulso.bat`, and `public/` artifacts are excluded.

Components introduced include the typed radial configuration and projection,
deterministic annular geometry, URL navigation/breadcrumb, radial navigator,
center node, sector controls, status language/legend, contextual side panel,
mobile bottom sheet, progress summary, ReviewTask surface, compact model status,
and progressive evidence/history detail.

The previous administrative column layout was recomposed rather than stripped.
Interview answers, hypotheses, gaps, contradictions, identity fields, draft,
version history, approval provenance, and diagnostics remain inspectable through
progressive disclosure.

## Architecture

Radial projection consumes `CurrentInterviewProjection` and immutable versions.
Contradictions and review are attention states; supported/inference/unresolved
remain the evidence basis. Approved fields retain that original basis.
Progress counts the 19 real Phase 3 dimensions and is labelled coverage, not
quality.

Geometry consumes ordered identifiers only and returns stable annular SVG
paths. Native HTML buttons positioned from the same geometry provide
interaction. Navigation is presentation state in URL history and produces no
domain command.

The context surface is sticky on desktop, flows below the ring on tablet, and
becomes a bottom sheet on narrow screens. Long content never enters a sector.
Review actions are rendered only from a real pending ReviewTask and call the
existing `resolve_identity_review` boundary.

BYOK key management remains a separate settings surface. The ring receives only
a compact safe provider/model/readiness summary.

## Data and migrations

The existing PostgreSQL volume was stopped and restarted without reset. No
migration was added. The preserved “Dato contra relato” Profile remains
eligible with approved IdentityVersion 1. Its approved source session restores
3 turns, 8 evidence records, 8 hypotheses, 11 gaps, and no active
contradictions. The projection query was extended read-only so supporting
evidence and original turns remain inspectable after approval.

## Accessibility and mobile

The SVG is visual only. Native buttons, full accessible names, semantic
breadcrumb, visible focus, arrow/Tab/Enter/Space behavior, heading focus,
focus restoration, Escape, text/symbol/pattern status redundancy, a linear
screen-reader equivalent, minimum mobile targets, and reduced-motion behavior
are implemented and tested.

## Validation evidence

| Lane | Command | Result |
| --- | --- | --- |
| Core repository suite | `npm run test` | 31 passed, 0 failed |
| Source audit | `npm run test:sources` | 6 sources passed, 0 failed; 256 items parsed |
| Graph Kernel | `npm run test:graph-kernel` | 97 passed, 0 failed |
| Graph persistence | `npm run test:graph-persistence` | 73 passed, 0 failed |
| Profile Anamnesis domain | `npm run test:profile-anamnesis` | 55 passed, 0 failed |
| Profile app/UI boundary | `npm run test:profile-anamnesis-app` | 6 passed, 0 failed |
| Model Gateway | `npm run test:model-gateway` | 48 passed, 0 failed |
| Identity radial focused suite | `npm run test:identity-radial` | 59 passed, 0 failed |
| Alpha readiness | `npm run test:alpha-readiness` | 12 passed, 0 failed |
| Real PostgreSQL integration | `scripts/alpha/validate-postgres-regression.ps1` | 33 passed, 0 failed |
| Real PostgreSQL restart smoke | `npm run alpha:smoke` | 6 passed, 0 failed |
| Production build | `npm run build` | passed |
| TypeScript | `npx tsc --noEmit` | passed |
| Focused lint | six `lint:*` scripts for graph, persistence, Profile, gateway, Alpha, and radial UI | passed |
| Migration validators | `validate:graph-persistence-migrations`; `validate:profile-anamnesis-migrations` | passed |
| Sensitive-log scans | graph persistence, Profile Anamnesis, and Model Gateway `scan:*` scripts | passed |
| Worktree whitespace | `git diff --check` | passed |

## PostgreSQL and Alpha

Alpha 0.2 starts at `http://127.0.0.1:3101` with PostgreSQL 17.10, the four
existing migrations, and no memory fallback. Real PostgreSQL integration passed
33/33. The restart smoke passed 6/6 and restored session state, the immutable
approved identity, and version history across two stop/start cycles. Alpha was
started again after the final production build.

## Visual verification

The implementation was not marked visually verified in the Codex in-app
browser. Three initialization attempts failed before any browser instruction ran:
the controller reported `failed to write kernel assets` with Windows error 3.
The plugin client and Alpha URL exist, so this is an environment controller
failure rather than an application refusal. Per the Browser skill, standalone
Playwright or another browser-control surface was not substituted.

The healthy local URL was queued in the Codex browser panel for user inspection,
but merely opening a tab without controller access is not counted as visual
verification and no screenshots are claimed.

HTTP/API readiness, production rendering compilation, deterministic geometry,
responsive CSS, accessibility source assertions, and application/UI boundary
tests are evidence, but they are not represented as interactive visual proof.

## Known limitations

- Interactive desktop/mobile screenshots remain pending on a functioning
  in-app controller or explicit user-provided visual evidence.
- The preserved database has one Profile, so real visual Profile switching is
  unavailable without adding test data. Isolation and projection differences
  are covered by automated tests.
- “Dato contra relato” currently has no active contradiction. Contradiction
  projection, geometry, symbols, text, precedence, and detail are automated;
  no persisted contradiction was manufactured.
- Child pagination/concentric rings are not implemented because the real schema
  has at most five children per group.
- Real provider visualization depends on a user credential and successful
  exact-model probe; no credential was added.

## Explicitly deferred

Phase 4, the editorial radial cycle, discovery, editorial candidates, scripts,
video, publishing, analytics, learning, voice, production authentication,
public deployment, native mobile, generated branding, billing, and model
recommendation remain deferred.
