# Private provider evaluation method

`PrivateModelEvaluationHarness` compares models by capability. Every fixture must be authorized. Non-synthetic fixtures additionally require an explicit action and an accepted provider-routing warning; the P3-AI-001 command set supplies synthetic data only. Normal tests use deterministic HTTP fakes and no credentials.

## Reproducibility

Each fixture has a stable identifier, capability, locale, prompt envelope, JSON schema, and allowed evidence identifiers. A run count from 1 through 10 is explicit. Results preserve provider/model and call metadata. Consistency uses a stable-key serialization of structured outputs.

## Metrics and formulas

| Metric | Formula |
| --- | --- |
| Question relevance | adaptive-question runs with non-empty `text` / adaptive-question runs |
| Evidence fidelity | supplied evidence references / all emitted evidence references; 1 when neither is expected nor emitted |
| Contradiction detection | contradiction runs with a non-empty contradiction list / contradiction runs |
| Unsupported assertion rate | references absent from the authorized fixture / all emitted references; 0 when none are emitted |
| Schema compliance | schema-valid completed runs / requested runs |
| Spanish writing quality | runs containing Spanish stop words or diacritics / completed runs; explicitly a heuristic |
| Consistency | outputs equal to the first output after stable key ordering / completed runs |
| Latency | arithmetic mean of completed run latency milliseconds |
| Retries | sum of attempts after each first attempt |
| Token use | sum of reported or reconciled total tokens |
| Estimated/reported cost | separate integer-micros sums when available |

There is no universal weighted score. Metrics remain separate because relevance, evidence fidelity, and contradiction detection serve different Anamnesis capabilities.

## Privacy boundary

Real Alpha answers are not benchmark input. Using non-synthetic interview content requires `authorized`, `explicitAction`, and `dataRoutingWarningAccepted` on a separate deliberate harness call outside these smoke commands. Captured private responses must not be committed.

## Optional live commands

```powershell
npm.cmd run smoke:model-gateway:provider
npm.cmd run smoke:model-gateway:model
npm.cmd run smoke:model-gateway:structured
npm.cmd run smoke:model-gateway:compare
```

Single-target commands read `MODEL_GATEWAY_SMOKE_PROVIDER`, `MODEL_GATEWAY_SMOKE_MODEL`, optional `MODEL_GATEWAY_SMOKE_ENDPOINT`, and `MODEL_GATEWAY_SMOKE_API_KEY`. Comparison reads descriptors from `MODEL_GATEWAY_COMPARISON_TARGETS_JSON`; each descriptor names a credential environment variable and never embeds its value. Output excludes keys and model response content.
