# Phase 3 Entry Contract

## Authorized Objective

Phase 3 is one Profile Anamnesis vertical slice: create/select a profile, run an
adaptive identity interview, persist evidence and hypotheses, produce a
versioned identity draft, suspend for review, revise/reject/cancel/approve, and
activate an approved IdentityVersion. Nothing in this gate activates Phase 3.

## Donor Material Phase 3 May Use

- Adapt the limited dark-shell token roles from `globals.css` after accessibility
  validation; do not copy the stylesheet wholesale.
- Adapt `layout.tsx` metadata/shell intent and native-button conventions.
- Use clinical-claim, minor, and mockery/humiliation policy intents from
  `compliance/rules.ts` as requirements. Reimplement them as versioned policy
  decisions suitable for identity interviews; the donor code is not the policy
  authority.
- Use the donor's clear human-gate wording and visible warning approach as copy
  reference.
- Adapt relevant test expectations only as focused Phase 3 policy/UI tests.

## Required Product Placement

- Login/user entry leads to profile selection.
- Profile creation creates a tenant-scoped profile container, not an editorial
  candidate or ring node.
- A new profile without an approved IdentityVersion enters the Profile
  Anamnesis workspace.
- Identity approval is a durable ReviewTask resolution and creates/activates an
  immutable IdentityVersion.
- Only an eligible profile with an approved identity enters the radial editorial
  workspace in a later authorized phase.
- Identity revision is a separate profile lifecycle. The current approved
  version remains active until its successor is approved.
- Profile switching clears presentation state and rebinds every query/command to
  the selected tenant/profile.

## Required Persistence

Phase 3 must use Phase 2 stores/contracts for exact graph definition/version,
GraphRun, NodeRun, append-only events, checkpoints, ReviewTask, idempotency,
model/tool calls, usage, correlation/causation, and operational inspection.

It must add explicit domain repositories for Profile, ProfileVersion,
InterviewSession/Turn, Hypothesis, Evidence, IdentityDraft, and IdentityVersion.
Those records require tenantId/profileId and links to graph/review provenance.
The Phase 2 local JSON adapter may be used only in deterministic tests; a real
production persistence adapter is required before production claims.

## Required Human Approval

Identity activation requires a pending identity ReviewTask, an authenticated
reviewer with the required role and tenant/profile scope, visible evidence and
unresolved assumptions, one explicit action, and exactly-once resolution.
Approval, rejection, revision request, and cancellation must produce durable
events. No boolean approval or UI-only status is permitted.

## Required Commands And Queries

Allowed commands are limited to profile create/select context, start/continue/
cancel Anamnesis run, submit interview turn, and resolve the identity ReviewTask.
Allowed queries are limited to authorized profile list/detail, Anamnesis progress,
identity draft/version, pending identity review, evidence, and graph-run detail.
Product routes must wrap tenant/profile-scoped services; unscoped Phase 2 query
methods cannot be exposed directly.

## Prohibited In Phase 3

- Radial Editorial Navigator or any editorial ring implementation.
- Source ingestion, candidate ranking, editorial packages, scripts, production,
  QA, publication, metrics, learning, real providers, or business integrations.
- Any donor API route surviving unchanged.
- `src/lib/db/jsonStore.ts`, `data/impulso-db.json`, `ContentStatus`, or donor
  package/lock/config files.
- Importing donor data, statuses, approval booleans, or whole JSON snapshots.
- UI selection that automatically executes a graph node.

## Entry Tests

Phase 3 acceptance must include profile create/select/isolation, adaptive-turn
state and evidence, gap/contradiction handling, restart from checkpoint,
idempotent turn submission, model/tool malformed output and prompt-injection
handling, identity draft versioning, authorized/unauthorized/duplicate review,
revision/rejection/cancellation/approval, exactly-once activation, no cross-
profile leakage, operational timeline/usage, sensitive-log redaction, and mobile/
keyboard/accessibility tests for the Anamnesis experience.

Phase 4 remains explicitly unauthorized by this contract.
