# BYOK model gateway operations

## Local Alpha startup

The normal `alpha:start` path applies the fourth Profile Anamnesis migration and starts the existing local service. Deterministic behavior remains available only when `PROFILE_ANAMNESIS_DETERMINISTIC_MODEL_DEMO=true`. A saved, enabled real configuration takes precedence; a real-provider failure never becomes deterministic output.

Open `http://127.0.0.1:3101`, expand **Proveedor de modelo**, submit a key once, save the exact provider/model policy, and run the connection test. Do not enter production credentials into a shared or recorded environment.

## Production prerequisites

- PostgreSQL migration `0004_p3_ai_001_model_gateway.sql` applied and validated.
- `PROFILE_ANAMNESIS_MODE=production` and PostgreSQL composition.
- Environment-owned `MODEL_GATEWAY_MASTER_KEY_BASE64` and `MODEL_GATEWAY_MASTER_KEY_ID`.
- TLS and production authentication supplied by a separately authorized gate; P3-AI-001 does not add them.
- Provider legal, privacy, retention, residency, and spending approval outside the technical probe.

Production refuses to compose the model runtime without the encryption configuration even if an operator intends to use only session storage.

## Health and incident handling

- A failed probe disables eligibility; inspect only the safe error class.
- `401/403` maps to authentication, `429` to rate limit, `408/504` to timeout, `400/422` to unsupported parameter, and other failures to a generic provider class.
- Disable the provider to stop new model transmissions.
- Delete the credential to remove volatile secret and encrypted payload.
- Rotate the master key using the sequence in `byok-security-model.md` after suspected exposure.
- Do not paste keys, provider bodies, prompts, or interview answers into issue trackers or logs.

## Validation commands

```powershell
npm.cmd run test:model-gateway
npm.cmd run lint:model-gateway
npm.cmd run scan:model-gateway-sensitive-logs
npm.cmd run validate:profile-anamnesis-migrations
npx.cmd tsc --noEmit --pretty false
npm.cmd run build
```

Live commands are optional and never part of the core suite. Absence or failure of a live credential must not fail normal CI.
