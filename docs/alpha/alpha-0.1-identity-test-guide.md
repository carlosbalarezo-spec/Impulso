# Alpha 0.1 Identity local test guide

## What this pilot is

Alpha 0.1 is a local, deterministic pilot of the existing Profile Anamnesis lifecycle. It tests workflow, browser usability, PostgreSQL persistence, profile and tenant isolation, human review, and immutable identity versioning. It is not Phase 4 and is not a real AI quality evaluation.

The supported application address is `http://127.0.0.1:3101`. PostgreSQL is bound only to `127.0.0.1:55432`. Neither service is intended to be reachable from another machine.

## Prerequisites

- Windows PowerShell, Node.js, and the repository dependencies already installed.
- Docker Desktop installed and started.
- The approved `postgres:17-alpine` image present locally. Check with:

```powershell
docker image inspect postgres:17-alpine
```

The Alpha scripts never pull an image implicitly and never attempt to repair or start Docker Desktop. If Docker Desktop is stopped or the image is absent, the command reports that condition and exits without substituting another database or using memory persistence. An administrator can preload the approved image without making the pilot itself depend on internet access.

## Start

From `D:\Impulso`, run:

```powershell
npm.cmd run alpha:start
```

This one command:

1. Generates a strong local PostgreSQL password in the ignored `.alpha\alpha.env` file if one does not exist.
2. Creates or reuses only the labeled `impulso-alpha-0-1-*` Docker network, volume, and container.
3. Publishes PostgreSQL only on `127.0.0.1:55432`.
4. Waits for Docker's PostgreSQL health check.
5. Applies migrations idempotently, validates their checksums, and checks the persistent stores.
6. Starts Next.js in explicit development Alpha mode on `127.0.0.1:3101`.
7. Waits until the browser health endpoint confirms Alpha mode and PostgreSQL persistence.

Open `http://127.0.0.1:3101`. The header must say **Alpha 0.1 local demo** and **PostgreSQL durable · motor determinista**.

Useful commands:

```powershell
npm.cmd run alpha:setup
npm.cmd run alpha:status
npm.cmd run alpha:stop
npm.cmd run alpha:smoke
```

`alpha:setup` prepares PostgreSQL without starting the web application. `alpha:status` is read-only: it reports Docker health, migration validity, web readiness, the local URL, and persistence mode.

## Guided human protocol

Use invented, non-sensitive answers. Do not put secrets, personal identifiers, health information, or third-party confidential material into this pilot.

1. Confirm the Alpha label, PostgreSQL persistence, deterministic-engine label, and empty or previously preserved profile list.
2. Create **Profile A** and confirm it is visibly selected.
3. Select **Comenzar Anamnesis**.
4. Answer at least two questions. After each answer, confirm the preserved-answer count increases and a clear next action appears.
5. Run `npm.cmd run alpha:stop` from `D:\Impulso`.
6. Run `npm.cmd run alpha:start`, reopen the local URL, and confirm Profile A, the same interview status, the two saved answers, and the expected next question return.
7. Continue answering until a **Borrador · no aprobado** card appears. The deterministic safety limit is six answers.
8. Select **Enviar a revisión humana**.
9. Enter a short revision instruction that contains no sensitive interview text, then select **Solicitar revisión**.
10. Confirm a new draft revision appears and remains clearly distinct from an approved identity.
11. Review the revised fields, statuses, unresolved assumptions, and evidence counts. Select **Aprobar identidad** only if the review action is clear.
12. Confirm the durable approval message, **Hecho de identidad aprobado**, profile eligibility, and version-history entry appear.
13. Stop and start Alpha again. Confirm the approved immutable identity and the version history remain.
14. Create **Profile B**. Confirm Profile B has no active session, answers, draft, or approved identity from Profile A. Switch back to Profile A and confirm its state remains intact.
15. Record usability problems and unexpected behavior with the feedback template. Do not copy sensitive interview answers into feedback by default.

Raw profile, session, and execution identifiers are hidden in the collapsed **Diagnóstico local** section. They are useful only when attaching a reproducible technical report.

## Stop and resume later

```powershell
npm.cmd run alpha:stop
```

This stops only the recorded Alpha web process and the exactly named, ownership-labeled Alpha PostgreSQL container. It does not delete the Alpha volume. Start again with `npm.cmd run alpha:start`; progress must remain.

## Explicit reset

Reset permanently deletes the isolated Alpha database volume and recreates an empty migrated Alpha database. It does not address other containers, volumes, databases, P3-OG schemas, or files.

Without confirmation, this must refuse:

```powershell
npm.cmd run alpha:reset
```

To intentionally reset:

```powershell
npm.cmd run alpha:reset -- --confirm
```

After reset, run `npm.cmd run alpha:start` to start the browser application.

## If something fails

Run:

```powershell
npm.cmd run alpha:status
```

Generated web logs are under ignored `.alpha\web.stdout.log` and `.alpha\web.stderr.log`. Error codes and raw IDs appear only in browser diagnostic details. Do not attach `.alpha\alpha.env` to feedback because it contains the local database password.
