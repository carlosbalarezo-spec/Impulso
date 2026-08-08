# Alpha 0.2 user test protocol

## Scope

This protocol evaluates orientation, discoverability, readability, confidence,
evidence/inference distinction, unresolved work, contradictions, and review.
It does not test Phase 4 or a future editorial ring.

## Preparation

1. Run `npm run alpha:start`.
2. Run `npm run alpha:status` and confirm PostgreSQL, migrations, and web are
   ready at `http://127.0.0.1:3101`.
3. Do not run `alpha:reset`.
4. Use the persisted “Dato contra relato” Profile if present.

## Desktop path

1. Open Alpha and identify the active Profile without scrolling.
2. State the developed Identity count and explain why it is neither an evidence
   count nor a quality score. Treat the percentage as secondary information.
3. Confirm provider/model status is compact and settings remain outside the
   Identity ring.
4. Enter **Propósito** and inspect **Propósito**.
5. Identify the conclusion's epistemic nature and confidence separately from
   its governance state. An inference may also be approved by human review.
6. Expand one evidence item and its original interview turn when available.
7. Return with breadcrumb, then browser Back, and confirm both are predictable.
8. Enter **Audiencia** and inspect a terminal dimension.
9. Enter **Voz y narrativa** and locate one unresolved dimension.
10. Enter **Identidad visual** and confirm it has exactly Brief, Color, and
    Tipografía.
11. Locate a contradiction if one exists. If the real Profile has none, record
    “none present” and do not manufacture one.
12. Enter **Revisión**, inspect the current draft/source package, pending
    issues, and immutable version history.
13. Confirm ReviewTask controls appear only if a real task is pending.
14. Open the Profile selector and confirm it is separate from radial depth.
15. If another Profile safely exists, switch and confirm the center and ring
    projection change; otherwise record the unavailable multi-Profile visual
    case and rely on the isolation regression lane.

## Narrow/mobile path

1. Repeat at approximately 390 × 844.
2. Confirm no horizontal page scrolling.
3. Confirm all seven root labels remain readable and controls are comfortable
   touch targets.
4. Drill into three areas.
5. Open a terminal and confirm it appears as a bottom sheet.
6. Close with the visible control and Escape; confirm focus returns.
7. Enable reduced motion and confirm navigation remains understandable.

## Restart persistence

1. Note the active Profile, approved version, coverage, and one terminal value.
2. Run `npm run alpha:stop`; do not reset.
3. Run `npm run alpha:start`.
4. Confirm the same Profile, version, coverage, evidence, and history return.
5. Confirm radial URL state is presentation-only and did not alter Graph Kernel
   state.

## Pass signal

The pilot passes when the user can explain where they are, distinguish evidence
from inference, find unresolved work and review history, and predict the next
navigation action without learning the underlying database model.

## Closure visual evidence · 2026-08-08

The user completed the protocol manually in a real browser against the
preserved Alpha PostgreSQL Profile.

- Desktop: root ring, `Identidad → Propósito → Misión` drill-down, terminal
  contextual side panel, inference provenance, traceable evidence, durable
  approved IdentityVersion, and Review radial area verified.
- Mobile: root ring, readable seven-sector navigation, status legend, durable
  approved state, terminal bottom sheet, and background de-emphasis verified.

Two scenarios were not observed against persisted user data: Profile switching,
because only one Profile exists, and active contradiction visualization, because
the preserved Profile has zero active contradictions. No data was manufactured
or mutated; automated projection, behavior, and isolation tests cover both.
