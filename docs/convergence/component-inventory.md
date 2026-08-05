# Component Inventory

## Canonical Capabilities

Canonical-only capabilities include the schema-validated Graph Kernel,
deterministic event replay, retries/timeouts/cancellation, logical fan-out and
joins, checkpoints, idempotency, budgets, durable review contracts, PostgreSQL
DDL, file-backed Phase 2 integration persistence, operational queries,
accounting, sensitive-log redaction, tracing, health/readiness, RSS source
registry, and a substantially richer video production/QA/export subsystem.

The canonical repository also contains legacy direct-write editorial routes and
a large client dashboard. Those are migration liabilities, not exceptions to
the graph-first rules.

## Donor Capabilities

Donor-only product evidence includes a compact supervised flow spanning source
item to manual publishing preparation, a dark control-room layout, explicit
mock-data labeling, simple source/citation/disclosure policies, one-file test
coverage of key behavioral gates, and placeholder Measure/Learn interactions.

No implementation of `RadialRingNavigator`, rings, rays, breadcrumbs, profile
creation, profile selection, Profile Anamnesis, tenant isolation, authentication,
or multi-profile switching exists in the donor source. The radial direction in
RCG-001 is therefore a target design requirement, not reusable donor code.

## Material Groups

| Group | Donor files | Material finding |
| --- | --- | --- |
| App shell/UI | `layout.tsx`, `page.tsx`, `dashboard-client.tsx`, `globals.css` | Useful visual language; workflow and query concerns are tightly coupled. |
| APIs | eight Route Handlers | Every current route reads/writes the whole local JSON model or returns it. |
| Domain policy | scoring, compliance, publishing guard | Deterministic ideas are adaptable; policies lack versions and provenance. |
| Domain construction | editorial, scripts, video pack | Useful artifact concepts; boolean approvals and shared status conflict. |
| Ingestion | mock seed, parser, mock badge | Fixture/badge value; raw parser is unsafe and nondeterministic. |
| Persistence/state | `jsonStore.ts`, `status.ts`, `types.ts` | JSON and shared statuses are workflow truth and must be displaced. |
| Measure/Learn | analytics and learning modules/routes | Vocabulary only; no verified metrics provider or learning model exists. |
| Tests | `impulso.test.ts` | 16 behavior checks pass; no API, UI, persistence, auth, replay, or concurrency coverage. |
| Local artifacts | database, launcher, icons | Data is not migration-ready; launcher retires; icon is brand reference only. |

The complete file hashes and Git state are in the snapshot manifest. The
file-level decision and rationale are in the component disposition manifest.
