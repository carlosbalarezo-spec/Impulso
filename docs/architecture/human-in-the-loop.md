# Human In The Loop

## Principle

Human review is a first-class graph primitive. It is not an exception, chat
pause, or UI-only flag. A graph suspends durably while waiting for review and
resumes only through an authorized review resolution.

## Required Gates

Required approval gates:

- identity approval;
- editorial candidate approval;
- script approval;
- final media approval;
- publication approval.

The platform must never silently bypass these gates.

## Review Task Contract

A review task contains:

- review task ID;
- graph run ID;
- node run ID;
- reviewer role;
- review reason;
- evidence package;
- proposed decision;
- available actions;
- editable fields;
- reviewer comments;
- status;
- creation timestamp;
- resolution timestamp;
- decision provenance.

## Review Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Requested
    Requested --> Pending
    Pending --> Resolved
    Pending --> Cancelled
    Resolved --> GraphResumed
    Cancelled --> GraphFailed
```

## Evidence Package

The evidence package must be sufficient for the reviewer to decide without
trusting hidden model reasoning. It may include profile version, graph version,
node input/output, state diff, sources, claims, contradictory evidence, artifacts,
policy decisions, budget status, and previous review history.

## Authorization

Review permissions are role-based and tenant/profile scoped. A reviewer can
resolve only tasks assigned to a role they hold. Administrative override must be
modeled as a policy decision and audit event.

## Resume Semantics

Review resolution emits review_resolved and graph_run_resumed events. The resume
payload includes decision, reviewer identity, edited fields, comments, and
decision provenance. The graph then follows declared transitions for approval,
revision, rejection, or cancellation.
