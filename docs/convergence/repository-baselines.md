# Repository Baselines

## Canonical Repository

- Path: `D:\Impulso`
- Role: canonical repository and future source of truth.
- Verified baseline commit: `36621bf3ff566650c03407697c0f66cb27ade9d7`.
- Baseline branch before the gate: `codex/persistence-observability-phase-2`.
- Gate branch: `codex/repository-convergence-gate`, created directly from the verified commit.
- Remote: `origin` is configured for the canonical GitHub repository.
- Baseline tracked changes: none.
- Protected pre-existing untracked artifacts: `data/media/`, `lanzar_impulso.bat`, and `public/`. They were recorded and left untouched.

The canonical baseline contains accepted graph-first architecture, a 97-test
Phase 1 kernel, a 73-test Phase 2 persistence/visibility foundation, and legacy
editorial/video implementation retained as migration evidence. The Graph Kernel
is domain-neutral. Phase 2 supplies graph definitions, runs, node runs, events,
checkpoints, reviews, idempotency records, calls, usage, operational queries,
structured logging, tracing, health checks, and a PostgreSQL DDL contract.

## Donor Repository

- Path: `D:\Impulso II`
- Role: donor/prototype only.
- Branch: `codex/initial-impulso-mvp`.
- Commit history: empty; `HEAD` does not exist.
- Remotes: none.
- Repository-local configuration: standard non-bare Windows worktree settings;
  no custom hooks, remotes, or product-specific Git configuration were found.
- Index: 34 prototype files staged as additions.
- Working tree: ten of those files also have unstaged modifications.
- Untracked, non-ignored files: none.
- Relevant ignored files: `.env`, `data/impulso-db.json`,
  `lanzar_impulso.bat`, `public/impulso_icon.png`, and
  `public/impulso_icon.ico`.
- Other ignored material: `.next/` and `node_modules/`.

The ten `AM` paths are `.gitignore`, `next-env.d.ts`,
`src/app/api/analytics/route.ts`, `src/app/api/ingest/route.ts`,
`src/app/api/publishing/route.ts`, `src/app/dashboard-client.tsx`,
`src/app/globals.css`, `src/app/layout.tsx`, `src/lib/news/ingest.ts`, and
`src/tests/impulso.test.ts`.

The working tree, not the index alone, is the current prototype snapshot.
`architecture/convergence/impulso-ii-snapshot-manifest.json` records a SHA-256
for each current product file and the staged Git blob ID where one exists.

## Verified Donor Stack

| Item | Repository evidence |
| --- | --- |
| Framework | Next.js App Router; `src/app` and Route Handlers |
| Versions | Next.js 16.2.10, React/React DOM 19.2.7, TypeScript compatible with 5.9.3 |
| Styling | Vanilla CSS in `src/app/globals.css` |
| Persistence | Local JSON at `IMPULSO_DATA_DIR/impulso-db.json` |
| Local port | 4000 in `dev` and `start` scripts |
| Commands | `dev`, `build`, `test`, `typecheck` exactly as reported |

The reported principal modules and eight API routes all exist. The working-tree
flow supports mock ingestion, raw-text ingestion, ranking, package/script/video
pack construction, boolean-backed approvals, QA status, manual publishing
preparation, simulated metrics, and a claimed learning/reset loop. It does not
perform an external publication. However, the current publishing route writes
`published` across local records while returning text that says no publication
occurred. That status is not trustworthy publication evidence.

## Safe Validation

- `npm.cmd run typecheck`: passed.
- `npm.cmd run test`: first sandboxed attempt stopped before tests because
  `esbuild` could not spawn (`EPERM`); the same inspected pure-unit script was
  rerun with execution permission and passed 16/16.
- Neither command imports `jsonStore` or writes the local database.
- `npm.cmd run build` was deliberately not run because Next.js may rewrite the
  tracked `next-env.d.ts`, and build output was not needed for this architecture
  gate.
- `npm.cmd run dev` and the launcher were deliberately not run because they
  start a mutable product server that writes the local JSON database.

No donor product file, index entry, local data file, or Git configuration was
changed by RCG-001.
