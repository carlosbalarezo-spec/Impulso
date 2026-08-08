# P3-AI-002 Gemini 3.5 Flash-Lite diagnostic

Status: Gemini Lane A passed on the single authorized post-fix provider request.
The historical failure remains preserved. P3-AI-002A local readiness is now
implemented separately, but its OpenRouter live validation, Lane B, and Phase 4
have not begun; P3-AI-002 is not complete.

## Current official contract reviewed on 2026-08-08

The repository uses the native Gemini `generateContent` REST surface at
`v1beta/models/{model}:generateContent`; it does not use a bundled Google SDK.
Google's current documentation says GenerateContent remains supported for the
current Gemini models.

For this surface, structured output is requested with both:

- `generationConfig.responseMimeType = "application/json"`
- `generationConfig.responseJsonSchema = <IMPULSO schema>`

The deprecated `responseSchema` field is not used. Markdown-fence stripping is
not present and is not a correctness mechanism.

Gemini's documented JSON Schema subset includes `$id`, `$defs`, `$ref`,
`$anchor`, `type`, `format`, `title`, `description`, string/number `enum`,
`items`, `prefixItems`, `minItems`, `maxItems`, `minimum`, `maximum`, `anyOf`,
`oneOf`, `properties`, `additionalProperties`, `required`, and
`propertyOrdering`. Every P3-AI-002 Anamnesis policy schema was checked locally
against that allowlist. No unsupported keyword is present. The adapter now
rejects an unsupported keyword before any provider transmission and records
failure class E (`unsupported_schema`).

For `gemini-3.5-flash-lite`, current Google guidance requires removing
`temperature`, `top_p`, and `top_k`; it also recommends `thinking_level` rather
than the legacy numeric thinking budget. The adapter sends none of those
sampling parameters, sends no unsupported `candidateCount`, and maps normalized
IMPULSO reasoning as follows:

| IMPULSO | Gemini `ThinkingLevel` |
| --- | --- |
| Economy | `MINIMAL` |
| Balanced | `MEDIUM` |
| Deep | `HIGH` |
| Maximum | `HIGH` |

## First genuine provider failure: historical evidence

The pre-fix Lane A event is retained as a failed real-provider execution:

- provider/model: Google Gemini / `gemini-3.5-flash-lite`
- normalized/effective reasoning: Deep / `HIGH`
- structured-output request: native JSON MIME plus JSON Schema
- configured maximum output: 128 tokens
- provider calls: 1; repair attempts: 0
- provider usage: 80 prompt, 118 thought, 6 candidate, 204 total tokens
- provider latency: 1,689 ms; total latency: 1,692 ms
- cost: unknown pricing state; provider cost not reported
- old application result: `malformed_output`
- private prompt/output/key: not persisted and not inspected

The old audit schema did not retain the provider finish reason, response part
types, response length, or HTTP status. That omission prevents falsely claiming
that `MAX_TOKENS` was directly captured for the historical response. The token
shape nevertheless isolates the defect: Deep thinking consumed 118 tokens and
only 6 candidate tokens were produced under a 128-token ceiling. The response
then failed JSON parsing. This is classified as D (`output_truncated`) by
historical inference, not as provider-captured metadata. The successful
post-fix observation below is recorded separately and does not rewrite it.

## Stopped confirmation attempt: no provider call

After the user re-entered the Session-only credential, both
`/api/model-settings` and `/api/alpha-live` reported the same verified,
available credential and the same current successful probe. The single
authorized `synthetic_smoke` command then returned HTTP 400 locally in under one
second. The execution report was unchanged: one historical gateway execution,
one historical provider call, and no new audit. Therefore this attempt sent no
request to Gemini and incurred no provider cost.

The exact local cause is a runtime-state hydration defect. The successful probe
is persisted in `ModelConfiguration.latestProbe`, but
`DefaultModelCapabilityRegistry` stores probes only in an instance-local map.
After route isolation/HMR, the `alpha-live` runtime created empty model and
probe maps. `LiveProviderValidationService.runSyntheticSmoke` called
`capabilities.requireEligible` before `DefaultModelGateway.execute` could run
its old partial hydration path. The HTTP error body was not retained, so no
exact error code is attributed to that stopped attempt; code inspection shows
that the first old guard encountered the absent model registration. The attempt
made no provider call.

The registry now rehydrates only a structurally valid, passed, unexpired
`latestProbe` whose tenant, user, provider, model, and endpoint all match the
active configuration. Eligibility keys include tenant and user. Configuration
existence alone is insufficient, and failed, expired, malformed, cross-scope,
cross-provider, cross-model, and cross-endpoint evidence fails closed.

Credential-free reconstruction and isolation regressions passed before the
provider call.

## Successful post-fix Lane A observation

The one authorized post-fix Gemini request succeeded separately from the
historical event:

- run: `live-smoke-5e3bd84a-63bb-4cc5-9105-fa4a4b8857af`
- HTTP/model: 200 / `gemini-3.5-flash-lite`
- normalized/effective reasoning: Deep / Deep; Gemini policy `HIGH`
- native structured output: `application/json` plus the exact JSON Schema
- maximum output: 512 tokens
- usage: 80 input, 262 thinking, 5 candidate, 347 total; cached input not
  reported
- candidate/part metadata: one candidate; one non-thought `text` part
- finish reason: `STOP`; response length: 15 characters; truncated: false
- schema: valid on the first response; no structured-output failure class
- provider calls: 1; repair attempts: 0; fallback: false
- latency: 2,141 ms
- runtime price state and provider-reported cost: unknown / not reported
- non-authoritative current list-price estimate: 692 USD micros
  (`$0.000692`), rounded from 80 input tokens at $0.30/M and 267 billed output
  tokens, including thinking, at $2.50/M
- private Profile data, prompt/output text, and credential values: not logged or
  persisted

The audit report now contains two distinct gateway executions and two provider
calls: the historical failure and this success. Including the two explicit
capability probes, four provider requests are known for the validation. No
additional probe was made for this confirmation.

The successful result confirms normal provider structured-output behavior at
the corrected bound. The historical event remains class D
(`output_truncated`) by inference because its old finish reason was never
captured. The primary defect was IMPULSO's 128-token Deep budget combined with
overly generic diagnostics; the stopped local attempt was a separate IMPULSO
runtime hydration defect.

## Changes made before the successful confirmation request

- Lane A remains synthetic, contains no Profile or `Dato contra relato` data,
  permits no fallback, and keeps `maxRepairAttempts = 0`.
- Lane A's output ceiling is 512 tokens so Deep thinking and the tiny JSON value
  share a realistic bounded allowance.
- Gemini output selection ignores thought parts and selects the first
  non-thought text part.
- Safe diagnostics now persist HTTP status, configured and provider model IDs,
  candidate count, output-part type labels, provider/content MIME types, finish
  reason, response character length, truncation state, token limit, actual
  provider-call count, repair count, and structured-output failure classes.
- Prompts, output text, interview content, credentials, and authorization
  headers remain excluded.
- Bounded repair preserves every original failure class and re-runs schema and
  domain validation; a later parse can never make schema-invalid state valid.

## Failure taxonomy

| Requested class | Safe IMPULSO class |
| --- | --- |
| A. Invalid JSON syntax | `syntactically_invalid_json` |
| B. Valid JSON, IMPULSO schema violation | `schema_violation` |
| C. Wrong field/part parsed | `wrong_response_part` |
| D. Output truncated | `output_truncated` |
| E. Unsupported Gemini schema | `unsupported_schema` |
| F. Obsolete Gemini parameter | `obsolete_request_parameter` |
| G. Other | `other` (with the safe provider/error class retained) |

An absent structured text output is separately named
`missing_structured_output` rather than being collapsed into invalid JSON.

## Official references

- <https://ai.google.dev/gemini-api/docs/latest-model>
- <https://ai.google.dev/gemini-api/docs/structured-output>
- <https://ai.google.dev/api/generate-content>
- <https://ai.google.dev/gemini-api/docs/thinking>
- <https://ai.google.dev/gemini-api/docs/pricing>
