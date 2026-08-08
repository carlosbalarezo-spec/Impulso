# ADR-006: Provider-neutral BYOK model foundation

Status: accepted for P3-AI-001
Date: 2026-08-05

## Context

Profile Anamnesis needs real model execution without making the domain depend on one SDK, moving workflow authority into prompts, or placing user-owned credentials in the browser. Provider protocols share concepts but differ materially in authentication, envelopes, schema output, and reasoning controls.

## Decision

Use a provider-neutral gateway behind Anamnesis capabilities. Keep three native protocol adapters (OpenAI Responses, Anthropic Messages, and Gemini generateContent) and one rigorously tested OpenAI-compatible adapter used by explicitly probe-gated presets. Require an exact provider/model/endpoint capability probe before node eligibility.

Normalize user effort into Economy, Balanced, Deep, and Maximum; each graph model node declares its minimum. Preserve graph ownership of routing, mutation, budgets, review, and approval. Validate every output against an exact schema and domain evidence rules.

Use server-only BYOK storage with two explicit modes: volatile process memory, or AES-256-GCM ciphertext scoped with authenticated tenant/user/provider/credential data and an environment-owned master key. Default fallback to disabled and require explicit data-routing and cross-provider consent.

## Consequences

- Adding a model generally requires registration and a live synthetic probe, not domain changes.
- Native protocol divergence stays inside adapters.
- Compatible presets can remain unavailable when their exact model does not satisfy schema requirements.
- Session credentials disappear on runtime restart.
- Encrypted credentials require external master-key lifecycle operations.
- Unknown pricing remains visible and cannot be presented as a guaranteed cost.
- The evaluation harness reports capability-specific metrics without a synthetic universal score.

## Rejected alternatives

- Provider SDK imports in Profile Anamnesis: couples domain and protocol lifecycle.
- One “universal” duplicated adapter per provider: multiplies nearly identical stacks and inconsistent security.
- Browser-held long-lived keys: makes the browser secret authority.
- Silent deterministic fallback: hides provider failures and changes semantics.
- Prompt-selected graph routing or approval: violates graph and ReviewTask authority.
- Preset-as-proof compatibility: ignores model, region, and version variance.
