# Model capability registry

Eligibility is specific to provider, exact model identifier, and normalized endpoint. Registration records declared capabilities and pricing state; a probe records observed structured-output behavior. A preset alone never makes a model eligible.

## Recorded fields

- structured JSON and exact schema compliance;
- reasoning-control support;
- context-window and maximum-output-token limits when known;
- tool support;
- streaming;
- text/image/audio/video/document modalities;
- temperature and seed support;
- token-usage and cost reporting;
- rate-limit-header behavior;
- provider-specific unsupported parameters;
- probe timestamp, expiry, latency, checks, and safe error class.

## Probe lifecycle

The connection test sends a minimal synthetic schema (`{"probe":"ok"}`), with tools disabled and no interview content. It validates endpoint resolution, authentication, provider envelope parsing, exact JSON round-trip, and token reporting. Native adapters also send their exact Economy reasoning control in that same request; rejecting it makes the tuple ineligible. A successful probe is valid for seven days in the current implementation. A changed provider, model, or endpoint invalidates the saved probe. Failed and expired probes are ineligible.

The probe intentionally does not claim that every declared optional feature was exercised. Positive runtime results are limited to features actually used by the synthetic call: text input/output, the requested output-token ceiling, schema compliance, token/cost reporting, and (for native adapters) the reasoning control. Tool use, streaming, extra modalities, temperature, seed, context size, and rate-limit headers remain false or unknown until a targeted probe exists. Onboarding must add that targeted evidence before a node requires a new optional capability.

## Eligibility algorithm

1. Require a registered provider and model.
2. Resolve an HTTPS endpoint; loopback HTTP is development-only.
3. Find a passed, unexpired probe for the exact tuple.
4. Check every node `minimumCapabilities` value.
5. Enforce the node's minimum reasoning level.
6. Reject before resolving or transmitting interview data if any condition fails.

The settings UI reports probe checks plus eligibility for each Anamnesis capability. Missing capabilities are displayed explicitly.
