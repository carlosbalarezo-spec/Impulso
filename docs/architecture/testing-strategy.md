# Testing Strategy

## Principles

- Core graph tests are deterministic.
- No core test requires a paid external API.
- Model and tool calls use fake adapters until real integrations are explicitly
  authorized.
- Tests prove contracts, failure paths, recovery paths, and auditability, not
  just happy paths.

## Phase 1 Graph Kernel Tests

Required graph-kernel coverage:

- graph-definition validation;
- invalid graphs;
- graph compilation;
- node registration;
- typed state transitions;
- invalid transitions;
- conditional routing;
- parallel branches;
- deterministic joins;
- retries;
- timeout handling;
- cancellation;
- failure propagation;
- checkpoint restoration;
- idempotency;
- human-review suspension;
- human-review resumption;
- model adapter failures;
- tool adapter failures;
- event ordering;
- event replay;
- tenant isolation;
- profile isolation;
- provenance completeness;
- unsupported factual claims;
- citation enforcement;
- budget enforcement.

## Test Layers

Unit tests:

- schema validation;
- reducers and state patches;
- event ordering;
- policy decisions;
- gateway input/output contracts.

Contract tests:

- graph definitions against schemas;
- node contracts against capability definitions;
- review task lifecycle;
- model/tool adapter interfaces.

Integration tests:

- graph executor with fake event store;
- checkpoint and resume;
- review suspension and resolution;
- fake model/tool failures and retries.

End-to-end tests:

- a sample technical graph that proves kernel behavior without implementing a
  real IMPULSO business workflow before authorization.

## Existing Baseline

The current repository has deterministic tests for ranking, compliance,
editorial packages, source audits, video domain, video orchestration, provider
boundaries, API auth, QA, and media. They are useful regression signals, but
they belong to the legacy/adaptable video product rather than the new graph
kernel.

On the current Windows host, FFmpeg and FFprobe are not on PATH, so media and
E2E video tests fail before assertions that require those executables.
