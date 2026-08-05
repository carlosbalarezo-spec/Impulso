# Data Convergence

## Structure-Only Inspection

The ignored donor database was inspected without reproducing raw content. Its
SHA-256 is recorded in the snapshot manifest.

| Category | Count | Classification | Reason |
| --- | ---: | --- | --- |
| news items | 5 | disposable mock data plus reference-only user import | Four fixture scenarios are useful; source retrieval/content-hash provenance is absent. |
| candidates | 5 | reusable seed expectations, not migration-ready records | Scores/reasons are useful examples but have no policy version or graph run. |
| editorial packages | 2 | migration candidates as unapproved drafts only | Citations and timestamps exist; reviewer and decision provenance do not. |
| script packages | 1 | migration candidate as unapproved draft only | Script/citation shape is useful; generation/model/reviewer provenance is absent. |
| video creation packs | 1 | reference-only and unsafe as approved data | `approved_for_publish` lacks QA report and review provenance. |
| analytics records | 0 | disposable/empty | No measured capability evidence exists. |

Observed field shapes, without values:

- news items: `id`, `title`, `sourceName`, `sourceUrl`, `publishedAt`,
  `language`, `topic`, `summary`, `rawText`, `trustScore`, `isMock`, `createdAt`;
- candidates: `id`, `newsItemId`, `score`, `reasons`, `risks`, `status`,
  `createdAt`;
- editorial packages: `id`, `candidateId`, `title`, `factualSummary`,
  `editorialAngle`, source/spoken/on-screen citation arrays, risk flags, status,
  and creation time;
- script packages: `id`, `editorialPackageId`, hook, voice-over, on-screen text,
  closing line, citations, status, and creation time;
- video packs: `id`, `scriptPackageId`, visual mode, clips, overlays, AI/source
  disclosures, status, and creation time;
- analytics records: empty, with the TypeScript contract describing platform,
  views, watch time, completion, engagement, sentiment, and creation time.

No category is authorized for migration by RCG-001. No local database was
copied into the canonical repository.

## Future Migration Contract

A future authorized migrator must be one-way into canonical repositories and
must never dual-write. Each imported record must carry the original identifier
as `legacyExternalId`, original timestamp when parseable, import timestamp,
source snapshot hash, migrator version, tenant/profile scope, and reconciliation
status. New canonical IDs remain canonical IDs.

- Source items require URL, publisher, publication/retrieval timestamps, content
  hash, extraction method, reliability assessment, and untrusted-content
  handling. Missing fields remain explicit gaps.
- Claims and citations must be normalized and linked to Evidence. A citation
  string alone is not proof that the cited content supports a claim.
- Editorial packages and scripts may enter as drafts linked to legacy evidence.
  Prototype approval statuses must not be imported as approvals.
- Video packages may enter only as reference drafts with disclosed origin. QA,
  rights, checksums, and approval must be re-established canonically.
- Publication preparation records must not become Publication records unless an
  external publication identifier and verification evidence exist.
- Reviewer identity, role, comments, and decision time cannot be fabricated.
  Missing approval provenance requires a new canonical ReviewTask.

The current donor data lacks sufficient provenance for safe migration of trust
scores, approval status, QA status, publication status, learned status, and
claim-level support. Those fields require recomputation or review.
