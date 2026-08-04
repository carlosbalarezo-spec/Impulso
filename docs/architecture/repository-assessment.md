# Repository Assessment

## Snapshot

Repository path: `D:\Impulso`

Date: 2026-08-04

Branch: `feat/imp-ag-0003-video-orchestration`

Baseline commit before Phase 0 edits:
`bb850e9f17b61956e47ef5c1a9e4ea8f40b2b819`

Recent commits:

- `bb850e9` fix(ui): add defensive handling for c.tags and c.scoreResult and expand db migration
- `7e2aa03` fix(ui): handle undefined candidate tags defensively and normalize in db migration
- `f460142` fix(db): add defensive dataType checks, non-destructive legacy migration, and regression test
- `15d271b` docs(video): close IMP-AG-0003
- `909a16f` docs(video): add reproducible operations evidence

Tracked files: 119

Workspace files excluding `node_modules`, `.next`, and `.git`: 200

## Git Status Before Phase 0 Edits

Pre-existing untracked material:

- `data/media/` local generated media, logs, renders, originals, and temporary pilot files;
- `public/` containing `impulso_icon.ico` and `impulso_icon.png`;
- `lanzar_impulso.bat` local launcher for port 4000.

These files were not created by Phase 0 and are deliberately left unstaged.

## Applications And Entry Points

Application:

- Next.js 16.2.11 App Router application under `src/app`.
- React 19.2.4 and TypeScript strict mode.
- Main dashboard: `src/app/page.tsx`.
- Root layout and metadata: `src/app/layout.tsx`.
- Global CSS: `src/app/globals.css`.
- API Route Handlers under `src/app/api`.
- Remotion entry points under `remotion`.

Route Handler groups:

- analytics;
- candidates;
- manual candidate import;
- editorial packages;
- RSS ingest and ingest status;
- source registry read;
- video configuration;
- video projects, assets, rendering, QA, approval, export, and artifact download.

## Package Manifests And Lockfiles

Package manager: npm with `package-lock.json`.

Important dependencies:

- `next` 16.2.11;
- `react` and `react-dom` 19.2.4;
- `remotion` and `@remotion/*` 4.0.496;
- `zod` 4.3.6.

Important dev dependencies:

- TypeScript 5;
- ESLint 9;
- `eslint-config-next` 16.2.11;
- `tsx` 4.22.4.

Scripts:

- `dev`;
- `remotion:studio`;
- `build`;
- `start`;
- `lint`;
- `test`;
- `test:sources`;
- focused video tests;
- `test:video`;
- `test:all`.

## Configuration

Tracked config:

- `.env.example`;
- `.gitignore`;
- `AGENTS.md`;
- `CLAUDE.md`;
- `eslint.config.mjs`;
- `next.config.ts`;
- `tsconfig.json`;
- `package.json`;
- `package-lock.json`.

Environment variable names observed from `.env.example` and redacted
`.env.local`:

- `FFMPEG_PATH`;
- `FFPROBE_PATH`;
- `VIDEO_PROJECT_DB_PATH`;
- `VIDEO_STORAGE_PATH`;
- `VIDEO_RENDER_TEMP_PATH`;
- `VIDEO_MAX_UPLOAD_BYTES`;
- `AI_VIDEO_PROVIDER`;
- `AI_VIDEO_API_BASE_URL`;
- `AI_VIDEO_API_KEY`;
- `TTS_PROVIDER`;
- `TTS_API_KEY`;
- `MAX_CONCURRENT_RENDER_JOBS`;
- `MAX_CONCURRENT_GENERATION_JOBS`;
- `ENABLE_REMOTION`;
- `ENABLE_HYPERFRAMES`;
- `ENABLE_VIDEO_USE`;
- `ENABLE_EXTERNAL_VIDEO_GENERATION`;
- `IMPULSO_REMOTION_LICENSE_ACK`;
- `IMPULSO_VIDEO_API_TOKEN`;
- `IMPULSO_VIDEO_API_CREDENTIALS`.

No secret values are recorded in Phase 0 artifacts.

## Data And Persistence

Current persistence:

- `src/lib/db.ts`: local filesystem JSON persistence for candidates, analytics,
  ingest history, and editorial packages.
- `data/db.example.json`: empty example structure.
- `src/lib/video/repository.ts`: JSON video project store with migration,
  revision checks, defensive copies, and atomic temp-file writes.
- `src/lib/video/storage.ts`: private project-scoped artifact storage with
  path containment and checksums.

Assessment:

- Useful for local development and migration reference.
- Insufficient for production graph execution, concurrent writes, tenant
  isolation, and relational provenance.
- Future target should be PostgreSQL behind interfaces such as EventStore,
  StateStore, CheckpointStore, and KnowledgeRepository.

## Existing Tests

Current test files include:

- core ranking, compliance, editorial package, and DB migration tests in
  `src/tests/run_tests.ts`;
- source audit in `src/tests/audit_sources.ts`;
- video domain, media, provider, composition, footage, orchestration, API, QA,
  and E2E tests under `src/tests`.

## Baseline Validation

| Command | Result | Notes |
| --- | --- | --- |
| `npm.cmd run test` | Passed | 31/31 core tests passed outside the sandbox after sandboxed `tsx` hit `spawn EPERM`. |
| `npm.cmd run test:video` | Failed | `video-domain` passed 9/9, then `video-media` stopped because `ffmpeg` was not found on Windows PATH. |
| `where.exe ffmpeg` | Failed | No executable found. |
| `where.exe ffprobe` | Failed | No executable found. |
| `npx.cmd tsc --noEmit` | Passed | No TypeScript errors. |
| `npm.cmd run lint` | Failed | 38 errors and 16 warnings, all pre-existing in legacy app/test files. |
| `npm.cmd run test:sources` | Passed | 6/6 RSS sources reachable; 258 items parsed; ES/EN/DE coverage. |
| `npm.cmd run build` | Passed | Next production build passed and generated 12 static/dynamic route entries. |

Runtime server was not started because this Phase 0 change is documentation and
schema-only, while `npm.cmd run build` already proved the app compiles in
production mode. Starting a persistent dev server was not required for Phase 0.

## Material Classification

Reusable:

- TypeScript strict configuration.
- Existing deterministic test style.
- Compliance policy and prohibited-language checks.
- Ranking criteria and source health concepts.
- Source ingestion policy documents.
- Video evidence and operations documentation.

Adaptable:

- Video state machine and transition audit pattern.
- Revision-protected JSON repository writes.
- Provider-neutral video adapter boundaries.
- Private artifact storage with path containment and checksums.
- QA report structure.
- Human review and export records.
- Safe provider-unavailable/configuration-required states.

Deprecated:

- README framing IMPULSO only as a single sports video desk.
- Filesystem JSON as production system of record.
- Seeded mock data as default operational knowledge.
- Large all-in-one dashboard component as long-term experience structure.

Conflicting:

- Workflow-specific video orchestration is not the general graph kernel.
- Legacy editorial routes mutate product state without graph event provenance.
- Existing app has no full tenant/profile isolation model.
- Existing global lint gate is red.

Unknown:

- Production deployment provider.
- Production database provider.
- Auth provider and tenant model.
- Durable worker/queue technology.
- Object storage provider.
- Model provider policy.
- External publication integrations.

## AGENTS.md Constraint

`AGENTS.md` warns that this Next.js version has breaking changes and requires
reading relevant guides under `node_modules/next/dist/docs/` before writing app
code. Phase 0 changed documentation and JSON proposal artifacts only. Future
phases that edit Next.js app code must first read the relevant Next docs for the
affected area.

## Phase 0 Decision

Do not delete or refactor legacy implementation during Phase 0. Preserve it,
document migration strategy, and create graph-first architecture artifacts that
can govern future phases.
