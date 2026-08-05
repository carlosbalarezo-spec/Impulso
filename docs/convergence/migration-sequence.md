# Migration Sequence

These waves are future control points, not work authorized by RCG-001.

## Wave 0 - Preserve The Donor Snapshot

- Prerequisites: RCG-001 branch and both manifests validated.
- Included: working-tree SHA-256s, index blob IDs, Git status, data structure
  summary, dispositions.
- Excluded: donor commit, file copy, data migration, runtime bridge.
- Acceptance: final donor status matches baseline and manifests parse.
- Rollback: revert the canonical gate commit; donor remains unchanged.
- Test evidence: manifest and Git-integrity validation.
- Owner: RCG-001.
- Risk: the donor has no commit; the manifest is the only immutable reference.

## Wave 1 - Normalize Product Contracts

- Prerequisites: gate approval and explicit phase authorization.
- Included: shared glossary; profile, identity, source, candidate, review,
  package, script, production, publication, metric, and insight boundaries.
- Excluded: UI migration and runtime behavior.
- Acceptance: domain contracts assign one authority and tenant/profile scope.
- Rollback: documentation-only reversion before dependent implementation.
- Test evidence: schema/contract review.
- Owner: Phase 3 for identity terms; later phases for their domains.
- Risk: false equivalence between donor statuses and canonical lifecycles.

## Wave 2 - Deliver Phase 3 Profile Anamnesis

- Prerequisites: approved Phase 3 entry contract; scoped Phase 2 adapters and
  queries; authentication/authorization boundary selected.
- Included: profile container/create/select, Anamnesis graph, interview evidence,
  identity draft/version, durable identity ReviewTask, minimal App Shell, approved
  donor token subset.
- Excluded: radial navigator and every editorial/production/publication feature.
- Acceptance: one profile-scoped vertical slice persists, suspends, resumes,
  revises, approves, and survives process restart with isolation tests.
- Rollback: immutable graph version and forward-only domain migration; disable
  entry command while retaining audit records.
- Test evidence: Phase 3 unit, graph integration, persistence, review, security,
  accessibility, and end-to-end tests.
- Owner: Phase 3.
- Risk: treating graph state as the only approved identity domain record.

## Wave 3 - Establish Scoped Read And Review Surfaces

- Prerequisites: Phase 3 accepted and authorization policy operational.
- Included: profile/identity projections, Review Inbox primitives, graph-run
  detail/timeline, evidence view, tenant/profile-scoped query facade.
- Excluded: editorial commands and radial action semantics.
- Acceptance: no unscoped Phase 2 query is exposed; all review actions resolve a
  visible task exactly once.
- Rollback: remove product routes while retaining underlying records.
- Test evidence: authorization, pagination, stale-task, cross-profile, and
  projection tests.
- Owner: Phase 3 closure or a separately authorized platform wave.
- Risk: cross-tenant data leakage through graphRunId-only methods.

## Wave 4 - Build Radial Navigation As Presentation

- Prerequisites: approved route taxonomy and read projection contracts.
- Included: RadialRingNavigator, rays, center node, breadcrumbs, summary sheet,
  route context panel, 320/390/desktop accessibility behavior.
- Excluded: automatic node execution and hidden workflow transitions.
- Acceptance: navigation is reversible, context-preserving, keyboard accessible,
  reduced-motion safe, and command-free on ray selection.
- Rollback: replace radial renderer with equivalent list navigation over the
  same route model.
- Test evidence: component, accessibility, viewport, and navigation tests.
- Owner: Phase 4 UI authorization, not Phase 3.
- Risk: visual geometry obscuring labels or conflating navigation with execution.

## Wave 5 - Migrate Editorial Vertical Slices

- Prerequisites: Phase 4 authorization, profile identity active, radial route
  model read-only, knowledge/provenance contracts ready.
- Included: manual source import, Detectar/Evaluar/Narrar graph nodes, scoring
  policy adaptation, claims/evidence/citations, editorial and script reviews,
  mock badge, selected donor acceptance expectations.
- Excluded: media generation, publication, metrics, learning, automatic feeds.
- Acceptance: graph and ReviewTask are sole workflow/approval authorities;
  unsupported claims fail; no JSON dual-write.
- Rollback: stop new runs at the graph version; preserve events and drafts.
- Test evidence: policy, provenance, graph, review, idempotency, projection, UI,
  and end-to-end tests.
- Owner: Phase 4.
- Risk: importing naive source trust or the donor global status lifecycle.

## Wave 6 - Adapt Production And QA

- Prerequisites: Phase 5 authorization and approved scripts from Phase 4.
- Included: donor visual-plan/disclosure concepts only where they add value;
  canonical video adapters, manifests, rights, checksums, rendering, QA, reviews.
- Excluded: publication and learning.
- Acceptance: production graph controls execution; final approval is durable;
  assets retain provenance and idempotency.
- Rollback: suspend affected graph version and retain prior approved artifacts.
- Test evidence: canonical video suite plus graph-backed production/QA tests.
- Owner: Phase 5.
- Risk: duplicating canonical video functionality with simpler donor modules.

## Wave 7 - Publication, Measure, And Learn

- Prerequisites: Phase 6 authorization, approved media, publication gateway and
  metric provider contracts.
- Included: publication plan, approval, idempotent adapter, verification,
  metrics, normalized analytics, evidence-backed insights and reviewed changes.
- Excluded: unreviewed auto-publishing and status-only learning claims.
- Acceptance: preparation cannot masquerade as publication; metrics have
  provider provenance; learning changes cite evidence and approval.
- Rollback: disable adapters/insight application; retain publication audit.
- Test evidence: idempotency, external verification, metric normalization,
  evidence, review, and failure-recovery tests.
- Owner: Phase 6.
- Risk: duplicated publication, fabricated learning, or provider drift.

## Wave 8 - Retire Donor Authority And Archive

- Prerequisites: accepted canonical vertical slices and reconciliation evidence.
- Included: migrate approved acceptance expectations, disable local JSON paths,
  remove compatibility code, archive donor after owner approval.
- Excluded: deletion of unresolved donor evidence.
- Acceptance: no production import, write, launcher, or operational dependency on
  `D:\Impulso II`; migration reconciliation is signed off.
- Rollback: restore read-only reference access from the RCG snapshot manifest,
  not runtime dual-write.
- Test evidence: repository search, route tests, migration reconciliation, full
  canonical quality gates.
- Owner: post-Phase 6 migration closure.
- Risk: premature archive before visual/test behavior is accepted.
