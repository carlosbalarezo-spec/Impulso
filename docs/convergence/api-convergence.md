# API Convergence

## Decision

All eight donor Route Handler files retire as HTTP contracts. Valuable operation
concepts are remapped below; URL/method compatibility is not a requirement. The
graph remains workflow authority, ReviewTask remains approval authority, and
query services remain read-only.

| Donor operation | Target kind | Future contract | Earliest phase |
| --- | --- | --- | --- |
| `GET /api/snapshot` | query endpoint | bounded profile/dashboard projections, never whole DB | Phase 3 limited |
| `GET /api/ingest` | query endpoint | source queue projection | Phase 4 |
| `POST /api/ingest` raw input | graph-run command | start manual source-import/evaluation run | Phase 4 |
| `POST /api/ingest` mock | development-only fixture | explicit fixture loader outside production routes | Phase 4 tests |
| `GET /api/candidates` | query endpoint | profile-scoped candidate projection | Phase 4 |
| `POST /api/candidates` | graph-run command | start/retry candidate evaluation | Phase 4 |
| `GET /api/editorial-packages` | query endpoint | editorial-note/package projection | Phase 4 |
| `POST /api/editorial-packages` | graph-run command | start package/angle construction | Phase 4 |
| `PATCH /api/editorial-packages` approval | human-review command | resolve matching ReviewTask with authorized role | Phase 4 |
| `GET /api/scripts` | query endpoint | script/version projection | Phase 4 |
| `POST /api/scripts` | graph-run command | continue/start narration graph command | Phase 4 |
| `PATCH /api/scripts` approval | human-review command | resolve script ReviewTask | Phase 4 |
| `GET /api/video-creation-pack` | query endpoint | production-package projection | Phase 5 |
| `POST /api/video-creation-pack` | graph-run command | start production package graph | Phase 5 |
| `PATCH` generation/QA actions | graph-run command | explicit node/tool command with idempotency | Phase 5 |
| `PATCH` publish approval | human-review command | resolve final-media/publication ReviewTask | Phase 5/6 |
| `GET /api/analytics` | query endpoint | metrics and insight projection | Phase 6 |
| `POST /api/analytics` | graph-run command | idempotent metric ingestion | Phase 6 |
| `PATCH /api/analytics` | graph-run command | start reviewed learning derivation; no arbitrary reset | Phase 6 |
| `POST /api/publishing` | internal application service | prepare a publication plan/export after review; external publication remains separate | Phase 6 |

Target-operation totals: 7 query endpoints, 8 graph-run commands, 3
human-review commands, 1 development-only fixture, and 1 internal application
service. Current-route disposition totals: 8 retired route shells.

## Phase 2 Read-Side Coverage

`GraphOperationalQueryService` already provides graph run lookup/listing, node
runs, timeline/events-after-sequence, current graph state, latest checkpoint,
pending reviews, retries, failures, calls, usage, policy decisions, idempotency
inspection, and status filtering. These satisfy operational graph-run and review
inspection needs; they do not provide profile identity, source, candidate,
editorial, script, production, publication, metric, or insight projections.

Before product exposure, scoped query facades must enforce tenant/profile
authorization. Several Phase 2 methods accept only `graphRunId`, and
`listPendingReviews` is not tenant/profile-filtered. Directly exposing those
methods would violate the canonical security model.

Phase 3 may add only the command/query services required for profile creation,
Anamnesis execution/review, approved identity versions, and profile selection.
Editorial command services remain prohibited until Phase 4.
