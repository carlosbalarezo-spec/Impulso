# P3-AI-001 requirement and test matrix

| Requirement | Implementation evidence | Automated evidence |
| --- | --- | --- |
| Provider-neutral contracts | `src/lib/model-gateway/types.ts` | TypeScript and gateway registry tests |
| Native/compatible boundaries | `registry.ts`, `adapters.ts` | protocol-shape and registration tests |
| Exact model/endpoint probe | `DefaultModelCapabilityProbe`, capability registry | failed/missing/expired/required capability tests |
| Normalized reasoning | `ReasoningPolicy`, settings UI | translation and minimum-enforcement tests |
| Graph node policy declarations | Graph Kernel `GraphModelPolicy`, Anamnesis policies | all model-node declarations test |
| Session-only secret | `ServerSecretVault` volatile map | masking, expiry, isolation, no-return tests |
| Encrypted secret | `Aes256GcmCipher`, migration 0004 | round-trip, wrong key, rotation, deletion tests |
| Production fail-closed | `readSecretKeyring`, server runtime | missing-production-key test |
| Settings UI/API | `model-settings-panel.tsx`, `/api/model-settings` | application/UI boundary, TypeScript, lint, sensitive scan, live local HTTP check |
| Explicit fallback | `ModelRoutingPolicy`, `validatedFallbackRoutes` | default-disabled and consent tests |
| Exact cost controls | integer-micros ledger and PostgreSQL repository | estimate, reconcile, warning, node/run hard-stop tests |
| Tenant/user limit extension | `TenantUserBudgetLimitContract` | compile-time contract; operator policy remains deployment-owned |
| Structured output | adapter schemas, Zod/domain validators, bounded repair | valid, malformed, schema, bounded-repair tests |
| Evidence boundary | subset and quoted-excerpt validation | unsupported evidence/assertion tests |
| Prompt-injection boundary | delimited untrusted envelope | adversarial provider/secret/tool tests |
| Review remains mandatory | existing compiled graph and ReviewTasks | graph authority test plus Phase 3 regressions |
| Anamnesis real execution | `ConfiguredAnamnesisCapabilities` | seven-capability scripted adapter integration test |
| Deterministic explicit mode | server composition flag | existing Anamnesis regressions; no-silent-fallback test |
| Private evaluation | `PrivateModelEvaluationHarness` | reproducibility, formulas, synthetic-only tests |
| Optional live smoke | `model_gateway_live_smoke.ts` | four credential-gated package commands; excluded from core suite |
| Sensitive-data exclusion | vault safe records, safe adapter errors, safe graph metadata | dedicated static sensitive-log scan |
| PostgreSQL persistence | migration 0004 and repository | migration validation plus 33-test real PostgreSQL lane with BYOK ciphertext/reconstruction/deletion |
| Existing regressions | unchanged Phase 1–3 and Alpha contracts | all documented lint/test/migration/build/smoke lanes |
| Phase 4 excluded | no editorial or radial changes | diff inspection and closure report |

`src/tests/model_gateway_tests.ts` is deterministic and credential-free. Live smoke status must be reported separately because an absent credential is expected and does not weaken the core result.
