# Alpha 0.2 Identity Radial Experience

Alpha 0.2 recomposes the preserved Profile Anamnesis data as a circular
Identity navigation instrument. It remains a local PostgreSQL pilot and does
not authorize Phase 4.

## Entry point

- URL: `http://127.0.0.1:3101`
- Start: `npm run alpha:start`
- Status: `npm run alpha:status`
- Stop while preserving data: `npm run alpha:stop`
- Reset remains explicit and confirmation-gated; it is not part of this test.

The visible environment label is **Alpha 0.2 local demo**. The service remains
PostgreSQL-only in Alpha mode and uses either the explicit deterministic demo
or a probe-validated BYOK provider.

## Pilot artifacts

- [Navigation design](../ux/identity-radial-navigation.md)
- [Accessibility protocol](../ux/radial-accessibility.md)
- [State projection](../ux/radial-state-projection.md)
- [User test protocol](../ux/alpha-0.2-test-protocol.md)
- [Feedback template](../ux/alpha-0.2-feedback-template.md)

The preserved “Dato contra relato” Profile remains the preferred real data
fixture. Testing must not reset, overwrite, or manufacture a contradiction in
that approved Profile.
