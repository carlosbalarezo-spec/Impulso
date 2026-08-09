# P3-AI-002 closure report

Status: **CLOSED — technical live-provider validation concluded with sanitized
provider evidence. Phase 4 has not begun.**

## Scope decision

The final Phase 3 authorization closes P3-AI-002 with synthetic provider
evidence only. A human interview, Lane B, and subjective quality scoring are
product-validation follow-ups, not Phase 3 engineering exit criteria. They
remain prohibited from using real Profile data without a separately approved
privacy route. This supersedes the earlier report language that treated those
human activities as blocking technical closure.

## Live evidence

### Gemini reference observation

The historical Gemini Lane A remains valid evidence: native Structured Outputs
passed on `gemini-3.5-flash-lite`, normalized reasoning Deep mapped to Gemini
HIGH, the first response was schema-valid, no repair or retry occurred, and the
provider reported 80 input, 5 candidate, 262 thinking, and 347 total tokens.
Latency was 2,141 ms. The earlier malformed-JSON event remains classified as a
historical truncation inference rather than direct finish-reason evidence.

### OpenRouter / Darkbloom conclusion

The pinned synthetic route used OpenRouter,
`google/gemma-4-26b-a4b-it:free`, Darkbloom, Economy, native JSON Schema,
`data_collection=deny`, `require_parameters=true`, prompt/completion/request
maximum prices of zero, disabled fallback, and zero retries. No Profile or
interview content was transmitted.

Two single-variable observations establish the route contract:

| Observation | Result |
| --- | --- |
| `max_tokens=128`, no `provider.zdr` | `2026-08-09T20:56:55.942Z`; HTTP 200; Darkbloom selected at router attempt 1; requested and returned model matched; schema valid on the first response; finish/native finish `stop`; 195 input, 6 output, 0 reasoning, 0 cached, 201 total tokens; OpenRouter `usage.cost=0`; upstream inference cost USD 0.00000684; 2,146 ms; no retry or fallback. |
| `max_completion_tokens=128`, no `provider.zdr` | `2026-08-09T23:03:34.109Z`; HTTP 404 persisted despite the local client losing its response; router attempt 0; Darkbloom not selected or attempted; no inference, finish reason, tokens, or usage/cost response; 811 ms; one provider request; no retry or fallback. |

The controlled A/B result is conclusive for the pinned Darkbloom endpoint:
`max_completion_tokens` is not accepted by the current route, while the exact
same synthetic request succeeds with the endpoint-advertised `max_tokens`.
The operational compatibility contract is therefore `max_tokens=128` for this
specific pinned synthetic route. It is not generalized to other OpenRouter
models or endpoints.

Omitting ZDR remains restricted to the exact synthetic fixture. The adapter now
throws `MODEL_SECURITY` before transport for any no-ZDR compatibility request
outside that fixture. Human Anamnesis data remains ineligible for this route.

The final closure sequence consumed one of the two authorized additional live
probes. The second probe was not used. The failed router-stage request reported
no cost; no non-zero caller cost was observed.

## Production surface

The temporary OpenRouter inference actions were removed from
`/api/model-settings`. The serializer and service regressions remain available
for credential-free testing, but the diagnostic live actions are not exposed by
the production Route Handler. `/api/alpha-live` retains its existing explicit,
local-Alpha-only live-validation gate.

## Preservation

Before and after migration validation, PostgreSQL restart smoke, and normal
Alpha restart, `Dato contra relato` remained visible and unchanged:

- approved active IdentityVersion: version 1;
- interview turns: 3;
- evidence records: 8;
- hypotheses: 8;
- gaps: 11;
- active contradictions: 0.

## Final validation

- Core regression: 31/31.
- Graph Kernel: 97/97.
- Graph persistence: 73/73.
- Profile Anamnesis: 55/55.
- App/UI boundary: 10/10.
- Model Gateway: 109/109.
- Live-provider mocks: 11/11.
- Identity radial: 61/61.
- Alpha readiness: 13/13.
- PostgreSQL 17.10 integration: 36/36.
- Alpha restart smoke: 6/6.
- Migration apply/validate: 0001–0009 passed with recorded checksums.
- Global ESLint, TypeScript, sensitive-data scans, production build, and
  `git diff --check`: passed.

## Residual boundary

OpenRouter free-model and endpoint availability remain volatile. A pinned route
must pause rather than switch silently. The successful no-ZDR route is synthetic
only and does not authorize private human data. Session-only credentials expire
with their runtime. These are explicit operating constraints, not hidden
closure failures.
