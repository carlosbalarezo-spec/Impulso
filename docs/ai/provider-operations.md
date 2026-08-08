# BYOK model gateway and live validation operations

## Local Alpha startup

The normal `alpha:start` path applies all seven Profile Anamnesis migrations and starts the existing local service. Deterministic behavior remains available only when `PROFILE_ANAMNESIS_DETERMINISTIC_MODEL_DEMO=true`. A saved, enabled real configuration takes precedence; a real-provider failure never becomes deterministic output.

Open `http://127.0.0.1:3101`, expand **Proveedor de modelo**, submit a key once, save the exact provider/model policy, and run the connection test. Then acknowledge cost and run Lane A from the UI. Do not enter production credentials into a shared or recorded environment. `alpha:live:status`, `alpha:live:smoke`, and `alpha:live:report` call the local API and accept no secret parameter.

## Production prerequisites

- PostgreSQL migration `0004_p3_ai_001_model_gateway.sql` applied and validated.
- PostgreSQL migration `0005_p3_ai_002_live_validation.sql` applied and validated
  before enabling the local live-validation flag.
- PostgreSQL migration `0006_p3_ai_002_provider_diagnostics.sql` applied and
  validated before relying on structured-output failure classification.
- PostgreSQL migration `0007_p3_ai_002a_zero_cost_policy.sql` applied and
  validated before relying on paid activation or upstream routing provenance.
- `PROFILE_ANAMNESIS_MODE=production` and PostgreSQL composition.
- Environment-owned `MODEL_GATEWAY_MASTER_KEY_BASE64` and `MODEL_GATEWAY_MASTER_KEY_ID`.
- TLS and production authentication supplied by a separately authorized gate; P3-AI-001 does not add them.
- Provider legal, privacy, retention, residency, and spending approval outside the technical probe.

Production refuses to compose the model runtime without the encryption configuration even if an operator intends to use only session storage.

## Health and incident handling

- A failed probe disables eligibility; inspect only the safe error class.
- A `:free` model suffix is never pricing authority. Only current exact-model
  provider metadata may produce `VERIFIED_ZERO_COST`; `UNKNOWN` and `STALE`
  require a non-free state and cannot activate a paid fallback.
- Potentially paid execution requires an approval bound to provider, model,
  normalized reasoning, pricing fingerprint, and run budget. Any change
  invalidates it before provider transmission.
- OpenRouter defaults disable router fallback, require requested parameters,
  request `data_collection=deny`, and never claim ZDR without route evidence.
- A passed probe is necessary but not sufficient: Lane B also requires a current
  Lane A fingerprint and explicit relevant-context consent.
- A persisted probe may rehydrate a reconstructed runtime only after structural,
  expiry, tenant/user, provider/model, and endpoint validation. Capability
  evidence is scoped and must never be reused across tenants or users.
- `401/403` maps to authentication, `429` to rate limit, `408/504` to timeout, `400/422` to unsupported parameter, and other failures to a generic provider class.
- Structured output is classified separately as invalid JSON, schema violation,
  wrong response part, truncation, unsupported schema, obsolete parameter,
  missing output, or other. Do not replace these classes with a single
  "malformed JSON" incident label.
- Disable the provider to stop new model transmissions.
- Delete the credential to remove volatile secret and encrypted payload.
- Rotate the master key using the sequence in `byok-security-model.md` after suspected exposure.
- Do not paste keys, provider bodies, prompts, or interview answers into issue trackers or logs.

## Validation commands

```powershell
npm.cmd run test:model-gateway
npm.cmd run test:live-provider-validation
npm.cmd run lint:model-gateway
npm.cmd run lint:live-provider-validation
npm.cmd run scan:model-gateway-sensitive-logs
npm.cmd run validate:profile-anamnesis-migrations
npx.cmd tsc --noEmit --pretty false
npm.cmd run build
```

Live commands are optional and never part of the core suite. Absence or failure of a live credential must not fail normal CI.
