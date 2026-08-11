# Roadmap

## Active Authorization

IMP-CX-0006 realigns the active product around recurring editorial operations.
The default question is **“¿Qué vamos a publicar hoy?”** Identity is occasional
setup; it is not the recurring home and does not block editorial-core roadmap
work once a minimum approved IdentityVersion exists. The active layers are:

1. setup and identity;
2. editorial operations;
3. analytics-driven learning.

The radial/ring interface direction is superseded by ADR-008 and is removed
from active product code. Historical phase evidence below remains intact and
describes what was built at the time; it is not current product direction.

Current authorization is the IMP-CX-0006 vertical slice: conventional editorial
shell, eligible-project routing, and one graph-backed candidate that can be
created, restored, inspected, advanced or rejected at the first human gate.
New identity-specific feature work is frozen unless required for security, data
integrity or basic runtime stability.

Phases 1–5 are technically closed. Phase 5 was completed on
`codex/phase-5-production-qa` from the verified Phase 4 closure
`99a6c48ecfde5583d1758ab42a032f89f6ead8ab`. Phase 6 has not begun and remains
unauthorized. Phase 4 was completed on
`codex/phase-4-editorial-vertical-slice` from the verified Phase 3 baseline
`c33cee4c65cb8e7487c4f351c09f6aa1eb084cd5`.

Phase 1 is implemented on `codex/graph-kernel-phase-1`.

Phase 2 is implemented on `codex/persistence-observability-phase-2`.

Phase 3 is implemented and operationalized on
`codex/profile-anamnesis-operationalization` from verified baseline
`214aa095ae8fed5adc8b9b090d9d71fa304c9e25`. P3-OG-001 adds real PostgreSQL
execution and remains within Phase 3.

Alpha 0.1 Identity readiness is committed at
`d4b2f9de0e108ea65bcb89d76ddf9ddda07f2f83`. P3-AI-001 adds a
provider-neutral, user/tenant-scoped model gateway, probe-gated provider/model
configuration, BYOK security, normalized reasoning, structured evidence
controls, budgets, and private synthetic evaluation on top of that baseline.

Historical milestone — P3-UX-001 built Alpha 0.2 on the exact P3-AI-001 commit
`54ae9160d22aa54337e627a460685faf43d8bdad`. It adds a typed read-only Identity
radial projection, deterministic geometry, child-ring navigation, contextual
desktop/mobile detail, accessible controls, ReviewTask presentation, and
progress derived from the 19 existing Phase 3 dimensions. It does not add a
domain migration or editorial cycle.

P3-AI-002 builds Alpha 0.3 — Live Intelligence Pilot on the exact P3-UX-001
commit `d5c00358606c1ddf41d8ebea3a794a3e9ee6a1e7`. It adds an opt-in synthetic
real-provider smoke, minimum-context consent, exact live usage/cost/latency
audits, safe run diagnostics, dynamic zero-cost discovery, pinned-route
validation, and a restart/human evaluation protocol. Its engineering gate is
closed from sanitized Gemini and OpenRouter synthetic evidence. Private human
Anamnesis and subjective quality scoring require separate authorization.

RCG-001 established `D:\Impulso` as canonical, preserved `D:\Impulso II` as a
read-only donor snapshot, and separated Profile Anamnesis from recurring
editorial operations. Its radial recommendation is superseded by ADR-008.
Phase 4 implemented Waves 4 and 5 in the canonical repository; the donor
snapshot was not modified.

## Phase 0 - Discovery And Architecture

Purpose:

- assess the repository;
- record baseline validation;
- define graph-first architecture;
- document security, observability, testing, migration, and threat model;
- create non-executable machine-readable schema proposals;
- create a non-executable Profile Anamnesis graph example;
- stop after closure report and commit.

Excluded:

- functional graph runtime;
- agents;
- business workflow implementation;
- external provider integration;
- fake screens that imply unavailable functionality.

## Phase 1 - Graph Kernel

Implemented scope:

- graph-definition schemas hardened into runtime validation;
- graph compiler;
- node registry;
- capability registry;
- execution state machine;
- typed state transitions;
- event store interface and deterministic in-memory implementation;
- checkpoint interface;
- retries;
- conditional edges;
- parallel branches;
- joins;
- timeouts;
- cancellation;
- idempotency contract;
- suspension and resumption;
- human-review primitive;
- budget enforcement;
- deterministic fake model/tool adapters;
- graph observability events and projections;
- contract tests for invalid graphs, event ordering, replay, and state patches.

Explicitly excluded from Phase 1:

- Profile Anamnesis business workflow;
- editorial discovery;
- editorial evaluation;
- script generation;
- production planning;
- media QA;
- publication;
- analytics;
- real external providers.

## Phase 2 - Persistence And Operational Visibility

Implemented scope:

- PostgreSQL production schema contract;
- deterministic local persistence adapter for integration tests;
- persistent graph definition, graph run, node run, event, checkpoint, review,
  idempotency, call, and usage records;
- process-restart restoration through reconstructed repositories and stores;
- optimistic concurrency and append-only event invariants;
- execution timeline and typed operational query services;
- retry, failure, review, checkpoint, policy, usage, and idempotency inspection;
- structured logging with sensitive payload redaction;
- OpenTelemetry-compatible tracing abstraction;
- health and readiness checks;
- retention and archival policy documentation.

Explicitly excluded from Phase 2:

- Profile Anamnesis business workflow;
- editorial workflow;
- media workflow;
- real model providers;
- real external tools;
- product-facing dashboards;
- API routes or UI.

## Phase 3 - Profile Anamnesis Vertical Slice

Implemented scope:

- create profile;
- start interview;
- process adaptive turns;
- update hypotheses;
- detect gaps and contradictions;
- generate identity draft;
- request human review;
- revise;
- approve;
- persist versioned identity package.

Additional completed boundaries:

- tenant/user-scoped profile and identity repositories;
- PostgreSQL production adapter contract and test-only restoration adapter;
- provider-neutral deterministic capabilities plus explicit real-model BYOK
  capabilities behind provider/model/endpoint probes;
- durable review suspension, revision, rejection, cancellation, and approval;
- immutable identity versioning and supersession;
- typed application services and, historically, an Identity radial experience
  later superseded by ADR-008;
- focused domain/workflow, restoration, security, migration, and UI-boundary
  validation.
- environment-validated production PostgreSQL composition with the real `pg`
  driver and no production memory fallback;
- persistent Phase 2 events, checkpoints, ReviewTasks, idempotency, calls,
  usage, and operational queries;
- real PostgreSQL migration, JSONB, row-lock, optimistic-concurrency, exact
  accounting, isolation, health, and A→B→C→D runtime-reconstruction evidence;
- server-owned actor resolution with an explicit development demo and a
  fail-closed production boundary;
- native OpenAI Responses, Anthropic Messages, and Gemini generateContent
  adapters plus probe-gated compatible presets;
- server-only session credentials or AES-256-GCM encrypted-at-rest credentials;
- normalized reasoning, node/run cost limits, structured-output/evidence
  validation, settings UI, and private synthetic evaluation.

Explicitly excluded from Phase 3, P3-UX-001, and P3-AI-002:

- every Phase 4 workflow (the historical radial presentation proposal is
  superseded by ADR-008);
- production authentication provider, voice, provider-funded billing, or other
  external integration beyond the explicitly configured BYOK model boundary.

## Phase 4 - Editorial Vertical Slice

Status: **closed on 2026-08-10**. The final gate passed domain, application,
real PostgreSQL, migration, regression, security, TypeScript, lint, production
build, Alpha smoke and desktop/390 px/320 px visual lanes.

Implemented scope:

- manual source-item import;
- candidate evaluation;
- corroboration;
- editorial note;
- claim provenance;
- script generation;
- spoken and on-screen citations;
- editorial and script approvals.

Additional completed boundaries:

- active approved IdentityVersion as a fail-closed entry prerequisite;
- `editorial_vertical_slice@v1.0.0` as workflow authority;
- ReviewTask-only corroboration, editorial, and script decisions;
- tenant-scoped PostgreSQL JSONB aggregate with exact profile filtering, row lock and revision CAS;
- normalized graph events, checkpoints, ReviewTasks, idempotency and reconstruction;
- deterministic scoring and script drafting with zero external calls and zero cost;
- immutable ScriptVersion hashing and approval provenance;
- read-only projections plus allowlisted command services and retired JSON authority;
- a historical eight-root radial navigation experiment, superseded and removed
  from the active product by ADR-008.

Explicitly excluded from Phase 4:

- automatic feeds and external source connectors;
- production packages, storyboards, assets, media generation or media QA;
- publication, analytics, learning and production authentication;
- hidden fallbacks, automatic provider calls or Phase 5 execution.

## Phase 5 - Production Package And QA

Status: **closed on 2026-08-10**. The final gate passed domain, API/UI, real
PostgreSQL, canonical video/FFmpeg, migration, regression, security,
TypeScript, lint, production build, Alpha smoke and desktop/390 px/320 px QA.

Implemented scope:

- production package;
- storyboard specification;
- asset manifest;
- production adapter interfaces;
- media validation;
- transcript comparison;
- citation validation;
- branding validation;
- final approval.

Additional completed boundaries:

- approved immutable ScriptVersion as the only entry prerequisite;
- separately versioned `production_package_qa@v1.0.0` authority;
- deterministic zero-cost production adapter and versioned package integrity;
- storyboard, asset rights/provenance/checksums, branding and disclosure;
- ReviewTask-only plan, media-submission and final approval gates;
- fourteen media/transcript/citation/asset/brand/disclosure QA controls;
- failed-QA resubmission loop and immutable ApprovedMediaVersion;
- migration 0011, PostgreSQL reconstruction and exact scope isolation;
- `Visualizar` and production `Verificar` projections, now surfaced in the
  conventional editorial workspace established by ADR-008;
- canonical FFmpeg/ffprobe and video regression validation.

Explicitly excluded from Phase 5:

- publication planning, platform adaptation, publishing and delivery;
- metrics ingestion, analytics and profile learning;
- external media-generation or transcription provider calls;
- Phase 6 execution.

## Pre-UAT Product Entry Gate — IMP-CX-0005

Status: **implemented and awaiting personal UAT on 2026-08-10**. This gate is
not a new delivery phase and does not start Phase 6.

Implemented boundaries:

- provider-neutral identity port with Firebase Authentication as the first real adapter;
- development-only local UAT identity adapter, secure application session, CSRF and server authorization;
- PostgreSQL-authoritative `User → Membership → Impulse → Profile(s)` catalog;
- explicit unclaimed legacy container and owner-verification claim procedure;
- `LOCAL`, `DRIVE` and `HYBRID` file-repository ports and portable manifests;
- historical layered radial state, superseded and removed by IMP-CX-0006;
- migration 0012, real PostgreSQL, security, responsive QA and external-configuration guide.

Pending before any later roadmap activity: personal acceptance of this UAT
gate. Firebase and Google Drive remain honestly `NO CONFIGURADO` until the
external console resources and environment values are supplied.

## Phase 6 - Publication And Learning

Purpose:

- publication planning;
- platform adaptations;
- publication approval;
- publication adapter;
- verification;
- metrics ingestion;
- normalized analytics;
- profile learning.

### Next authorized vertical slice after IMP-CX-0006

**Entry criteria:** one real candidate has passed the first editorial decision,
its sources/evidence and audit trail are durable, and an approved IdentityVersion
remains active.

**Scope:** finish evidence review and approved script; derive explicit TikTok,
Reels, Shorts and YouTube adaptations; build an approved/exportable production
package; record export/publication intent without claiming a live publication;
accept a later verified metric set.

**Exit criteria:** one candidate is traceable end to end as candidate → evidence
→ approved ScriptVersion → platform adaptations → approved export package →
measured result, with human gates and separate content/evidence/production/
publication/analytics states. Identity refinement is not an entry task or exit
criterion.

## Phase 7 - Continuous Discovery And External Integrations

Purpose:

- source scheduling;
- source connectors;
- duplicate detection;
- source assessment;
- ranking;
- additional model-provider expansion outside the P3-AI-001 BYOK boundary;
- media-generation providers;
- transcription providers;
- publication platforms;
- analytics providers.
