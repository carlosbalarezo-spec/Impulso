# Component Disposition Matrix

The machine-readable source of truth is
`architecture/convergence/impulso-ii-component-disposition.json`.

## Totals

| Disposition | Count |
| --- | ---: |
| REUSE | 1 |
| ADAPT | 10 |
| REIMPLEMENT | 3 |
| RETIRE | 16 |
| PRESERVE_AS_REFERENCE | 9 |
| Total | 39 |

## File Decisions

| Source | Decision | Earliest phase | Target |
| --- | --- | --- | --- |
| `.env.example` | ADAPT | Phase 3 if needed | platform configuration |
| `.gitignore` | PRESERVE_AS_REFERENCE | gate only | repository evidence |
| `README.md` | PRESERVE_AS_REFERENCE | gate only | terminology |
| `next.config.mjs` | RETIRE | none | canonical config already exists |
| `next-env.d.ts` | RETIRE | none | regenerate, never copy |
| `package.json` | RETIRE | none | canonical manifest owns dependencies |
| `package-lock.json` | RETIRE | none | canonical lockfile owns resolution |
| `tsconfig.json` | PRESERVE_AS_REFERENCE | gate only | strict-mode evidence |
| `src/app/layout.tsx` | ADAPT | Phase 3 | limited App Shell |
| `src/app/page.tsx` | REIMPLEMENT | Phase 3 | profile entry/projection page |
| `src/app/dashboard-client.tsx` | REIMPLEMENT | Phase 4+ | split editorial surfaces |
| `src/app/globals.css` | ADAPT | Phase 3 limited | design tokens and responsive primitives |
| all eight `src/app/api/*/route.ts` files | RETIRE | Phase 3-6 replacements | scoped query, graph, review, or service contracts |
| `src/lib/analytics/placeholder.ts` | PRESERVE_AS_REFERENCE | Phase 6 | metric vocabulary |
| `src/lib/candidates/scoring.ts` | ADAPT | Phase 4 | evaluation policy capability |
| `src/lib/compliance/rules.ts` | ADAPT | Phase 3 subset | versioned policy decisions |
| `src/lib/db/jsonStore.ts` | RETIRE | incremental | Phase 2/domain repositories |
| `src/lib/editorial/packages.ts` | ADAPT | Phase 4 | editorial artifact service |
| `src/lib/learning/learning.ts` | PRESERVE_AS_REFERENCE | Phase 6 | evidence-backed insights |
| `src/lib/news/ingest.ts` | REIMPLEMENT | Phase 4/7 | provenance-safe ingestion |
| `src/lib/news/mockBadge.ts` | REUSE | Phase 4 | projection-backed mock labeling |
| `src/lib/publishing/guards.ts` | ADAPT | Phase 6 | publication policy |
| `src/lib/scripts/scriptPackage.ts` | ADAPT | Phase 4 | script artifact service |
| `src/lib/seed.ts` | PRESERVE_AS_REFERENCE | Phase 4 tests | explicit fixture only |
| `src/lib/status.ts` | RETIRE | incremental | graph/domain lifecycle authority |
| `src/lib/types.ts` | ADAPT | Phase 4-6 | bounded-context contracts |
| `src/lib/videoCreation/videoCreationPack.ts` | ADAPT | Phase 5 | production package concepts |
| `src/tests/impulso.test.ts` | PRESERVE_AS_REFERENCE | Phase 3-6 | split acceptance expectations |
| `data/impulso-db.json` | PRESERVE_AS_REFERENCE | future authorization | migration evidence only |
| `lanzar_impulso.bat` | RETIRE | none | competing hard-coded launcher |
| `public/impulso_icon.png` | PRESERVE_AS_REFERENCE | future design approval | brand reference |
| `public/impulso_icon.ico` | RETIRE | none | regenerate from approved brand source |

No directory received a blanket disposition without file-level records. The
eight API files share RETIRE because each route shell bypasses graph/review
authority; their operation-level target decisions still differ and are recorded
in `api-convergence.md`.
