# State And Persistence Convergence

## Authority Mapping

| Donor state or write | Current authority | Future authority | Notes |
| --- | --- | --- | --- |
| `DashboardClient.snapshot` | client copy of whole JSON DB | query projections cached as presentation data | Never accepted as write authority. |
| selected candidate/package/script/pack | component state | local transient presentation state containing stable IDs | Valid local state; clear on profile switch. |
| busy action, notice, tabs, filters, form drafts | component state | local transient presentation state | May remain local and non-authoritative. |
| radial ring path and selected terminal ray | not implemented | local/router presentation state | Reversible; does not execute a node. |
| `ContentStatus` and `allowedTransitions` | global local module | versioned graph state/events plus bounded domain lifecycles | Shared cross-entity status retires. |
| candidate ranking | JSON candidate row | domain EditorialCandidate + PolicyDecision + graph events | Projection shows score/explanation/version. |
| editorial/script/video readiness | status strings | domain versions plus graph state/query projection | Readiness is derived, not directly set by UI. |
| editorial/script/publish approval | boolean and status | durable ReviewTask plus `review_task_resolved`/resume events | Requires actor, role, tenant, profile, evidence, timestamp. |
| retries/failure/completion | no durable execution record | NodeRun, GraphEvent, checkpoint, query projection | Kernel owns these states. |
| publication readiness | `approved_for_publish` | ReviewTask + PublicationPlan projection | Preparation is not publication. |
| published/measured/learned propagation | arbitrary JSON rewrites | Publication/Metric/Insight domain records plus graph events | No mass status copying. |
| local JSON arrays | single file system of record | bounded domain repositories and Phase 2 graph persistence | No dual-write bridge. |

## Canonical Persistence Use

Phase 2 graph persistence stores immutable graph definitions, graph runs, node
runs, append-only events, checkpoints, durable review tasks, idempotency keys,
model/tool calls, and usage. Phase 3 must use these for Anamnesis execution and
review. The deterministic local JSON Phase 2 adapter remains integration-test
infrastructure, not production persistence.

Profile, ProfileVersion, InterviewSession, InterviewTurn, Hypothesis,
IdentityDraft, IdentityVersion, and supporting Evidence are domain records that
Phase 3 must persist through explicit tenant/profile-scoped repositories. They
must link to graphRunId/nodeRunId/reviewTaskId as applicable. A graph checkpoint
or opaque state blob is not a substitute for an approved IdentityVersion.

## Prototype Conflicts

- `readDb` creates a missing file during a read and `writeDb` overwrites the
  entire document without optimistic concurrency.
- Route handlers return or mutate broad snapshots without authentication,
  tenant scope, profile scope, boundary schemas, or idempotency.
- Approval routes pass `true` internally rather than verifying a reviewer.
- The publishing route records `published` despite only preparing a manual
  package.
- Analytics PATCH claims model learning without a model version, evidence,
  policy decision, or review.
- Source ingestion can turn arbitrary text into a high-trust source based on
  keywords; external content is not isolated as untrusted data.

No donor JSON adapter or status table may be used during Phase 3.
