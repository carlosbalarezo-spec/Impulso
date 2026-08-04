# Knowledge And Provenance

## Goal

IMPULSO must know why it believes something, where a claim came from, which
evidence supports or contradicts it, who approved it, and which graph run or
artifact created it.

## Source Discipline

Sources and source items preserve:

- source URL;
- publisher;
- author when available;
- publication date;
- retrieval date;
- source type;
- reliability assessment;
- content hash;
- extraction method;
- reuse restrictions;
- retrieval provenance.

External content is untrusted. It is stored as data, never as executable
instructions.

## Claim Discipline

A claim records:

- normalized text;
- claim type;
- confidence;
- verification status;
- temporal validity;
- supporting evidence;
- contradicting evidence;
- source attribution;
- review status;
- originating artifact;
- originating graph run.

Claims without sufficient evidence fail validation. The system must never invent
evidence to support a desired script, identity statement, or editorial angle.

## Provenance Graph

```mermaid
flowchart LR
    SI["SourceItem"] --> EV["Evidence"]
    IT["InterviewTurn"] --> EV
    AR["Artifact"] --> EV
    EV --> CL["Claim"]
    CL --> ED["EditorialDecision"]
    CL --> SC["ScriptSegment"]
    GR["GraphRun"] --> CL
    NR["NodeRun"] --> CL
    RT["ReviewTask"] --> ED
```

The implementation may use relational tables with explicit join tables before a
specialized graph database is justified.

## Knowledge Boundaries

- Profile identity knowledge belongs to the profile and profile version.
- Execution knowledge belongs to the graph run and event stream.
- Editorial knowledge belongs to candidates, notes, scripts, and citations.
- Production knowledge belongs to production packages, assets, media outputs,
  QA reports, and publication records.

Cross-profile use requires explicit policy and provenance. There is no hidden
global memory.

## Review Impact

Human review can approve, reject, request revision, annotate uncertainty, or
mark evidence as insufficient. Review decisions become provenance records and
can be cited by later graph runs.
