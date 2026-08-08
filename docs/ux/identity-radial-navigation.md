# Identity radial navigation

P3-UX-001 introduces the Alpha 0.2 Identity Radial Experience. It is an
experience-plane projection over Profile Anamnesis; it is not a workflow
engine and it is not the future editorial cycle.

## Product boundary

The sequence remains:

`User → Profile → Identity / Anamnesis → human approval → approved IdentityVersion → future editorial eligibility`

Profile selection is outside the ring. BYOK configuration is outside the ring.
The root contains Identity areas only:

1. Propósito
2. Audiencia
3. Posicionamiento
4. Voz y narrativa
5. Principios y límites
6. Identidad visual
7. Revisión

The typed configuration lives in
`src/lib/identity-radial/configuration.ts`. It groups only the 18 Phase 3
identity fields below the center. `profileName`, the nineteenth dimension, is
represented by the active Profile in the center. No display geometry contains
domain or workflow decisions.

## Information depth

| Level | Surface | Purpose |
| --- | --- | --- |
| 1 | Root ring | Global orientation, Profile, coverage, area status |
| 2 | Child ring | Meaningful domain grouping such as Voice or Visual Identity |
| 3 | Terminal context | One dimension, review draft, issues, or versions |
| 4 | Progressive detail | Evidence excerpts, interview turns, hypotheses, gaps, contradictions, provenance |

Selecting a group replaces the displayed ring. Selecting a terminal opens a
desktop side panel or mobile bottom sheet. Long text and forms never render
inside sectors.

## Navigation state

Radial location is presentation state encoded as `ring` and `inspect` query
parameters. Native `history.pushState` entries make browser Back close a detail
or return through radial depth. Invalid or stale identifiers fail closed to the
nearest valid ring.

The navigation reducer returns only `navigate` or `inspect` effects. It does
not import the Graph Kernel or application command service. Profile selection,
answer submission, draft submission, and ReviewTask decisions continue through
the existing allowlisted API commands.

## Geometry

`createRadialGeometry` produces deterministic annular SVG paths from ordered
node identifiers. The viewBox is stable at 600 × 600 and the rendered element
scales responsively. Geometry supports one semantic destination as well as
2–8 normal sectors; unit tests explicitly cover 2, 3, and 7.

Labels remain horizontal in native HTML buttons positioned from the same polar
geometry. Full labels remain in accessible names. Short visual labels are
configuration metadata, not geometry-specific hard-coding.

The current domain has at most five children in a ring, so semantic grouping
prevents unusably thin wedges. If the schema later exceeds eight meaningful
children, it must add semantic grouping or pagination before adding thinner
sectors.

## Responsive strategy

- Desktop: ring and sticky context panel share one workspace.
- Tablet: panel moves below the ring.
- Mobile: the ring remains a responsive square and detail becomes an 82dvh
  bottom sheet with a backdrop and internal scrolling.
- Sector controls remain at least 50px high in the narrow layout.
- The page clips horizontal overflow; no horizontal document scrolling is
  required.

Motion is limited to the mobile sheet entrance and small focus/hover changes.
`prefers-reduced-motion` reduces all animation and transition duration.

## Empty and failure behavior

A new Profile starts with only `profileName` supported; all other dimensions
remain pending. One hypothesis affects only its own dimension. Failure to load
PostgreSQL, stale review state, concurrency conflict, provider failure, or an
invalid URL never creates completion. The UI keeps a readable failure surface
and a retry action instead of displaying an empty ring.
