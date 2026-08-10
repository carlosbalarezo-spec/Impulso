# Phase 4 Editorial Vertical Slice

## Boundary

Phase 4 implements RCG-001 migration Waves 4 and 5 in the canonical
`D:\Impulso` repository. It begins only for a tenant/profile with an active,
approved `IdentityVersion`. Profile Anamnesis remains a separate bounded
context and is consumed through an eligibility port; editorial records never
rewrite Profile evidence or Identity versions.

The executable graph is `editorial_vertical_slice@v1.0.0`:

```text
import_source_item
  -> evaluate_candidate
  -> assess_corroboration
  -> [corroboration ReviewTask when needed]
  -> build_editorial_note
  -> editorial ReviewTask
  -> draft_script
  -> script ReviewTask
  -> persist_script_version
  -> complete
```

Graph Kernel owns control flow, state, suspension, checkpoints, events,
idempotency and completion. ReviewTask is the only approval authority. Node
retry limits are zero and all Phase 4 capabilities are deterministic; no model
or source-provider transport is part of this graph.

## Knowledge And Provenance

The tenant/profile-scoped aggregate contains `SourceItem`, `Evidence`, `Claim`,
`Citation`, `EditorialCandidate`, versioned `PolicyDecision`, `EditorialNote`,
`ScriptDraft`, immutable `ScriptVersion`, run linkage and command receipts.
Every manual import starts as `manual_unverified`; a profile owner cannot
self-assert evidence verification. An editorial reviewer may verify existing
sources or add a corroborating source only through the suspended ReviewTask,
which records reviewer, time and task provenance on each verified SourceItem.
Every claim retains source IDs. An approvable script requires at least two
distinct human-verified source URLs from distinct named publishers per claim,
plus spoken and on-screen citations. Unsupported or single-source claims
suspend or fail closed; they cannot be promoted by a successful parse or an
approval boolean.

Approved `ScriptVersion` records include exact editorial note, draft, citation,
reviewer role/task/time and graph-run provenance. A canonical recursive JSON
hash protects the immutable payload independently of object-key order.

## Persistence And Isolation

Migration `0010_phase4_editorial_vertical_slice.sql` adds one
`editorial_documents` JSONB aggregate per tenant. Every contained record carries
tenant and profile IDs, and repository reads/mutations filter the exact profile
scope. The adapter uses `SELECT ... FOR UPDATE`, optimistic revision
compare-and-swap and document integrity validation. Operational graph state
continues through the normalized Phase 2 PostgreSQL stores. A reconstructed
runtime restores both the domain aggregate and suspended ReviewTask without a
memory fallback or JSON dual-write.

All repository reads and writes filter exact tenant/profile scope. Cross-scope
references, duplicate IDs, invalid URLs, URL credentials, malformed commands,
unknown fields and corrupted immutable hashes fail closed.

## Application And HTTP Boundary

Server-owned actor resolution supplies identity and roles. The application
service exposes a scoped workspace projection and four allowlisted commands:

- `start_editorial_run`;
- `resolve_corroboration`;
- `resolve_editorial_review`;
- `resolve_script_review`.

The HTTP envelope uses `command` only for this closed routing allowlist;
`action` remains the independent, validated decision of a ReviewTask. A human
decision such as `approve` therefore cannot overwrite its command route.

The canonical Route Handler is `/api/editorial-workflow`. Legacy Phase 4 URLs
are retained only as bounded projections or ReviewTask command facades; they no
longer import or write the legacy filesystem JSON authority. Arbitrary status
mutation and manual candidate creation fail closed.

## Experience Boundary

`/editorial` presents the eight canonical roots: Detectar, Evaluar, Narrar,
Visualizar, Verificar, Preparar, Medir and Aprender. Ray selection, breadcrumbs
and the equivalent ordered list change presentation context only and never
execute a graph node. Detectar, Evaluar, Narrar and Verificar expose Phase 4;
Phase 5 and 6 roots remain explicitly unavailable.

The interface provides semantic controls, visible focus, reduced-motion
handling, 44-pixel minimum targets, safe text rendering, visible mock labels,
and responsive layouts designed for 320 px, 390 px and desktop widths.

## Roll Forward

Phase 5 may consume only an approved immutable ScriptVersion through a new,
separately authorized production graph. It must not mutate Phase 4 artifacts or
reuse the editorial graph as an implicit media workflow.
