# ADR-003: Canonical And Donor Repository Convergence

Status: Accepted by RCG-001

Date: 2026-08-04

## Context

`D:\Impulso` contains the approved graph-first architecture, verified Graph
Kernel, Phase 2 persistence/visibility foundation, and legacy product code.
`D:\Impulso II` is an uncommitted product prototype with useful supervised
editorial behavior and UI experiments, but local JSON and UI/API status writes
own workflow state. Two evolving applications would create conflicting sources
of truth and bypass graph/review provenance.

## Decision

`D:\Impulso` is the sole canonical repository. `D:\Impulso II` is a read-only
donor snapshot identified by RCG-001 SHA-256 and Git-index evidence.

Migration occurs only through authorized vertical slices. Each donor component
has one primary disposition: REUSE, ADAPT, REIMPLEMENT, RETIRE, or
PRESERVE_AS_REFERENCE. Donor routes, local JSON workflow authority, global
statuses, boolean approvals, package manifests, and launcher retire. Useful
policies, artifact concepts, visual tokens, mock labeling, terminology, and test
expectations may be selectively adapted behind canonical contracts.

Profile Anamnesis is a profile lifecycle outside the recurring editorial radial
cycle. New profiles require an approved identity version before entering the
editorial workspace. Radial navigation is presentation only and never graph
execution authority.

## Consequences

Positive:

- one repository and workflow authority;
- preserved product evidence without preserving unsafe architecture;
- explicit Phase 3 boundary;
- graph, review, provenance, persistence, and tenant/profile contracts govern
  every future slice;
- donor data and UX can be assessed without dual-write or blind copying.

Negative:

- useful donor behavior must be re-proven in canonical integration tests;
- the donor lacks a commit, so the gate manifest must preserve its snapshot;
- UI migration waits for bounded command/query contracts;
- several canonical legacy routes and the large dashboard still require later
  retirement under authorized phases.

## Alternatives Rejected

- Merge or copy the donor app into canonical: rejects graph-first boundaries.
- Make the donor canonical: discards approved Phase 0-2 authority.
- Maintain two production apps or dual-write JSON/PostgreSQL: creates divergent
  truth and non-atomic approvals.
- Migrate all UI first: leaves product actions coupled to unsafe route/status
  semantics.
- Put Anamnesis inside the editorial ring: conflates profile identity lifecycle
  with recurring production navigation.

## Exit Strategy

If a disposition proves wrong, update it through a later architecture decision
with new repository evidence. Do not revive cross-repository runtime coupling.
The donor can be archived only after canonical acceptance and reconciliation.
