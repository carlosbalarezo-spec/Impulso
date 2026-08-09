# P3-AI-002A dynamic zero-cost model policy

Status: **closed as the P3-AI-002 zero-cost policy extension.** Request-shape
pricing semantics are corrected, Darkbloom is pinned, the synthetic
`max_tokens` compatibility path passed at caller cost USD 0, and the otherwise
identical `max_completion_tokens` request was conclusively filtered before the
provider. Human Lane B requires separate authorization. Phase 4 has not begun.

## Preserved provider evidence

The following live metadata observations are definitive and are not retried by
dynamic discovery:

- `microsoft/mai-ds-r1:free` -> `MODEL_TRULY_UNAVAILABLE`.
- `openai/gpt-oss-120b:free` -> `UNAVAILABLE`.

The successful Gemini Lane A remains a separate observation: Google Gemini /
`gemini-3.5-flash-lite`, Deep to `HIGH`, 512-token output budget, HTTP 200,
`STOP`, 80 input, 262 thinking, 5 candidate/output, 347 total tokens,
schema-valid first response, no truncation, no repair, no fallback, 2,141 ms,
and one provider request. The earlier truncation remains historical inference.

## RESOLVE -> VALIDATE -> PIN

The OpenRouter preset no longer contains a default model slug. The default-free
resolver now performs these distinct stages:

1. **DISCOVER**: fetch one current `/api/v1/models` catalog snapshot.
2. **FILTER**: normalize provider/model provenance and fail closed for paid,
   unknown-price, malformed, duplicate, non-text, insufficient-context, or
   execution-contract-incompatible records.
3. **SHORTLIST**: return at most five candidates using only technical facts and
   canonical model ID as the stable final tie-breaker.
4. **VALIDATE**: later validate one selected model and concrete endpoint/route.
5. **PIN**: later bind the validated provider/model/route to an Anamnesis run.
6. **PAUSE ON FAILURE**: a pinned model is never replaced silently.

No release-time model slug is an authority. Model names and `:free` suffixes do
not establish price or availability.

## Price and capability authority

Pricing now has two deliberately separate interpretations:

- `GLOBAL_PRICING_CLASSIFICATION` describes all model/endpoint pricing metadata
  known to IMPULSO. It does not certify that a model is universally free.
- `EXECUTION_COST_ELIGIBILITY` evaluates only the billable dimensions reachable
  by a concrete request shape on a concrete route.

The current synthetic Anamnesis request shape is text input/output, at most
4,096 input tokens and 512 output tokens, native structured output, Economy
reasoning enabled, no tools/web/image/audio, no explicit prompt caching, no
response caching, and the unchanged routing controls. Prompt, completion,
fixed request fees, separate reasoning pricing when exposed, implicit cache
pricing when reachable, and conditional overrides remain relevant. Unused
modalities are non-billable for this request shape; a missing relevant field
remains `UNKNOWN` unless an authoritative contract or endpoint fact makes it
unreachable. When no separate reasoning SKU is exposed, reasoning is included
in completion pricing and is not double-counted.

Catalog capability evidence is also limited to what the Models API advertises:

- text input and text output;
- minimum context of 16,384 tokens;
- native structured-output support through `response_format` or
  `structured_outputs`;
- a maximum-output control compatible with the OpenRouter execution contract;
- reasoning controls only for nodes that require them.

Reasoning is evaluated per node. A model without advertised reasoning controls
may remain compatible with a future extraction/classification node that does
not require them; it cannot satisfy a node whose policy does require them.
Catalog evidence never proves token reporting, schema round-trip behavior, or
route privacy.

## Model eligibility versus route eligibility

A catalog record may progress through `DISCOVERED_ZERO_COST` and
`CAPABILITY_CANDIDATE`, but all current shortlist entries remain
`ROUTE_VALIDATION_REQUIRED`. Catalog presence never means `VALIDATED`.

The execution policy remains unchanged:

- `allow_fallbacks=false`;
- `require_parameters=true`;
- `data_collection=deny`;
- no automatic paid selection;
- no automatic model/provider replacement.

ZDR or data-collection compatibility is not inferred when the catalog omits
route-specific evidence.

## Cache and freshness

Migration `0008_p3_ai_002a_dynamic_model_catalog` adds a PostgreSQL-backed,
tenant/user/provider-scoped cache of normalized public catalog evidence. It
stores `provider`, `source`, `fetchedAt`, `expiresAt`, HTTP status, schema
metadata when exposed, parsing counters, and normalized records. It never stores
credentials, headers, prompts, outputs, or interview content.

The Alpha freshness threshold is six hours. A stale snapshot may be displayed,
but cannot newly certify a zero-cost candidate. A fresh discovery atomically
replaces the prior scoped snapshot, so catalog changes do not require a source
release and do not leak across users or tenants.

## Credential-free local evidence

Validated before the live catalog request on 2026-08-08:

- Model Gateway: 78 passed, 0 failed.
- P3-AI-002 live orchestration with mock providers: 11 passed, 0 failed.
- Profile application/UI boundary: 6 passed, 0 failed.
- Alpha readiness: 13 passed, 0 failed.
- Real PostgreSQL 17.10 integration: 35 passed, 0 failed.
- TypeScript, scoped model/live/profile lints, migration manifest validation,
  sensitive-log scan, and `git diff --check`: passed.

Coverage includes catalog parsing, every zero/paid/missing/malformed pricing
case, structured output, context, reasoning present/absent, duplicates,
malformed records, empty catalogs, deterministic top-five ordering, stale
snapshots, suffix distrust, no paid auto-selection, no per-model HTTP fan-out,
catalog replacement, provenance, PostgreSQL reconstruction, and scope
isolation.

## Single live catalog observation

Observed at `2026-08-09T01:36:19.826Z` using exactly one public catalog request:

| Field | Observation |
| --- | --- |
| Logical/serialized path | `/models` / `/api/v1/models` |
| HTTP / content type | `200` / `application/json` |
| Latency | 130 ms |
| Records returned | 400 |
| Records accepted after safe ID normalization | 389 |
| Malformed records excluded | 11 |
| Duplicate IDs excluded | 0 |
| Fully verified zero-cost records | 0 |
| Paid records | 367 |
| Unknown-price records | 22 |
| Capability survivors | 0 |
| Shortlist | Empty |
| Response schema/version metadata | Not exposed |
| Provider requests in this discovery sequence | 1 |
| Incremental cost | USD 0 |

The request was unauthenticated because the official Models API is public; the
stored Session-only credential was neither resolved nor transmitted.

Seventeen records advertised zero prompt and completion prices, but every one
omitted request, internal-reasoning, cache-read, and cache-write pricing. Under
the preserved policy these remain `UNKNOWN`; IMPULSO does not infer that absent
dimensions are zero. Across the 389 normalized records, 340 advertised
structured output, 385 advertised maximum-output control, 380 had at least
16,384 context tokens, and 257 advertised reasoning. The catalog exposed no
usable route privacy/data-collection metadata. Since zero-cost filtering occurs
before capability filtering, none could enter the shortlist.

No per-model GET, endpoint lookup, capability probe, inference, Lane A, Lane B,
fallback, Gemini call, or provider retry occurred. No Profile data was sent or
modified. `Dato contra relato` remains eligible with active IdentityVersion 1,
3 interview turns, 8 evidence records, 8 hypotheses, 11 gaps, and 0 active
contradictions.

## Single request-shape endpoint observation

After the request-shape implementation and credential-free regressions passed,
the fresh persisted catalog was filtered locally. Six records satisfied zero
prompt/completion price, text I/O, at least 16,384 context, structured output,
maximum-output control, and Economy reasoning compatibility. Canonical model ID
ascending selected exactly one record:

- requested model: `google/gemma-4-26b-a4b-it:free`;
- canonical model: `google/gemma-4-26b-a4b-it-20260403`;
- catalog context/max output: 262,144 / 32,768 tokens;
- deterministic reason: `canonical_model_id_ascending`;
- provider requests used for selection: 0.

Exactly one authenticated metadata request was then made, with no retry:

| Field | Observation |
| --- | --- |
| Logical/serialized path | `/models/google/gemma-4-26b-a4b-it:free/endpoints` / `/api/v1/models/google/gemma-4-26b-a4b-it:free/endpoints` |
| HTTP / content type | `200` / `application/json` |
| Observed at / latency | `2026-08-09T02:02:08.648Z` / 367 ms |
| Endpoints | 2: Darkbloom, Google AI Studio |
| Route readiness | Both `READY` (provider status 0) |
| Prompt / completion | Explicitly zero on both routes |
| Reasoning | No separate SKU; included in completion under the OpenRouter reasoning-token contract |
| Cache | `supports_implicit_caching=false`; cache read/write non-billable for this request shape |
| Fixed request fee | Missing on both routes -> `UNKNOWN` |
| Other pricing metadata | `discount` exposed without an allowlisted billable interpretation -> `UNKNOWN` |
| Conditional overrides | None exposed |
| Capability | Both `ELIGIBLE` for context, output control, response format, and reasoning controls |
| Privacy/ZDR | Not exposed -> `UNKNOWN`; `data_collection=deny` was not inferred |
| Execution cost | Both `UNKNOWN_COST_FOR_ANAMNESIS_REQUEST` |
| Route validation candidates | 0 |
| Provider requests in this endpoint phase | 1 |
| Incremental cost | USD 0 |

No endpoint achieved `VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST`. This is not a
negative claim about the model's public free label: it is a fail-closed result
for this exact request shape because relevant route evidence was incomplete.
The allowlisted observation is persisted by migration
`0009_p3_ai_002a_request_shape_routes`, scoped by tenant, user, provider, model,
request shape, and timestamp. It contains no credential, header, prompt,
response body, or Profile content.

Pre-request local validation was green: Model Gateway 87/87, live-provider
mocks 11/11, Alpha readiness 13/13, real PostgreSQL 17.10 integration 36/36,
TypeScript, model-gateway lint, and migration manifest validation. No capability
probe, inference, Lane A, Lane B, Gemini request, retry, fallback, or Profile
mutation followed the endpoint GET.

## Corrected pricing semantics and pinned capability probe

The preceding endpoint observation is preserved as historical evidence of the
old interpretation. Under the recognized current OpenRouter PublicPricing
contract, `prompt` and `completion` are required, `request` is optional, and an
absent optional `request` field means `NO_DECLARED_CHARGE`; this meaning is not
generalized to another provider schema. `discount` is now a validated 0..1
price modifier rather than an independent SKU. A zero base price remains zero
after any valid discount.

At `2026-08-09T03:25:00.839Z`, the original persisted endpoint observation was
re-evaluated locally without a provider request:

| Route | Cost | Capability | Privacy metadata | Ready |
| --- | --- | --- | --- | --- |
| Darkbloom (`darkbloom`) | `VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST` | `ELIGIBLE` | `UNKNOWN` | `READY` |
| Google AI Studio (`google-ai-studio`) | `VERIFIED_ZERO_COST_FOR_ANAMNESIS_REQUEST` | `ELIGIBLE` | `UNKNOWN` | `READY` |

Provider-tag ascending selected and pinned `darkbloom`, endpoint
`Darkbloom | google/gemma-4-26b-a4b-it-20260403:free`. The request controls were
`only=["darkbloom"]`, `allow_fallbacks=false`, `require_parameters=true`,
`data_collection=deny`, `zdr=true`, and `max_price` prompt/completion/request
all zero. Unknown metadata privacy did not become eligible by inference;
privacy was delegated to mandatory request-time enforcement.

Credential-free validation before the live request was green: Model Gateway
95/95, live-provider mocks 11/11, Alpha readiness 13/13, real PostgreSQL 17.10
integration 36/36, migration manifest validation, TypeScript, scoped lint,
sensitive-log scan, and `git diff --check`.

Exactly one real structured capability probe was attempted at
`2026-08-09T03:25:14.048Z` with Economy translated to `reasoning.effort=low`,
128 maximum output tokens, synthetic non-Profile content, and no repair or
retry. OpenRouter returned HTTP 404 after 766 ms. No model response, actual
upstream route, finish reason, tokens, `usage.cost`, or upstream inference cost
was returned. The result is `FAILED`, structured output is unvalidated,
privacy/routing is `REJECTED_OR_FAILED`, fallback is false, and the actual route
cannot be audited. Because authoritative `usage.cost` is absent, real zero-cost
execution is not validated and incremental billed cost is unknown from provider
evidence. One provider request was made in this corrected-semantics sequence.
The second endpoint was not attempted.

The smallest next experiment, requiring separate authorization, is one
instrumented replay of the same pinned request after allowlisting OpenRouter's
safe error code/message from non-2xx bodies. That would distinguish a route/ZDR
eligibility rejection from a model/provider selection error without changing
model, provider, privacy controls, fallback, or request count policy.

## Single instrumented diagnostic replay

The adapter now allowlists non-2xx `error.code`, sanitized `error.message`,
`error_type`, `provider_code`, safe provider identity, content type,
`X-Generation-Id`, and the documented router metadata fields. Unknown error
metadata, arbitrary pipeline payloads, headers, credentials, prompts, Profile
content, and full response bodies are discarded. The existing request header
`X-OpenRouter-Metadata: enabled` was retained; request semantics were unchanged.

Local validation before the replay was green: Model Gateway 97/97,
live-provider mocks 11/11, real PostgreSQL 17.10 integration 36/36, TypeScript,
scoped lint, sensitive-log scan, and `git diff --check`.

Exactly one identical diagnostic capability probe was sent at
`2026-08-09T17:36:02.764Z`:

| Field | Observation |
| --- | --- |
| Requested model | `google/gemma-4-26b-a4b-it:free` |
| Pinned provider/endpoint | `darkbloom` / `Darkbloom \| google/gemma-4-26b-a4b-it-20260403:free` |
| Reasoning | Economy -> `effort=low` |
| HTTP / content type | `404` / `application/json` |
| Safe error | code `404`; `No endpoints found that can handle the requested parameters.` plus the provider-routing documentation URL |
| `error_type` / `provider_code` / provider name | Not supplied |
| Router strategy / attempt | `direct` / `0` |
| Router summary | `available=2` |
| Endpoint snapshot | Darkbloom and Google AI Studio exposed; both `selected=false` |
| Pipeline/filter detail | Not supplied |
| Darkbloom attempted | No |
| `X-Generation-Id` | Not supplied |
| Structured output / finish reason / tokens | No inference response; not supplied |
| `usage.cost` / upstream cost | Not supplied |
| Latency | 708 ms |
| Retry / fallback | 0 / false |

The definitive class for this request is `ROUTER_FILTERED_BEFORE_PROVIDER`:
`attempt=0` and no selected endpoint prove that the request did not reach
Darkbloom. The response does not identify which individual routing constraint
removed the endpoints, so IMPULSO does not guess among ZDR, data collection,
required parameters, zero max price, provider-only pinning, or another routing
condition. Cost is recorded as
`COST_NOT_REPORTED_NO_SUCCESSFUL_INFERENCE_OBSERVED`, not USD 0. This diagnostic
sequence made exactly one OpenRouter request. Google AI Studio was not tried.

## Zero-network serialized-request audit

At `2026-08-09T18:06:17.590Z`, IMPULSO reconstructed the capability probe
through the same pure serializer used by the live OpenAI-compatible adapter.
No credential was resolved and no provider request was made. The sanitized
request was:

```json
{
  "model": "google/gemma-4-26b-a4b-it:free",
  "messages": [
    { "role": "system", "content": "fixed synthetic instruction" },
    { "role": "user", "content": "delimited synthetic fixture only" }
  ],
  "response_format": {
    "type": "json_schema",
    "json_schema": {
      "name": "p3_ai_002a_pinned_zero_cost_probe_v1",
      "strict": true,
      "schema": {
        "type": "object",
        "additionalProperties": false,
        "required": ["probe"],
        "properties": { "probe": { "type": "string", "enum": ["ok"] } }
      }
    }
  },
  "stream": false,
  "max_completion_tokens": 128,
  "provider": {
    "only": ["darkbloom"],
    "allow_fallbacks": false,
    "require_parameters": true,
    "data_collection": "deny",
    "zdr": true,
    "max_price": { "prompt": 0, "completion": 0, "request": 0 }
  },
  "reasoning": { "effort": "low" }
}
```

Headers were JSON content type, redacted bearer authentication, and
`X-OpenRouter-Metadata: enabled`. No `temperature`, `top_p`, `seed`, `tools`,
or `stop` field was serialized.

`supported_parameters` was applied only to model-facing parameters:

| Requirement | Darkbloom | Google AI Studio | Local plausibility |
| --- | --- | --- | --- |
| `response_format` | `SUPPORTED` explicitly | `SUPPORTED` explicitly | `NOT_PLAUSIBLE` |
| `max_completion_tokens` | `UNKNOWN`: exact name absent; `max_tokens` advertised | Same | `HIGH` |
| `reasoning` | `SUPPORTED` explicitly | `SUPPORTED` explicitly | `LOW`; optional for this probe |
| `temperature`, `top_p`, `seed`, `tools`, `stop` | `NOT_APPLICABLE` | `NOT_APPLICABLE` | `NOT_PLAUSIBLE` |

The schema uses only object/properties/required/additionalProperties/string/enum
constructs already supported by the adapter contract. Endpoint metadata is
parameter-level rather than JSON-Schema-keyword-level, so it proves
`response_format` but not every nested keyword independently.

Router controls were audited separately. Their names, JSON types, and nesting
are correct. The Darkbloom `only` tag is present in persisted evidence;
prompt/completion zero-price guards match explicit zero prices. Privacy/ZDR
compatibility remains `UNKNOWN`, as does router treatment of
`max_price.request=0` against an absent optional request price. These controls
can filter routes by design, but are not judged using `supported_parameters`.

The strongest locally actionable candidate is the output-limit field name:
the adapter emits `max_completion_tokens`, while both routes advertise the
exact `max_tokens` name and neither advertises `max_completion_tokens`.
Normalization order before `require_parameters` is not proven, so this remains
a high-plausibility explanation rather than a confirmed root cause.

The one proposed future experiment changes only
`max_completion_tokens: 128` to `max_tokens: 128`. It preserves the numeric
budget, model, prompt, structured-output contract, reasoning, provider pin,
privacy, zero-price guards, provenance, and fallback policy. It was not
executed. Local regressions were green: Model Gateway 98/98, live mocks 11/11,
Alpha readiness 13/13, PostgreSQL 36/36, TypeScript, lint, sensitive-log scan,
and diff-check. Provider requests for this audit: 0.

## Scoped `max_tokens` compatibility experiment

The diagnostic override was implemented only for the authorized probe. Normal
OpenRouter serialization continues to emit the current
`max_completion_tokens` field. A body-equivalence regression proves that the
experimental request differed only by replacing
`max_completion_tokens: 128` with `max_tokens: 128`; prompt, schema, reasoning,
model, route, privacy, price, provenance, and fallback controls were identical.

Local validation before execution was green: Model Gateway 99/99,
live-provider mocks 11/11, real PostgreSQL 17.10 integration 36/36, TypeScript,
scoped lint, sensitive-log scan, and diff-check.

Exactly one request was sent at `2026-08-09T18:15:43.183Z`. OpenRouter returned
HTTP 404 after 1,005 ms with `strategy=direct`, `attempt=0`, `available=2`, and
both Darkbloom and Google AI Studio marked `selected=false`. Darkbloom was not
attempted and no inference occurred. The allowlisted error was code `404`:
`No endpoints found matching your data policy (Zero data retention).` No
`error_type`, provider code, provider name, generation ID, finish reason,
tokens, structured output, or usage accounting was returned.

The experiment is classified
`MAX_TOKEN_PARAMETER_NAME_NOT_SUFFICIENT_TO_EXPLAIN_FILTERING`. It does not
establish any general OpenRouter production contract for `max_tokens`; normal
serialization remains unchanged. The new response supplies direct evidence
that the enforced ZDR data policy filtered the routes before provider
execution. Cost remains
`COST_NOT_REPORTED_NO_SUCCESSFUL_INFERENCE_OBSERVED`, not USD 0. There was one
provider request, zero retries, zero fallback, and no second route or model.

## Prepared single-variable synthetic no-ZDR experiment

The next diagnostic is implemented as a probe-only serializer override. Relative
to the immediately preceding `max_tokens=128` request, it omits exactly
`provider.zdr`; the model, synthetic prompt and fixture, JSON Schema,
`reasoning.effort=low`, `only=["darkbloom"]`, `allow_fallbacks=false`,
`require_parameters=true`, `data_collection=deny`, and all three zero
`max_price` guards remain identical. Normal OpenRouter requests and the pinned
route evidence continue to require `zdr=true`. The new privacy status is scoped
explicitly to a synthetic fixture and cannot authorize human Anamnesis data.

Credential-free regression coverage proves the exact one-field body difference,
one request/no retry semantics, pinned Darkbloom provenance, native structured
output validation, authoritative usage-cost capture, and the dedicated
`ZDR_WAS_A_BLOCKING_ROUTING_CONSTRAINT` result when routing reaches Darkbloom.
Validation is green: Model Gateway 101/101, live-provider mocks 11/11, Alpha
readiness 13/13, real PostgreSQL 17.10 integration 36/36, migration validation,
TypeScript, scoped lint, sensitive-log scan, and diff-check.

No real request has yet been sent for this experiment. The Alpha web process had
stopped before execution; after a normal restart, the persisted credential was
correctly reported as `Session only` and unavailable, and the safe configuration
view still showed the historical `microsoft/mai-ds-r1:free` model. IMPULSO
therefore stopped before credential resolution or provider transmission. The
OpenRouter request count and incremental cost for this prepared experiment are
both zero. Execution remains pending a same-process Session-only credential and
safe configuration preflight; no metadata GET, catalog refresh, endpoint GET,
inference, retry, fallback, Gemini call, Lane A, or Lane B occurred.

## Expired Session-only configuration reference fix

The contradictory save state was reproduced locally without provider traffic.
The persisted credential record predated the active runtime, while the model
configuration had been updated later in that same stable process. With an empty
API-key field, the client skipped `save_credential`, reused the old credential
identifier, and the server accepted it because it checked existence/provider but
not runtime availability.

`save_configuration` now fails closed with `SESSION_CREDENTIAL_EXPIRED` when a
Session-only credential exists but is unavailable. Missing, deleted, and
cross-scope credentials remain indistinguishable as `CREDENTIAL_UNAVAILABLE`;
provider mismatch remains explicit; and a valid encrypted-at-rest credential
continues to pass its availability contract. No secret is rehydrated from
PostgreSQL.

The client no longer treats an expired Session-only record as reusable when the
key field is empty, asks for re-entry, and gates the green success banner on the
returned credential being available. After a valid save it publishes a local
state-update event so the compact identity-surface chip reloads the same
authoritative provider/model projection instead of retaining a historical active
model display.

Credential-free regressions are green: Model Gateway 107/107, live-provider
mocks 11/11, application/UI boundary 9/9, Alpha readiness 13/13, real PostgreSQL
17.10 integration 36/36, TypeScript, both scoped lint lanes, migration
validation, both sensitive-data scans, diff-check, and the Next.js 16.2.11
production build. Provider requests and incremental provider cost for this fix
are zero.

## Single-variable synthetic no-ZDR observation

After the user restored a same-process Session-only credential, the safe
preflight projected OpenRouter, `google/gemma-4-26b-a4b-it:free`, Economy,
credential available, configuration enabled, and fallback disabled. Exactly one
authorized request was then sent at `2026-08-09T20:56:55.942Z`.

Relative to the preceding ZDR-filtered request, the only semantic change was
omitting `provider.zdr`. The temporary diagnostic `max_tokens=128` field,
synthetic fixture, exact JSON Schema, `reasoning.effort=low`,
`only=["darkbloom"]`, `allow_fallbacks=false`, `require_parameters=true`,
`data_collection=deny`, and zero prompt/completion/request price guards were
unchanged.

OpenRouter returned HTTP 200 after 2,146 ms. Router metadata reported
`strategy=direct`, `attempt=1`, `available=1`, and selected Darkbloom. Requested
and returned model were both `google/gemma-4-26b-a4b-it:free`; the pinned
endpoint was
`Darkbloom | google/gemma-4-26b-a4b-it-20260403:free`. Finish and native finish
reasons were both `stop`. The first response satisfied the exact structured
schema with no repair or retry.

Usage accounting reported 195 input, 6 output, 0 reasoning, 0 cached, and 201
total tokens. Authoritative OpenRouter `usage.cost` was USD 0, while the
separately reported upstream inference cost was USD 0.00000684. The observed
execution is therefore `VERIFIED_ZERO_COST_SYNTHETIC_EXECUTION` for the caller,
without claiming that upstream computation had no cost.

The routing conclusion is `ZDR_WAS_A_BLOCKING_ROUTING_CONSTRAINT`: removing ZDR
allowed the request to progress from the prior `attempt=0` rejection to a
Darkbloom-selected `attempt=1` successful inference. This conclusion is scoped
to the synthetic fixture. Human Anamnesis privacy policy remains unresolved;
the observation does not authorize sending Profile or interview data without
ZDR. This sequence made exactly one OpenRouter request, zero retries, zero
fallbacks, and no Gemini, metadata, catalog, Lane A, or Lane B request.

## Official contract references

- <https://openrouter.ai/docs/api-reference/list-available-models>
- <https://openrouter.ai/docs/guides/overview/models>
- <https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion>
- <https://openrouter.ai/docs/guides/routing/provider-selection>
- <https://openrouter.ai/docs/guides/features/zdr>
- <https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model>
- <https://openrouter.ai/docs/guides/best-practices/reasoning-tokens>
- <https://openrouter.ai/docs/guides/best-practices/prompt-caching>

## Final `max_completion_tokens` observation and operational contract

After a safe same-runtime preflight, one final authorized synthetic request was
started at `2026-08-09T23:03:34.109Z` with the same Gemma model, pinned
Darkbloom route, JSON Schema, Economy reasoning, denied data collection,
required parameters, zero maximum prices, no ZDR field, disabled fallback, and
zero retries. The only change from the successful observation above was
`max_tokens=128` → `max_completion_tokens=128`.

The local client lost its HTTP response, but the Route Handler completed and
persisted the sanitized provider result. OpenRouter returned HTTP 404 after
811 ms with router `attempt=0`; Darkbloom was neither selected nor attempted.
No model, finish reason, tokens, inference usage, or cost was returned. The safe
error was `No endpoints found that can handle the requested parameters.`

Combined with the immediately comparable HTTP 200 `max_tokens` observation,
this conclusively establishes the current pinned-route contract:

- use `max_tokens=128` for this exact Darkbloom synthetic compatibility path;
- do not generalize the field override to other OpenRouter routes;
- retain `max_completion_tokens` as the normal adapter default;
- omit ZDR only for the exact non-private synthetic fixture;
- keep human Profile data blocked on this route;
- never retry or switch a pinned model silently.

Only one of the two final authorized probes was consumed. The second was not
needed. The temporary `probe_openrouter_pinned_route*` actions were then removed
from the model-settings Route Handler, and a regression proves that no-ZDR
serialization outside the exact fixture fails with `MODEL_SECURITY` before any
transport.
