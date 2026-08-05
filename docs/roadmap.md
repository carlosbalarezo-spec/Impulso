# Roadmap

## Active Authorization

Current authorized activity: Repository Convergence Gate RCG-001 between Phase 2
and Phase 3.

Phase 1 is implemented on `codex/graph-kernel-phase-1`.

Phase 2 is implemented on `codex/persistence-observability-phase-2`.

Phase 3 has not begun and requires explicit user authorization.

RCG-001 is documentation and migration-control work only. It establishes
`D:\Impulso` as canonical, records `D:\Impulso II` as a read-only donor
snapshot, assigns component dispositions, separates Profile Anamnesis from the
editorial radial cycle, and defines the Phase 3 entry contract. It does not
authorize source migration or product implementation.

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

Purpose:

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

## Phase 4 - Editorial Vertical Slice

Purpose:

- manual source-item import;
- candidate evaluation;
- corroboration;
- editorial note;
- claim provenance;
- script generation;
- spoken and on-screen citations;
- editorial and script approvals.

## Phase 5 - Production Package And QA

Purpose:

- production package;
- storyboard specification;
- asset manifest;
- production adapter interfaces;
- media validation;
- transcript comparison;
- citation validation;
- branding validation;
- final approval.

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

## Phase 7 - Continuous Discovery And External Integrations

Purpose:

- source scheduling;
- source connectors;
- duplicate detection;
- source assessment;
- ranking;
- real model providers;
- media-generation providers;
- transcription providers;
- publication platforms;
- analytics providers.
