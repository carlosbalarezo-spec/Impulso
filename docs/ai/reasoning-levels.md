# Normalized reasoning levels

The user-facing policy has four provider-neutral levels: `Economy`, `Balanced`, `Deep`, and `Maximum`. Provider-specific knobs are not the primary UI. A preference can raise effort but cannot lower a node below its minimum.

## Translation

| Level | OpenAI/Doubao effort | Anthropic thinking budget | Gemini thinking level |
| --- | --- | --- | --- |
| Economy | `low` | 1,024 tokens | `MINIMAL` |
| Balanced | `medium` | 4,096 tokens | `LOW` |
| Deep | `high` | 8,192 tokens | `HIGH` |
| Maximum | `high` | 16,384 tokens | `HIGH` |

The translation is sent only when the validated capability record says the exact model supports reasoning controls. The native connection probe sends the provider's Economy control together with the exact structured schema; a rejection makes that tuple ineligible. Compatible providers otherwise receive no invented reasoning parameter. Provider-specific support must be established by onboarding/probe evidence; unsupported parameters are recorded and omitted.

Anthropic requires its thinking budget to remain below `max_tokens`. The adapter therefore caps the translated thinking budget at the node output-token limit minus one while preserving the graph's hard token ceiling. A higher user preference never expands that ceiling.

## Anamnesis node policy

| Capability | Minimum | Node limit (integer micros) | Output-token cap | Timeout | Repair attempts | Fallback |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Adaptive question | Balanced | 80,000 | 1,200 | 20 s | 1 | disabled |
| Answer interpretation | Balanced | 100,000 | 1,800 | 25 s | 1 | disabled |
| Hypothesis update | Deep | 140,000 | 2,400 | 30 s | 1 | disabled |
| Gap detection | Balanced | 90,000 | 1,600 | 20 s | 1 | disabled |
| Contradiction detection | Deep | 120,000 | 2,000 | 25 s | 1 | disabled |
| Identity synthesis | Deep | 250,000 | 5,000 | 45 s | 1 | disabled |
| Identity revision | Deep | 220,000 | 5,000 | 45 s | 1 | disabled |

Graph node definitions also carry the Graph Kernel retry, timeout, budget, and structured-output identifiers. Root graph budgets remain an independent final authority.

## Cost interaction

Reasoning levels are policy choices, not price promises. When current pricing metadata exists, preflight estimates use integer micros and provider-reported usage is reconciled after the call. Unknown or stale pricing remains explicitly labelled. Node and run hard limits cannot be relaxed by selecting a higher reasoning level.
