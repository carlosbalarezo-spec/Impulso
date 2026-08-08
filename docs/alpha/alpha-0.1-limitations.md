# Alpha 0.1 Identity limitations

Alpha 0.1 operationalizes the existing Phase 3 Profile Anamnesis implementation for a local human pilot. It intentionally does not introduce Phase 4 capabilities.

## What this Alpha can test

- The complete Profile Anamnesis workflow in a browser.
- Clear orientation, saved-progress cues, interview status, resume behavior, and review actions.
- Real PostgreSQL persistence across application and container stop/start.
- Isolation between profiles and between the fixed local Alpha tenant and smoke-test tenants.
- Explicit separation of user answers, deterministic system hypotheses, contradictions, unresolved items, drafts, and approved identity facts.
- Human revision and approval through durable review tasks.
- Immutable approved identity versions and their restoration after restart.
- Operational setup, health reporting, migration validation, safe stop, and confirmation-gated reset.

## What this Alpha does not validate

- Real adaptive interview intelligence unless the operator deliberately configures a BYOK provider/model, stores a server-side credential, and passes the exact endpoint/model capability probe. Deterministic mode remains the default local pilot behavior.
- General model quality, privacy, residency, retention, or pricing claims. A successful synthetic probe establishes only the recorded technical capabilities for that exact configuration.
- Production authentication or authorization. Alpha uses fixed server-owned local owner and reviewer actors; request bodies cannot choose identity.
- Public deployment, remote access, TLS, multi-device use, or production operations.
- Editorial workflows, radial navigation, publishing, video, analytics, or learning.
- TTS, video, or other non-Anamnesis provider credentials. Model keys entered for P3-AI-001 remain user-owned and server-only.

## Operational boundaries

- Windows local workflow only.
- Web: `127.0.0.1:3101`; PostgreSQL: `127.0.0.1:55432`.
- One dedicated database named `impulso_alpha_01` in one ownership-labeled Alpha container and volume.
- Existing user databases and the P3-OG integration-test schemas are not used.
- Docker Desktop and a locally available approved `postgres:17-alpine` image are prerequisites. Their absence is reported, not fixed automatically.
- `alpha:stop` preserves data. Only `npm.cmd run alpha:reset -- --confirm` deletes the isolated Alpha volume.
- The generated `.alpha\alpha.env` file is local, ignored, and must not be shared.
- Alpha has no production authentication, TLS, secret manager, or remote deployment. Use only disposable/development provider keys if deliberately exercising BYOK locally.
- Session-only model keys disappear when the application runtime ends. Encrypted-at-rest mode requires an environment-owned 32-byte master key and an operator-managed rotation process.
- Live provider tests are optional, synthetic, and excluded from normal smoke and regression lanes.

Passing this Alpha is evidence about workflow, usability, persistence, isolation, review, and versioning only. It is not evidence that Phase 4 is ready or authorized.
