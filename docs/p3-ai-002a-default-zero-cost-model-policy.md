# P3-AI-002A default zero-cost model policy

Status: **local implementation and credential-free validation passed; OpenRouter
capability/pricing verification and Lane A remain open.** The configured model is
a **default free candidate**, not a validated default. P3-AI-002 remains open;
Lane B and Phase 4 have not begun.

## Preserved Gemini evidence

P3-AI-002A does not rewrite or merge the completed Gemini observation. The
successful Gemini Lane A remains: Google Gemini / `gemini-3.5-flash-lite`, Deep
to `HIGH`, 512-token output budget, HTTP 200, `STOP`, 80 input, 262 thinking, 5
candidate/output, 347 total tokens, schema-valid first response, no truncation,
no repair, no fallback, 2,141 ms, and one provider request. The historical
truncation inference remains a separate event. No Profile or `Dato contra
relato` mutation was made.

## Candidate and provider boundary

- Provider and credential owner: OpenRouter.
- User label: Microsoft MAI-DS-R1 (Free).
- Exact model slug: `microsoft/mai-ds-r1:free`.
- Protocol: the existing OpenAI-compatible adapter, with OpenRouter-specific
  request controls only where the API differs.
- Recommended normalized level for the controlled capability probe: Economy,
  translated to OpenRouter `reasoning.effort=low`.

The candidate is replaceable through `DefaultZeroCostModelPolicy`; Anamnesis
domain logic does not name OpenRouter or the candidate model.

## Pricing authority

The `:free` suffix has no authority. Before zero-cost eligibility, IMPULSO
fetches current metadata for the exact provider/model pair and requires every
effective text-request pricing dimension to parse as zero: prompt, completion,
request, internal reasoning, input-cache read, and input-cache write.

The persisted `pricing_json` records only safe public evidence: provider,
model, source, verification/expiry times, status, zero-cost eligibility,
supported parameters, context size, reachability/existence, and explicit ZDR
eligibility. Runtime states are `VERIFIED_ZERO_COST`, `PAID`, `UNKNOWN`, and
`STALE`. Expired, mismatched, missing, partial, malformed, or cross-model
evidence fails closed.

## Resolution and execution policy

The default policy independently evaluates:

- exact model existence and provider reachability;
- current zero-price verification;
- current scoped capability probe;
- structured-output and reasoning parameter support;
- minimum context compatibility;
- privacy requirements;
- disabled model/provider fallback and required-parameter routing.

An ineligible candidate returns “Modelo gratuito predeterminado no disponible
actualmente.” A paid route is never selected as its replacement.

Every non-zero, unknown, or stale execution requires an approval fingerprint
bound to provider, model, normalized reasoning, complete pricing evidence, and
per-run budget. Any change invalidates approval before provider transmission.
The existing fallback mechanism remains explicit; it cannot silently turn a
verified-zero default into an unapproved paid execution.

## OpenRouter request and privacy policy

OpenRouter chat requests use native `response_format.json_schema`,
`max_completion_tokens`, and `reasoning.effort`. They set:

- `provider.allow_fallbacks=false`;
- `provider.require_parameters=true`;
- `provider.data_collection="deny"`;
- `X-OpenRouter-Metadata: enabled`.

ZDR is not asserted by default. The policy models ZDR eligibility separately;
when ZDR is required, unknown or ineligible route metadata makes the candidate
unavailable rather than weakening privacy. Safe audits retain only allowlisted
upstream provider/routing scalars, never headers, prompts, output text,
interview content, or credentials.

Provider-reported OpenRouter `usage.cost` is converted to integer USD micros
without binary floating-point authority and reconciled ahead of local
estimates. Reasoning, candidate/output, cached input, and total token categories
remain distinct when supplied.

## Local evidence — 2026-08-08

- Model Gateway: 66 passed, 0 failed.
- P3-AI-002 live orchestration (mock providers): 11 passed, 0 failed.
- Graph Kernel: 97 passed, 0 failed.
- Graph persistence: 73 passed, 0 failed.
- Profile Anamnesis: 55 passed, 0 failed.
- Profile application/UI boundary: 6 passed, 0 failed.
- Identity radial: 61 passed, 0 failed.
- Alpha readiness: 13 passed, 0 failed.
- Legacy core: 31 passed, 0 failed.
- Real PostgreSQL 17.10 integration: 34 passed, 0 failed.
- TypeScript, scoped model/live lints, migration validation, sensitive-log
  scan, production build, and `git diff --check`: passed.

All OpenRouter tests use mocked metadata/chat responses and synthetic fixtures.
Provider requests made during P3-AI-002A implementation: **0 OpenRouter, 0
Gemini**.

## Controlled live boundary

After the user saves a Session-only OpenRouter credential through Alpha, the
next authorized sequence is one pricing/capability provision verification if
required, then exactly one inexpensive synthetic OpenRouter Lane A request.
There is no automatic retry, provider switch, Lane B start, or Phase 4 start.

## Official contract references reviewed

- <https://openrouter.ai/docs/guides/overview/models>
- <https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion>
- <https://openrouter.ai/docs/guides/routing/provider-selection>
- <https://openrouter.ai/docs/guides/features/zdr>
- <https://openrouter.ai/docs/cookbook/administration/usage-accounting>
- <https://openrouter.ai/docs/guides/best-practices/reasoning-tokens>
- <https://openrouter.ai/microsoft/mai-ds-r1%3Afree>
