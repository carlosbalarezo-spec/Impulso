# Radial state projection

The radial experience reads `CurrentInterviewProjection` and immutable
`IdentityVersionRecord` values. It never infers a legal graph transition.

## Dimension basis

For each of the 19 Phase 3 dimensions, the basis is projected as:

1. an `IdentityField.status` from the current draft or approved identity;
2. otherwise an active hypothesis as `inference`;
3. otherwise an active gap or absent information as `unresolved`;
4. `profileName` alone is supported by the Profile record in a brand-new state.

An active unresolved contradiction has visual precedence over every basis. A
human-approved field is displayed as `approved`, but retains and announces its
original `supported` or `inference` basis. An approved unresolved field remains
pending; approval never fabricates evidence or completeness.

## Area aggregation

Area status is derived only from children, using this attention order:

`contradiction → review required → unresolved → inference → supported → approved`

`approved` is used for an area only when all meaningful children are approved.
Revisión has an explicit projection from the durable ReviewTask, current draft,
active issues, and immutable version history.

## Progress

The center and summary count all real Phase 3 dimensions:

- supported;
- inferred;
- unresolved;
- contradictions as an overlapping attention count;
- approved version, when present.

`covered = supported + inferred`. The percentage is labelled “dimensiones con
base”, not quality or workflow completion. For the preserved Alpha profile
“Dato contra relato”, the current approved package projects 8 inferred and 11
unresolved dimensions; this is intentionally more honest than the old
session-only `0 / 19` display.

## ReviewTask authority

The Review sector may present approval, rejection, revision, or cancellation
buttons only when those actions occur in `pendingReview.availableActions`.
Every button invokes `resolve_identity_review` with the existing scoped task,
session, run, and Profile identifiers. The UI cannot set `eligible`, `approved`,
or any graph status.

## Evidence and history

The read projection now includes evidence for the current or approved source
session. Evidence retains `user_statement`, `system_interpretation`, or
`reviewer_decision` kind and its support/contradiction relationship. Where a
turn is available, the panel exposes the original answer through progressive
detail. This is a read-only query enhancement and required no migration.
