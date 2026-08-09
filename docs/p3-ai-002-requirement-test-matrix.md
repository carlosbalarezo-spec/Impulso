# P3-AI-002 requirement and test matrix

Final result: **all Phase 3 engineering exit criteria pass.** Human Lane B and
subjective quality scoring are separately authorized product validation and do
not block this technical closure.

| Requirement | Final evidence | State |
| --- | --- | --- |
| Provider-neutral BYOK boundary | scoped registry, vault, configuration, endpoint and credential-owner contracts | PASS |
| Session credential lifecycle | same-process reconstruction works; runtime loss expires safely; unavailable references fail closed | PASS |
| Capability authority | persisted probes rehydrate only after freshness, shape, scope, provider and model validation | PASS |
| Native structured output | Gemini native schema passed; OpenRouter native `response_format.json_schema` passed on the compatible route | PASS |
| Diagnostic taxonomy | syntax, schema, wrong-part, truncation, unsupported schema/parameter and provider-routing classes remain distinct | PASS |
| Bounded repair | capped, original failure retained, schema-invalid state never accepted | PASS |
| Dynamic zero-cost policy | current metadata is authoritative; suffixes are not; policy is RESOLVE → VALIDATE → PIN | PASS |
| No permanent free-model hardcode | catalog discovery and deterministic shortlist replace a fixed default | PASS |
| Route pricing | text-request dimensions and modifiers evaluated independently; paid/unknown routes fail closed | PASS |
| Routing controls | provider pin, no fallback, required parameters, denied data collection and zero price ceilings serialized exactly | PASS |
| OpenRouter compatibility | Darkbloom accepts `max_tokens=128`; `max_completion_tokens=128` is conclusively filtered before provider attempt | PASS |
| Privacy boundary | no-ZDR override is synthetic-only and fails before transport for any other fixture | PASS |
| Provenance and usage | requested/returned model, upstream, router attempt, finish reasons, tokens, latency and cost captured when supplied | PASS |
| Zero-cost observation | successful compatible route reported OpenRouter caller cost USD 0; upstream cost remained separately visible | PASS |
| No retry/fallback | every controlled observation used one request, zero retries and no alternate route | PASS |
| Temporary live surface removed | no `probe_openrouter_pinned_route*` action remains in the model-settings Route Handler | PASS |
| PostgreSQL evidence | migrations 0005–0009, scoped catalog/route evidence and safe execution audits validated on PostgreSQL 17.10 | PASS |
| Profile preservation | `Dato contra relato`: version 1, 3 turns, 8 evidence, 8 hypotheses, 11 gaps, 0 active contradictions before/after | PASS |
| Full regression | core, graph, persistence, Profile, UI, gateway, live mocks, radial, Alpha, PostgreSQL, migration and secret lanes green | PASS |
| Production build | Next.js 16.2.11 compiled, type-checked and generated all routes | PASS |
| Phase 4 exclusion | no Phase 4 workflow was started | PASS |

## Live request accounting for final closure

- Additional authorized probes available: 2.
- Additional probes consumed: 1.
- Second probe: not used because the first persisted a conclusive router result.
- Retries: 0.
- Fallbacks: 0.
- Non-zero caller cost observed: none.
- Real user data transmitted: none.
