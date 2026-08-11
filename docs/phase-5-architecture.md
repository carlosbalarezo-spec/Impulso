# Phase 5 Production Package And QA Architecture

## Boundary

Phase 5 consumes exactly one approved, immutable `ScriptVersion` produced by
Phase 4. It does not edit the script, infer a replacement, publish media,
contact a media provider, ingest metrics or update profile learning.

`production_package_qa@v1.0.0` is a separately versioned execution graph:

```mermaid
flowchart TD
  S["Approved immutable ScriptVersion"]
  P["Build ProductionPackage, storyboard and AssetManifest"]
  PR["ReviewTask: production plan approval"]
  M["ReviewTask: media evidence submission"]
  QA["Deterministic media, transcript, citation and brand QA"]
  FR["ReviewTask: final media approval"]
  V["Immutable ApprovedMediaVersion"]
  S --> P --> PR --> M --> QA
  QA -->|failed| M
  QA -->|passed| FR --> V
```

The graph owns sequencing, suspension, repetition and termination. Selecting a
conventional workspace section only changes presentation context and never
executes a node.

## Domain Records

- `ProductionRunRecord` binds the run to the exact `ScriptVersion` ID and hash.
- `ProductionPackageRecord` contains a storyboard, version, brand tokens,
  required disclosure and integrity hash.
- `AssetManifestItem` binds each asset to a scene and script segment with
  deterministic provenance, rights status, checksum and disclosure flag.
- `MediaOutputRecord` is checksum-bound media evidence submitted through the
  production-operator ReviewTask.
- `ProductionQaReportRecord` retains every versioned control result.
- `ApprovedMediaVersionRecord` binds script, package, media output, passing QA
  report and final human approval provenance under an immutable hash.

Package-plan approval, media submission and final approval are different
epistemic/governance events. A passing automated report cannot approve media,
and a reviewer cannot create an approved version without passing QA.

## Adapter Boundary And Media Controls

`ProductionAdapter` is provider-neutral. The Phase 5 implementation uses a
zero-cost deterministic adapter to transform approved script segments into the
production specification. Existing canonical video adapters remain available
behind their established interfaces for FFmpeg, Remotion, footage preparation,
provider tasks and storage; their filesystem document, private state machine
and legacy approval record are not Phase 5 workflow authority.

The graph validates fourteen independent controls: MP4 container, H.264 codec,
portrait geometry, minimum resolution, duration, size, media checksum, exact
normalized transcript, spoken citations, on-screen citations, asset checksums,
asset rights, brand tokens and required disclosure. Canonical video regression
lanes additionally execute real FFmpeg/ffprobe inspection, normalization,
composition, QA and governed export tests.

No provider call is required by the Phase 5 contract. Media-generation and
transcription providers remain Phase 7 integrations.

## Persistence, Reconstruction And Isolation

Migration 0011 creates `production_documents`, a tenant-keyed validated JSONB
aggregate using `SELECT FOR UPDATE`, revision compare-and-swap and an immutable
migration checksum. Profile filtering occurs in the repository. Command
receipts are additionally user scoped.

Normalized Phase 2 stores remain authoritative for graph definitions, runs,
events, checkpoints, side-effect idempotency and ReviewTasks. PostgreSQL
runtime reconstruction hydrates those records before inspection or resolution;
no filesystem JSON or in-memory fallback is used in production composition.

## Experience Contract

The conventional editorial workspace is the navigation contract:

- `Producción` projects approved scripts, production packages, storyboards,
  assets, disclosures, QA and the three Phase 5 human gates;
- `Hoy` surfaces blockers and pending decisions across the active workflow;
- `Publicaciones` and `Analítica` remain visibly unavailable as later concerns;
- `Identidad y configuración` is a secondary destination, not a daily route.

Desktop and mobile retain an accessible section list, keyboard focus,
reduced-motion handling and explicit synthetic labels.

## Security And Failure Rules

- server-owned actors and explicit roles only;
- closed command and field allowlists;
- bounded input strings, arrays and safe integers;
- no path-bearing media filenames;
- no credential, provider key or external write;
- no HTML interpretation of user-controlled content;
- tenant/profile/user scope enforcement and cross-scope mutation fingerprint;
- failure closed on missing/corrupt ScriptVersion, invalid media, failed QA,
  missing role, stale revision or missing ReviewTask;
- USD 0 graph budget, no retries and no fallback.

## Excluded Phase 6 Work

Publication plans, platform variants, publication approval, publication
adapters, delivery verification, metrics ingestion, normalized analytics and
profile learning are not present in the Phase 5 graph, API or UI.
