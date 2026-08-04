# Observability

## Goals

Every graph run must expose current status, active nodes, completed nodes,
pending nodes, pending reviews, retries, failures, token consumption, estimated
model cost, external tool cost, latency by node, event timeline, checkpoints,
artifacts, provenance links, and policy decisions.

## Correlation

Correlation IDs must flow across:

- graph execution;
- node execution;
- model calls;
- tool calls;
- database activity;
- storage activity;
- review tasks;
- publication calls.

Causation IDs connect events to the event or command that caused them.

## Logging

Logs are structured JSON records. They include timestamp, level, message, graph
run ID, graph ID, graph version, node run ID when applicable, actor, causation
ID, correlation ID, tenant/profile scope, and safe error context.

Logs must not include secrets, raw private data, hidden prompts, unrestricted
credentials, or full external documents unless explicitly approved for secure
storage.

## Metrics

Core metrics:

- graph runs created, completed, failed, cancelled, and suspended;
- node latency and failure rate by node type and capability;
- retry count and retry success rate;
- budget warnings and budget exceeded counts;
- model/tool latency, token usage, estimated cost, and validation failures;
- review task age, resolution time, and decision distribution;
- checkpoint count and restore count;
- event projection lag;
- publication and QA outcomes.

## Tracing

Use OpenTelemetry-compatible traces. A graph run is the trace root. Node runs,
model calls, tool calls, storage writes, review creation, and publication calls
are spans.

## Dashboards

Phase 2 should expose operator dashboards for graph runs, timelines,
checkpoints, pending review tasks, failures, costs, and provenance. Phase 0 does
not build these screens.
