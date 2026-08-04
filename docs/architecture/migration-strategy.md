# Migration Strategy

## Goal

Preserve useful legacy work while refounding IMPULSO around graph engineering.
Do not delete current code during Phase 0. Classify it, document risks, and
extract patterns only when future phases authorize implementation.

## Current Legacy Surface

The repository currently contains a sports editorial/video application with:

- Next.js dashboard and Route Handlers;
- filesystem JSON persistence;
- RSS source ingestion;
- ranking and compliance engines;
- editorial package generation;
- video production orchestration;
- FFmpeg/Remotion adapters;
- media QA and human approval records;
- deterministic tests.

## Classification

Reusable:

- TypeScript strict project setup;
- deterministic test runner style;
- compliance and ranking policy ideas;
- source ingestion policy documents;
- video evidence fixtures and operations docs.

Adaptable:

- explicit video state machine;
- revision-protected repository writes;
- provider-neutral video adapter boundaries;
- structured QA report pattern;
- artifact checksum and private storage concepts;
- human review and export records.

Deprecated:

- single-profile product framing;
- filesystem JSON as production persistence;
- seeded mock editorial data as operational truth;
- large dashboard component as long-term experience architecture.

Conflicting:

- workflow-specific video orchestration treated as a pipeline rather than a
  generic graph;
- legacy routes that allow non-video editorial writes without full graph event
  provenance;
- hidden state in client component flows;
- global lint debt that blocks a clean quality gate.

Unknown:

- deployment target;
- production database provider;
- auth and tenant model;
- queue/worker infrastructure;
- model provider policy;
- object storage provider.

## Migration Path

Phase 1:

- implement graph kernel independently from legacy business workflows;
- keep legacy video code untouched except for compatibility if needed;
- prove graph contracts with fake adapters and technical graphs only.

Phase 2:

- introduce durable persistence, event store, projections, observability, and
  cost accounting;
- decide PostgreSQL schema and migration tooling;
- map legacy JSON concepts into future relational structures.

Phase 3 and later:

- incorporate business workflows one vertical slice at a time;
- migrate or retire legacy editorial/video screens only after equivalent graph
  workflows exist;
- use adapters to bridge legacy UI to graph APIs during transition when
  practical.

## Rollback

Documentation-only Phase 0 changes can be reverted without data migration. Once
future phases add runtime or persistence changes, use forward-only migrations,
backups, and graph-version immutability.
