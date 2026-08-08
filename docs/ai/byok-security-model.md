# BYOK security model

## Trust boundary

The browser is a credential-entry surface, never the secret authority. The settings form holds a key only in the password input until one active submission finishes, clears that React state in `finally`, and never writes it to `localStorage`, `sessionStorage`, cookies, a URL, telemetry, or a graph event. API responses contain only masked metadata.

All credential operations are scoped by both `tenantId` and `userId`. A credential identifier from another scope resolves as unavailable and does not disclose whether it exists.

## Session-only storage

The server stores the secret in a process-local volatile map. PostgreSQL receives only provider, credential identifier, masked suffix, storage mode, verification status, and timestamps. Safe status distinguishes the durable record from current availability. Restarting the runtime loses the secret, reports availability as false, and subsequent resolution returns `SESSION_CREDENTIAL_EXPIRED`. Session-only mode is not durable and must be re-entered. A persisted verified flag alone never authorizes a live call.

## Encrypted-at-rest storage

`Aes256GcmCipher` uses Node's reviewed AES-256-GCM platform primitive with a fresh 96-bit IV for each write. Authentication additional data binds ciphertext to tenant, user, credential identifier, and provider. PostgreSQL stores ciphertext plus algorithm, IV, authentication tag, key identifier, and version; it never stores the master key.

Production requires:

- `MODEL_GATEWAY_MASTER_KEY_BASE64`: exactly 32 decoded bytes, supplied by the deployment secret manager;
- `MODEL_GATEWAY_MASTER_KEY_ID`: a non-secret rotation identifier;
- optionally, `MODEL_GATEWAY_PREVIOUS_MASTER_KEYS_JSON` during controlled rotation.

Production startup fails closed when the current key configuration is absent or invalid. Development and test may omit it only when encrypted storage is not used.

## Rotation contract

1. Generate a new 32-byte key outside the repository.
2. Move the current key descriptor into the previous-key set.
3. Make the new key current with a new key identifier.
4. Re-encrypt each scoped encrypted credential using `Aes256GcmCipher.rotate`; new ciphertext uses a new IV and the current key identifier.
5. Verify the credential through a synthetic provider probe.
6. Remove the previous key only after no row references its identifier and rollback retention is satisfied.

The previous-key set is decrypt-only; all new encryption uses the current key.

## Deletion contract

Deletion first removes the volatile entry and associated configuration, then overwrites the database credential row so ciphertext and encryption metadata are `NULL`, verification becomes `deleted`, and `deleted_at` is recorded. This preserves a non-secret audit tombstone while making key recovery impossible from the application database.

## Logging and errors

Gateway, vault, configuration, runtime, and API modules contain no console logging. Provider response bodies are not copied into errors. Authentication, rate-limit, timeout, unsupported-parameter, schema, and provider failures use fixed safe messages. Persisted execution metadata may include provider, model, protocol, run/node provenance, token totals, cost micros, latency, retry count, request identifier, and schema status; it excludes prompts, outputs, API keys, ciphertext, and authentication headers.

## Residual responsibilities

- Deployment operators must protect environment secrets and database backups.
- Provider retention and training policies remain external responsibilities; a successful technical probe is not a privacy certification.
- Live smoke commands accept only synthetic data and must be run deliberately.
- Lane A requires explicit cost acknowledgement and is invalidated when the
  credential, provider/model/endpoint, reasoning, pricing, budget, fallback, or
  probe-relevant configuration changes.
- Live execution audits exclude prompts, outputs, credential identifiers, and
  secrets. Context policy is recorded only as safe record counts.
- Key rotation should be rehearsed in an isolated environment before production use.
