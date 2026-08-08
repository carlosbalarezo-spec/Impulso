# P3-AI-001 closure report

## Gate

P3-AI-001 implements a BYOK multi-provider model gateway for the already authorized Profile Anamnesis workflow. Phase 4, editorial navigation, source discovery, scripts, video, publishing, analytics, learning, production authentication, and public deployment remain excluded.

## Verified baseline

- Baseline branch at inspection: `codex/alpha-0.1-identity-readiness`.
- Baseline commit: `d4b2f9de0e108ea65bcb89d76ddf9ddda07f2f83`.
- P3-OG-001 ancestor: `5df6093`.
- Tracked tree was clean before implementation.
- Protected pre-existing untracked artifacts left untouched: `data/media/`, `lanzar_impulso.bat`, and `public/`.
- Work branch: `codex/byok-model-gateway-p3-ai-001`.

Before code changes, the Graph Kernel (97), persistence (73), Profile Anamnesis (55), application boundary (6), PostgreSQL (28), Alpha readiness (12), and Alpha smoke (6) lanes passed with their lint, migration, sensitive scan, typecheck, build, and diff checks.

## Delivered

- Stable provider-neutral contracts, registries, routing and reasoning policies.
- Native OpenAI Responses, Anthropic Messages, and Gemini generateContent adapters.
- Shared compatible adapter with probe-gated presets for Kimi, DeepSeek, Qwen, GLM, MiniMax, Doubao, and custom endpoints.
- Session-only server memory and tenant/user-scoped AES-256-GCM encrypted storage with rotation/deletion contracts.
- Settings API/UI for credential, provider, endpoint, model, reasoning, run budget, probe, capability eligibility, explicit fallback, disable, and deletion.
- Real-model Anamnesis capabilities for questions, interpretation, hypotheses, gaps, contradictions, synthesis, and revision.
- Schema/evidence validation, safe bounded repair, provenance and usage metadata, exact integer-micros accounting, and hard limits.
- Synthetic-only private evaluation harness and optional credential-gated live commands.
- PostgreSQL migration 0004, deterministic/adversarial tests, security scan, documentation, and ADR.

## Security disposition

No real credential was provided or used during implementation. Core tests use in-process deterministic HTTP fakes. API responses return masked records only; no key is stored in browser persistence, graph events, logs, telemetry, URLs, or Git. Production composition requires environment-owned encryption configuration.

## Validation disposition

Final validation on the work branch produced:

- Graph Kernel: 97 passed; persistence: 73 passed; Profile Anamnesis: 55 passed; application/UI boundary: 6 passed.
- Model Gateway: 48 passed, including exact native reasoning probe, node-level fallback veto, explicit fallback authorization, additional-cost preflight, encryption, routing, adapters, schema repair, evidence, cost, evaluation, and adversarial boundaries.
- Real PostgreSQL 17.10: 33 passed on a fresh isolated schema, including ciphertext persistence, runtime reconstruction, tenant/user isolation, exact cost state, and ciphertext deletion.
- Alpha readiness: 12 passed; real PostgreSQL restart smoke: 6 passed.
- Core suite: 31 passed; six configured source feeds passed their empirical availability audit.
- Focused lint scopes, TypeScript, migration validators, sensitive-log scans, production build, and `git diff --check` passed.
- The running Alpha page returned HTTP 200, exposed the provider surface, reported PostgreSQL healthy with four matching migrations, returned all ten provider presets, and contained zero credential/configuration rows.

The Codex in-app visual controller could not initialize because its local kernel-assets path was unavailable. Live application HTTP checks and the automated application/UI boundary completed; no unsupported browser-automation substitute was used. Optional live-provider smoke commands were not run without an explicitly supplied credential. The exact commit and post-commit Git status are reported in the task handoff.

## Boundary

The circular Identity UI remains separately authorized. This gate adds only the provider-settings and model-status surface to the existing Alpha interface. Phase 4 has not begun.
