# P3-UX-001 closure report

## Identity

- Gate: P3-UX-001 — Identity Radial Ring Experience
- Product label: Alpha 0.2 — Identity Radial Experience
- Baseline commit: `54ae9160d22aa54337e627a460685faf43d8bdad`
- Implementation commit: `9f19b7b02115d52c6ce0173119ce4619347ab19f`
- Branch: `codex/identity-radial-ring-p3-ux-001`
- Closure commit: the immutable commit containing this report; its exact hash
  is reported by Git at handoff because a commit cannot contain its own hash.
- Phase 4: not begun and not authorized.

## Scope delivered

The implementation commit changes 45 authorized files: 21 existing files and
24 new files. The final semantic closure pass changes nine existing authorized
files and does not alter radial geometry or persisted domain data.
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
Progress counts the 19 real Phase 3 dimensions. The UI labels supported plus
inferred dimensions as developed, never as evidence or quality. Percentage is
secondary to the authoritative `developed / total` count.

Terminal detail separates epistemic nature from governance state. For example,
an approved field may remain labelled `Inferencia del sistema · 58% confianza`
while its independent governance state says `Aprobado por revisión humana`.
Reviewer, timestamp, and ReviewTask provenance remain visible and authoritative.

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
| Identity radial focused suite | `npm run test:identity-radial` | 61 passed, 0 failed |
| Alpha readiness | `npm run test:alpha-readiness` | 12 passed, 0 failed |
| Real PostgreSQL integration | `scripts/alpha/validate-postgres-regression.ps1` | 33 passed, 0 failed |
| Real PostgreSQL restart smoke | `npm run alpha:smoke` | 6 passed, 0 failed |
| Production build | `npm run build` | passed |
| TypeScript | `npx tsc --noEmit` | passed |
| Focused lint | six `lint:*` scripts for graph, persistence, Profile, gateway, Alpha, and radial UI | passed |
| Migration validators | `validate:graph-persistence-migrations`; `validate:profile-anamnesis-migrations` | passed |
| Sensitive-log scans | graph persistence, Profile Anamnesis, and Model Gateway `scan:*` scripts | passed |
| Worktree whitespace | `git diff --check` | passed |

Automated test total: 422 passed, 0 failed, plus 6/6 live source feeds
with 256 parsed items.

## PostgreSQL and Alpha

Alpha 0.2 starts at `http://127.0.0.1:3101` with PostgreSQL 17.10, the four
existing migrations, and no memory fallback. Real PostgreSQL integration passed
33/33. The restart smoke passed 6/6 and restored session state, the immutable
approved identity, and version history across two stop/start cycles. Alpha was
started again after the final production build.

## Visual verification

The user completed real manual browser verification against the preserved Alpha
PostgreSQL data on desktop and mobile.

Desktop verification covered the root Identity ring, radial drill-down from
Identity to Propósito, terminal selection through `Identidad → Propósito →
Misión`, the contextual side panel, inference provenance, traceable evidence,
the durable approved IdentityVersion, and the first-class Review radial area.

Mobile verification covered the root Identity ring, readable seven-sector
navigation, status legend, durable approved identity state, terminal detail as
a bottom sheet, and background de-emphasis while the sheet is active.

The manual evidence confirms that radial navigation functions as the primary
Identity navigation metaphor rather than as decoration. Evidence/inference
provenance and the durable approved identity were both inspected.

## Known limitations

- Visual Profile switching remains unobserved because the preserved database
  has only one Profile. Isolation and projection differences are covered by
  automated tests, so this is not a closure blocker.
- Active contradiction visualization remains unobserved because “Dato contra
  relato” has zero active contradictions. Projection, geometry, symbols, text,
  precedence, and detail are covered by automated tests; no persisted
  contradiction was manufactured. This is not a closure blocker.
- Child pagination/concentric rings are not implemented because the real schema
  has at most five children per group.
- Real provider visualization depends on a user credential and successful
  exact-model probe; no credential was added.

## Explicitly deferred

Phase 4, the editorial radial cycle, discovery, editorial candidates, scripts,
video, publishing, analytics, learning, voice, production authentication,
public deployment, native mobile, generated branding, billing, and model
recommendation remain deferred.
