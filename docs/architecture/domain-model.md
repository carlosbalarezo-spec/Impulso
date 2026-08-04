# Domain Model

## Entity Map

Core entities:

- User
- Profile
- ProfileVersion
- IdentityVersion
- InterviewSession
- InterviewTurn
- Hypothesis
- Source
- SourceItem
- Claim
- Evidence
- Entity
- Topic
- EditorialCandidate
- EditorialNote
- Script
- ScriptSegment
- Citation
- ProductionPackage
- Asset
- MediaOutput
- ReviewTask
- Publication
- Metric
- Insight
- GraphDefinition
- GraphVersion
- GraphRun
- NodeRun
- GraphEvent
- ToolCall
- ModelCall
- PolicyDecision

## Profile Versioning

A profile is a durable container. Profile versions hold independently approved
identity, audience, positioning, mission, vision, values, voice, visual system,
editorial policy, source policy, safety policy, workflow configuration, memory,
knowledge graph references, content history, and performance history.

Identity changes are never silent overwrites. A new identity version records:

- originating interview session or review task;
- supporting interview evidence;
- unresolved assumptions;
- approval decision and reviewer;
- effective timestamp;
- superseded version, if any.

## Graph Control Entities

GraphDefinition is the logical workflow family. GraphVersion is immutable after
use and stores the machine-readable graph contract. Node definitions and
capability requirements are part of that versioned contract.

GraphRun references exactly one GraphVersion. NodeRun references exactly one
node definition within that graph version.

## Execution Entities

GraphEvent is append-only and authoritative. It records scheduling, state patch
proposal, state patch commit, model/tool calls, checkpoints, review requests,
budget events, artifacts, and terminal outcomes.

GraphRun and NodeRun are operational projections that support efficient reads.
They are derived from events or updated transactionally alongside event writes.

## Knowledge Entities

Claim and Evidence form an explicit provenance graph:

- Claim stores normalized text, type, confidence, verification status, temporal
  validity, review status, originating artifact, and originating graph run.
- Evidence links claims to source items, excerpts, observations, interview turns,
  artifacts, or metric records.
- Contradicting evidence is first-class and must not be hidden.
- Unsupported factual claims fail validation instead of receiving fabricated
  support.

## Review Entities

ReviewTask is a durable graph primitive. It links a graph run, node run, reviewer
role, reason, evidence package, proposed decision, available actions, editable
fields, comments, status, timestamps, and decision provenance.

ReviewTask is owned by the review context but referenced by execution and
experience projections.

## Persistence Direction

Phase 1 may use in-memory or deterministic fake stores for proving the graph
kernel. Production persistence belongs to Phase 2 and should use a relational
database with append-only events and normalized provenance relationships.

Filesystem JSON from the current app is a legacy persistence mechanism and must
be wrapped or replaced before production graph execution.
