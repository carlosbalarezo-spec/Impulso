# P3-UX-001 requirement and test matrix

| Requirement | Implementation evidence | Verification |
| --- | --- | --- |
| Exact baseline and dedicated branch | Baseline `54ae9160…`; branch `codex/identity-radial-ring-p3-ux-001` | Git ancestry/status checks |
| Preserve protected untracked artifacts | No code or script references `data/media/`, `lanzar_impulso.bat`, or `public/` | Alpha readiness + post-commit status |
| Identity before editorial cycle | Header, docs, approved dock, configuration contain no editorial root cycle | `identity_radial_tests.ts`, scope audit |
| Reusable radial primitives | Projection, configuration, geometry, navigator, status, context panel, breadcrumb/history | TypeScript, lint, radial suite |
| Seven-sector root | Typed Spanish configuration | radial root and 7-sector geometry tests |
| Child rings | Purpose, Audience, Voice, Principles, Visual, Review groups | navigation replacement/breadcrumb tests |
| Terminal context | Desktop region and mobile bottom sheet | terminal inspection + responsive tests |
| Real state language | supported, inference, unresolved, contradiction, review, approved | state projection tests |
| Honest progress | 19 domain dimensions; developed = supported + inferred; percentage secondary; no evidence-implying global wording | progress, semantic UX, and early-state tests |
| Browser Back and breadcrumb | native History API query state with `popstate` | URL round-trip/back tests; manual protocol |
| Human Review first class | root Review sector, draft/issues/versions children, legal actions only | ReviewTask projection and boundary tests |
| Progressive disclosure | dimension detail, evidence, turn history, issues, draft, provenance | component source tests; manual protocol |
| Profile context separate | external Profile selector and Profile-scoped API command | multiple-profile tests |
| BYOK separate | compact status in workspace; existing settings outside ring | provider-boundary test; gateway regression |
| Preserve persisted Alpha data | no migration/reset; historical session queried read-only | Alpha status/smoke and data snapshot |
| Responsive/mobile-first | scalable viewBox; tablet stack; mobile bottom sheet; 50px targets | responsive CSS/source tests; manual protocol |
| Deterministic geometry | polar annular paths from ordered IDs | 2, 3, 7, single, stability, sizing tests |
| Label readability | horizontal labels, short visual label + complete accessible name | geometry and accessibility tests |
| Accessibility | native buttons, arrow keys, focus restore, linear list, reduced motion | 8 focused accessibility tests |
| Restrained motion | sheet entrance only; reduced-motion override | CSS source test |
| Domain-driven editing | interview and ReviewTask actions use existing commands | application/UI boundary and radial boundary tests |
| Immutable history | Revisión → Versiones with provenance | history non-mutation + Phase 3 versioning tests |
| Contradictions salient | precedence, thick path, symbol/text, evidence count | contradiction projection tests |
| Evidence/inference distinction | epistemic nature and confidence are independent from human governance; original turn disclosure remains | projection, semantic UX, accessibility, and manual visual verification |
| Early states | new Profile, one hypothesis, partial, approved-unresolved | early-state tests |
| Failure states | PostgreSQL, concurrency, stale review, provider messages; invalid URL fail closed | failure/source tests |
| No duplicate state machine | navigation effects are local; no graph imports or derived transitions | six domain-boundary tests |
| Multiple Profiles | name/state projection differs; selection scoped; UI separation | three focused tests + Phase 3 isolation |
| Persistence/restart | radial URL independent; versions untouched; PostgreSQL smoke | three radial persistence tests + real DB smoke |
| Real browser verification | user manually inspected real preserved Alpha data on desktop and mobile | root/drill-down/terminal side panel, provenance, Review, approved version, mobile bottom sheet, and de-emphasis verified |
| Alpha 0.2 protocol and feedback | `docs/ux/alpha-0.2-test-protocol.md`, feedback template | document review |
| No Phase 4 | no editorial cycle implementation or authorized exclusions | diff/scope audit |
| Intentional commit | closure commit on dedicated branch | final Git report |

## Focused suite inventory

`npm run test:identity-radial` contains 61 cases covering radial tree,
geometry, projection, navigation, accessibility, domain boundaries,
multi-Profile behavior, persistence, early/failure states, responsive strategy,
provider separation, and epistemic/governance semantics.

Two persisted-data visual scenarios remain unobserved without blocking closure:
Profile switching (only one preserved Profile exists) and active contradiction
rendering (the preserved Profile has zero active contradictions). Both are
covered by focused automated projection, behavior, and isolation tests.

Existing Graph Kernel, persistence, Profile Anamnesis, application/UI,
PostgreSQL, Model Gateway, Alpha, migration, sensitive-log, TypeScript, lint,
and build lanes remain mandatory at closure.
