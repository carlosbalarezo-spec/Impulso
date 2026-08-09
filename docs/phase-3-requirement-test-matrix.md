# Phase 3 Requirement-to-Test Matrix

## Result

Phase 3 deterministic validation is green:

- Profile Anamnesis domain/workflow: **55 passed, 0 failed**.
- Profile Anamnesis application/UI boundary: **6 passed, 0 failed**.
- Graph Kernel regression: **97 passed, 0 failed**.
- Graph persistence regression: **73 passed, 0 failed**.
- PostgreSQL migration contract and sensitive-log scans: **passed**.

All Phase 3 core tests run without internet access, credentials, paid APIs,
FFmpeg, FFprobe, voice infrastructure, or a real model provider.

## Requirements

| Requirement | Deterministic evidence | Result |
|---|---|---|
| Create, list, retrieve, select, and isolate multiple profiles | `profile lifecycle: create profile...`; `multiple profiles...`; `tenant isolation...`; `user isolation...`; `profile selection...`; `nonexistent profile...` | PASS |
| Prevent unapproved identity from becoming eligible | `invalid direct eligible transition...`; `unapproved profile cannot masquerade as eligible` | PASS |
| Start, cancel, and prevent duplicate active interviews | `start session...`; `duplicate start command...`; `owner cancellation...` | PASS |
| Validate answers, scope them, order them, and deduplicate them | `valid answer is ordered...`; `malformed empty answer...`; `answer for another session...`; `answer for another profile...`; `duplicate answer submission...` | PASS |
| Restore domain session, pending question, graph state, checkpoint, and budgets | `active session, question, graph state, and budgets restore...`; `restored checkpoint continues without replaying...` | PASS |
| Generate adaptive questions and update hypotheses | `initial context question...`; `answer updates hypotheses...` | PASS |
| Detect gaps, contradictions, and clarification branches | `deterministic contradiction detector...`; `blocking gap enters clarification branch...` | PASS |
| Terminate on evidence sufficiency or maximum turns | `sufficient evidence...`; `incomplete evidence...` | PASS |
| Warn and stop on graph budgets | `token budget warning...`; `hard token budget exhaustion...` | PASS |
| Preserve evidence support, contradiction, confidence, and unresolved assumptions | `support links and confidence...`; `unresolved assumption...`; `invalid evidence reference...`; `cross-session evidence...` | PASS |
| Produce schema-valid, deterministic, evidence-linked drafts | `valid structured draft...`; `deterministic answers...`; `malformed structured model output...`; `unsupported generated assertion...` | PASS |
| Preserve draft revision lineage | `revision creates a new draft with explicit parent lineage` | PASS |
| Create and durably suspend on ReviewTask | `draft submission creates a durable review task...`; `pending identity review survives full persistence reconstruction` | PASS |
| Enforce authorized, consistent, exactly-once review | `authorized approval...`; `unauthorized reviewer...`; `duplicate resolution...`; `profile/run/task mismatch...` | PASS |
| Support rejection and revision | `rejection is durable...`; `revision request creates a new pending task...`; draft-lineage test | PASS |
| Keep approved identity versions immutable and singly active | `approved identity is immutable...`; `later approved revision supersedes...` | PASS |
| Preserve session, graph, review, role, and time provenance | `exact session, graph version, graph run, review, role, and time provenance...` | PASS |
| Prevent duplicate approved versions after retry/restart | `restart and retry do not duplicate approved identity versions` | PASS |
| Expose only scoped profile/interview/draft/approved projections | `profile list, current session, pending question, unresolved items, and draft...`; `approved identity projection...` | PASS |
| Keep prompt-injection-like content as inert data | `prompt-injection-like answer remains quoted user data...` | PASS |
| Reject malformed structure and identifiers | `strict structured command validation rejects unknown fields and invalid identifiers` | PASS |
| Redact sensitive interview content | `default telemetry redacts raw sensitive interview payloads`; Phase 3 sensitive-log scan | PASS |
| Enforce reviewer tenant scope | `review action remains tenant-scoped...` | PASS |
| UI exercises typed services and real graph flow | application boundary: profile creation/selection and adaptive interview-to-draft | PASS |
| UI revision and approval use allowlisted commands | application boundary: durable revision/approval and arbitrary status rejection | PASS |
| UI uses safe text rendering and semantic controls | application/UI boundary static checks plus rendered browser inspection | PASS |
| UI supports keyboard, mobile, and visible focus | native-control checks; 44px touch targets; 390px rendered viewport with no horizontal overflow | PASS |
| PostgreSQL production boundary is explicit | Phase 3 migration validator checks tenant primary key, JSONB, row lock, and revision CAS | PASS |
| Phase 1/2 behavior remains intact | 97 Graph Kernel tests and 73 persistence tests | PASS |

## Supporting Validation Commands

```text
npm.cmd run test:graph-kernel
npm.cmd run test:graph-persistence
npm.cmd run test:profile-anamnesis
npm.cmd run test:profile-anamnesis-app
npm.cmd run lint:graph-kernel
npm.cmd run lint:graph-persistence
npm.cmd run lint:profile-anamnesis
npx.cmd tsc --noEmit --pretty false
npm.cmd run validate:graph-persistence-migrations
npm.cmd run validate:profile-anamnesis-migrations
npm.cmd run scan:graph-persistence-sensitive-logs
npm.cmd run scan:profile-anamnesis-sensitive-logs
npm.cmd run build
git diff --check
```

## Final extension gate — 2026-08-09

| Extension requirement | Evidence | Result |
|---|---|---|
| Real PostgreSQL execution and reconstruction | PostgreSQL 17.10 integration 36/36; Alpha restart smoke 6/6 | PASS |
| BYOK secret and scope safety | session/encrypted vault tests, PostgreSQL reconstruction, sensitive scans | PASS |
| Runtime capability rehydration | fresh persisted probe accepted only for exact tenant/user/provider/model; stale and invalid evidence rejected | PASS |
| Dynamic zero-cost selection | current catalog metadata, request-shape pricing, deterministic shortlist, RESOLVE → VALIDATE → PIN | PASS |
| Native structured output | Gemini native schema and OpenRouter JSON Schema synthetic observations | PASS |
| Pinned route compatibility | Darkbloom passes `max_tokens=128`; router conclusively filters `max_completion_tokens=128` before provider attempt | PASS |
| No private data on relaxed synthetic route | exact fixture guard returns `MODEL_SECURITY` before transport for every other request | PASS |
| No diagnostic inference action in production Route Handler | source boundary regression | PASS |
| Identity UX and semantic state | Identity radial 61/61; App/UI boundary 10/10 | PASS |
| Preserved validated Alpha data | version 1; 3 turns; 8 evidence; 8 hypotheses; 11 gaps; 0 active contradictions, before and after | PASS |
| Repository-wide quality gate | core 31/31; global lint; TypeScript; build; migrations; scans; diff-check | PASS |
| Phase 4 remains excluded | roadmap and diff audit | PASS |

Human interviews and subjective quality scoring are post-closure product
validation. They require explicit authorization and do not weaken the
no-real-user-data boundary used for this engineering closure.
