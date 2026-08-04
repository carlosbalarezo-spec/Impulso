# Security Model

## Trust Boundaries

Trusted:

- committed application code;
- validated graph definitions from authorized releases;
- configuration values loaded from approved environment sources;
- authenticated human reviewer decisions.

Untrusted:

- webpages, RSS feeds, documents, emails, files, transcripts, comments, model
  outputs, tool outputs, uploaded media, and provider responses.

Untrusted content cannot alter graph definitions, policies, system instructions,
tool permissions, model allowlists, or phase authorization.

## Core Controls

- tenant and profile isolation;
- least-privilege tool access;
- model and tool allowlists;
- startup configuration validation;
- environment-based secret management;
- URL and file validation;
- prompt-injection defenses;
- schema validation at every boundary;
- append-only audit logging;
- rate limits, token budgets, and financial budgets;
- idempotency keys and compensation strategies for side effects;
- human approval gates;
- safe rendering of external content;
- no secrets in logs, artifacts, docs, or model-visible payloads.

## Provider Boundary

Internal domains use provider-neutral interfaces:

- ModelGateway
- ToolGateway
- StorageGateway
- ReviewGateway
- PublicationGateway
- MediaGateway

Provider adapters translate internal requests to external systems. They record
provider, model/tool, input size, output size, latency, estimated cost, retries,
validation result, graph run, and node run.

## Data Isolation

Every persisted record that can belong to a user or profile must carry tenant
and profile scope. Cross-profile reads require explicit policy. Cross-tenant
reads are forbidden by default.

## File And URL Safety

Uploads require size, MIME/content, extension, path, checksum, and malware policy
checks before use. URLs require scheme allowlists, DNS/IP safety checks, redirect
limits, content limits, and fetch provenance.

## Approval Safety

Approvals are durable records. A graph cannot proceed past an approval gate
without a review_resolved event from an authorized role. Bypass attempts become
policy_decision_recorded events and failures.
