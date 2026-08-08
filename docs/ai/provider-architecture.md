# P3-AI-001 provider architecture

P3-AI-001 adds a provider-neutral BYOK boundary to Profile Anamnesis. It does not change the workflow authority: the compiled graph still owns transitions, state mutation, retries, budgets, suspension, `ReviewTask`, and approval. A model can return only the structured proposal authorized by the current model node.

## Dependency boundary

`src/lib/model-gateway/types.ts` defines the stable contracts: `ModelGateway`, `ModelProviderRegistry`, `ModelProviderAdapter`, `ModelCapabilityRegistry`, `ModelCapabilityProbe`, `ModelConfigurationService`, `ModelRoutingPolicy`, `ReasoningPolicy`, `SecretVault`, and `ModelEvaluationHarness`. Profile Anamnesis consumes `AnamnesisCapabilitySet`; it does not import a provider SDK.

The execution path is:

1. the graph selects a typed Anamnesis node;
2. the node policy states schema, capability, minimum reasoning, timeout, repair bound, fallback boundary, and cost limit;
3. the configuration service resolves the tenant/user-scoped provider, model, endpoint, and credential identifier;
4. the capability registry requires a current successful endpoint-and-model probe;
5. the gateway enforces reasoning and budget policy, resolves the key server-side, and calls one protocol adapter;
6. the node validator rejects malformed output, unknown evidence, or unsupported assertions;
7. only the graph handler persists the accepted domain record and safe execution metadata.

## Protocol boundaries

| Provider preset | Protocol boundary | Adapter |
| --- | --- | --- |
| OpenAI | Responses API | native `OpenAIResponsesAdapter` |
| Anthropic Claude | Messages API | native `AnthropicMessagesAdapter` |
| Google Gemini | `generateContent` | native `GoogleGenerateContentAdapter` |
| Moonshot AI / Kimi | configurable OpenAI-compatible endpoint | shared compatible adapter |
| DeepSeek | configurable OpenAI-compatible endpoint | shared compatible adapter |
| Alibaba Qwen | configurable OpenAI-compatible endpoint | shared compatible adapter |
| Zhipu AI / GLM | configurable OpenAI-compatible endpoint | shared compatible adapter |
| MiniMax | configurable OpenAI-compatible endpoint | shared compatible adapter |
| ByteDance Doubao | configurable OpenAI-compatible endpoint | shared compatible adapter |
| Custom endpoint | user-supplied HTTPS OpenAI-compatible endpoint | shared compatible adapter |

Presets are configuration hints, not proof of compatibility. Every exact provider/model/endpoint tuple must complete the synthetic structured-output probe before it is eligible. The official protocol references are [OpenAI Responses](https://platform.openai.com/docs/api-reference/responses), [Anthropic Messages](https://docs.anthropic.com/en/api/messages), [Gemini generateContent](https://ai.google.dev/api/generate-content), [Moonshot](https://platform.moonshot.ai/docs), [DeepSeek](https://api-docs.deepseek.com/), [Qwen compatible mode](https://help.aliyun.com/en/model-studio/compatibility-of-openai-with-dashscope), [GLM migration](https://docs.bigmodel.cn/cn/guide/platform/model-migration), [MiniMax](https://platform.minimax.io/docs/token-plan/other-tools), and [Doubao](https://www.volcengine.com/docs/82379/1795150).

## Authority boundaries

- Provider output cannot name the next edge or mutate graph state.
- Interview answers live only inside `<untrusted_interview_data>` and never become system instructions.
- No Anamnesis model node authorizes tools.
- Evidence identifiers must be a subset of records supplied to that call.
- Model inference remains labelled as hypothesis or inference until human review.
- Identity approval remains a deterministic graph action after a durable `ReviewTask`.
- A failed real provider is not caught and replaced with deterministic output.

Deterministic capabilities remain available only for unit tests, offline development, regression fixtures, and explicit demo mode.

## P3-AI-002 live eligibility and audit boundary

P3-AI-002 retains this architecture and adds two gates after connection probe:
a no-private-data synthetic live smoke tied to the current configuration
fingerprint, then explicit user consent for the minimum relevant Lane B
context. Required live capabilities include structured JSON, schema compliance,
reasoning controls, context compatibility, and token-usage reporting. Missing or
stale evidence fails closed.

Every real invocation records a safe PostgreSQL execution audit: provider/model/
protocol, run/node provenance, requested and effective reasoning policy,
context-record counts, attempts and validation failures, token categories,
integer-micros costs, timing stages, runtime instance, status, and safe request
identifier. The audit deliberately has no prompt, output, credential identifier,
secret, or header column. Accepted output still enters the domain only through
the node validator and graph handler.

Cross-provider fallback is disabled for live validation. Optional comparison is
not automatically executed and may not replay a human interview without new,
explicit routing consent.
