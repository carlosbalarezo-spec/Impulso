# Provider and model onboarding

## Existing preset

1. Confirm the provider's current official API documentation and data-handling terms.
2. Choose the native or compatible preset in the settings panel.
3. Enter the exact model identifier. Model names are deliberately not inferred from marketing defaults.
4. For a custom compatible service, enter an HTTPS base endpoint without credentials, query parameters, or fragments. Loopback HTTP is accepted only for local development.
5. Store the credential as session-only or encrypted at rest.
6. Save configuration with reasoning level and per-run limit.
7. Run **Probar conexión**. Do not use the model until the exact endpoint/model probe passes.
8. Inspect each Anamnesis capability's eligibility and unknown-pricing warning.

## New provider preset

1. Add a unique `ModelProviderId` and a preset in `registry.ts`.
2. Use a native adapter only when authentication, envelope, schema output, or reasoning semantics materially differ. Otherwise reuse the shared compatible adapter.
3. Start with conservative capabilities. Never mark compatibility or optional parameters as validated from documentation alone.
4. Add deterministic HTTP-fake tests for request shape, authentication header, output envelope, malformed output, authentication, rate limit, timeout, unsupported parameter, provider failure, token reporting, and credential redaction.
5. Extend `ReasoningPolicy` only for verified parameters. Omit unsupported parameters.
6. Run a credential-gated synthetic probe against the exact model and endpoint.
7. Record pricing metadata only with source and effective date; otherwise keep `unknown`.
8. Update architecture, capability, security, operations, and test-matrix documentation.

## Compatible provider caution

“OpenAI-compatible” is an endpoint behavior to verify, not a provider-wide guarantee. Schema mode, token fields, error classes, reasoning parameters, and rate-limit headers can differ by model, region, account, or API version. A preset remains `requires_probe`, and failure keeps it ineligible.

## Removal

Disable the provider before maintenance, delete its credential through the server API, verify ciphertext has been nulled, remove obsolete preset support in a dedicated migration/release, and preserve only non-secret audit metadata required by retention policy.
