# UI And UX Convergence

## Evidence Decision

The donor supplies a dark editorial dashboard, responsive grid collapse, native
buttons, visible mock labeling, candidate selection, warnings, human-gate labels,
artifact detail panels, and clear action copy. It does not implement radial ring
navigation, breadcrumbs, profile context, a review inbox, keyboard-specific ring
behavior, `aria-current`, reduced-motion handling, or 320-390px radial layout.

Reusable/adaptable visual values are the neutral dark background, distinct cyan,
green, amber, and red semantic roles, restrained 8px panels, readable warning
contrast, native button baseline, and one-column mobile collapse. The current
giant dashboard component, pill timeline, inline styles, oversized dashboard H1,
and workflow-coupled controls are prototype-only.

## Future UI Architecture

| Surface | Responsibility | Authoritative input |
| --- | --- | --- |
| App Shell | authentication state, profile switcher, global navigation | authorized user/profile projection |
| Profile context | create/select profile and show active IdentityVersion | profile/identity projection |
| Profile Anamnesis | interview, hypotheses, gaps, draft, revision | Phase 3 graph projections and commands |
| Profile approval | identity evidence and decision controls | pending ReviewTask and review command |
| Radial Editorial Navigator | show recurring Detectar-Evaluar-Narrar-Visualizar-Verificar-Preparar-Medir-Aprender routes | route model plus authorized projections |
| Ring route context panel | show selected ray context, available views, and safe commands | query projections; no implicit execution |
| Review Inbox | list and resolve assigned decisions | tenant/profile/role-scoped ReviewTask projection |
| Graph-run details | timeline, nodes, retries, failures, budgets | Phase 2 operational queries |
| Evidence/provenance | inspect claims, citations, contradictions, origins | knowledge projections |
| Production workspace | packages, assets, QA, final review | Phase 5 projections and explicit commands |
| Operations/admin | health, traces, policy decisions, usage | authorized Phase 2 operational projections |

## Interaction Boundary

- Navigation changes location and selected context only.
- A ray is a native button or link with text and directional state. Selecting it
  never starts, advances, retries, approves, publishes, or cancels a graph run.
- Graph commands are separate, labeled commands with confirmation where a side
  effect or cost is material and an idempotency key where required.
- Review actions operate only on a visible pending ReviewTask and require an
  authorized role; approve/reject/revise/cancel are not generic status writes.
- Query projections are read-only and show freshness, run/version, and terminal
  status where relevant.
- Local presentation state may own the ring path, expanded panels, selected IDs,
  filters, form drafts, and animation preference.

## Radial Requirements

The root ring has eight rays. Child-ring entry preserves the parent path and
available next rays. Back and breadcrumb navigation must be reversible. On
desktop the same mobile radial surface remains visible beside an unframed route
context panel; it is not replaced by a different workflow model.

| Root ray | Representative child routes |
| --- | --- |
| Detectar | Monitoreo, Fuentes, Tendencias, Cola, Descartar, Reintentar; Monitoreo expands to Noticias, Social, Calendario, Alertas |
| Evaluar | Relevancia, Riesgo, Fuente, Prioridad |
| Narrar | Angulo, Hook, Voz, Citas |
| Visualizar | Clips, Overlays, Prompt, Disclosure |
| Verificar | Fuentes, Riesgos, Bloqueos, Aprobacion humana |
| Preparar | Checklist, Copy, Exportar, Retener |
| Medir | Vistas, Retencion, Comentarios, Sentimiento |
| Aprender | Patrones, Ajustes, Memoria, Detectar mejor |

Acceptance must cover 320px, 390px, and desktop widths; keyboard traversal;
focus visibility; navigation landmarks; breadcrumbs; `aria-current`; text and
directional state independent of color; no required animation; and
`prefers-reduced-motion`. If geometry cannot expose all text accessibly, an
equivalent ordered navigation list must remain available without changing the
workflow authority.

Phase 3 may adapt only shell-level tokens and presentation primitives necessary
for profile creation/selection/Anamnesis. It may not implement the radial
editorial navigator.
