# IMPULSO

## Alpha 0.3 local Live Intelligence Pilot

With Docker Desktop running and the approved `postgres:17-alpine` image available locally:

```powershell
npm.cmd run alpha:start
```

Open `http://127.0.0.1:3101`. Stop safely with `npm.cmd run alpha:stop`; PostgreSQL data is preserved. For the opt-in real-provider sequence, privacy boundary, restart test, and human review use the [Alpha 0.3 pilot guide](docs/alpha/alpha-0.3-live-intelligence-pilot.md). Credential-free use may remain explicitly deterministic.

P3-AI-001 adds an optional server-owned BYOK model gateway to that existing
Alpha surface. Expand **Proveedor de modelo** to configure an exact provider,
model, normalized reasoning level, storage mode, and run limit, then run the
synthetic capability test. Deterministic demo behavior remains available; a
failed real provider never silently falls back to it. See the
[provider architecture](docs/ai/provider-architecture.md),
[security model](docs/ai/byok-security-model.md), and
[operations guide](docs/ai/provider-operations.md).

P3-AI-002 adds safe readiness for one user-selected real provider: a no-private-
data Lane A smoke, minimum-context consent for a newly created Profile, exact
usage/cost/latency diagnostics, PostgreSQL audit evidence, and the required
restart and human-quality protocols. Core tests stay credential-free. Enter an
API key only in the local BYOK form—never in chat or a command argument. Its
technical gate is closed in the [P3-AI-002 closure report](docs/p3-ai-002-closure-report.md).

IMPULSO is being refounded as a production-grade agentic platform whose primary
architectural unit is a typed, stateful, observable execution graph. Agents are
constrained workers assigned to graph nodes; the graph owns control flow, state,
branching, retries, budgets, checkpoints, human review, recovery, auditability,
provenance, and termination.

The local repository is the source of truth. Phases 1–5 are implemented in
their dedicated history. The closed Phase 4 implementation adds the
graph-backed editorial vertical slice, PostgreSQL persistence, human
ReviewTasks, provenance-safe claims and citations, immutable approved
ScriptVersions, and the editorial radial workspace. Its passed repository gate
is recorded in the [Phase 4 closure report](docs/phase-4-closure-report.md).
The closed Phase 5 implementation adds a separate graph-backed production and
QA vertical, PostgreSQL reconstruction, storyboards, asset provenance, media
controls and final human-approved immutable media versions. Its gate is in the
[Phase 5 closure report](docs/phase-5-closure-report.md).

## Phase 0 Status

Phase 0 creates architecture and schema proposals only. It does not implement a
functional graph runtime, agent registry, business workflow, provider
integration, or fake product screen.

Created architecture artifacts:

- [System overview](docs/architecture/system-overview.md)
- [Graph engineering principles](docs/architecture/graph-engineering-principles.md)
- [Domain model](docs/architecture/domain-model.md)
- [Execution model](docs/architecture/execution-model.md)
- [Knowledge and provenance](docs/architecture/knowledge-and-provenance.md)
- [Human in the loop](docs/architecture/human-in-the-loop.md)
- [Security model](docs/architecture/security-model.md)
- [Threat model](docs/architecture/threat-model.md)
- [Observability](docs/architecture/observability.md)
- [Testing strategy](docs/architecture/testing-strategy.md)
- [Repository assessment](docs/architecture/repository-assessment.md)
- [Migration strategy](docs/architecture/migration-strategy.md)
- [ADR-001](docs/adr/ADR-001-agentic-graph-foundation.md)
- [Roadmap](docs/roadmap.md)
- [Phase 0 closure report](docs/phase-0-closure-report.md)

Machine-readable, non-executable proposals:

- [Graph definition schema](architecture/schemas/graph-definition.schema.json)
- [Node definition schema](architecture/schemas/node-definition.schema.json)
- [Graph state schema](architecture/schemas/graph-state.schema.json)
- [Execution event schema](architecture/schemas/execution-event.schema.json)
- [Review task schema](architecture/schemas/review-task.schema.json)
- [Capability schema](architecture/schemas/capability.schema.json)
- [Profile Anamnesis graph example](architecture/examples/profile-anamnesis.graph.json)

## Current Repository Shape

The existing application is a Next.js 16 App Router project with React 19,
TypeScript, Remotion, Zod, filesystem JSON persistence, source ingestion,
editorial packages, compliance checks, a video production surface, FFmpeg-backed
media services, and deterministic tests.

That material is not deleted during Phase 0. It is classified in the repository
assessment as reusable, adaptable, deprecated, conflicting, or unknown. The
video orchestration code contains adaptable concepts such as explicit state
transitions, revision checks, private artifact storage, provider-neutral
adapters, QA gates, and human approval records, but it is workflow-specific and
must not be mistaken for the future graph kernel.

## Architectural Direction

IMPULSO should begin as a TypeScript-first modular monolith with explicit
dependency direction across four planes:

- Control plane: graph definitions, registries, model/tool policies, budgets,
  retries, timeouts, approvals, and governance.
- Execution plane: graph runs, node runs, state transitions, events,
  checkpoints, suspension, recovery, artifacts, side effects, and failures.
- Knowledge plane: profiles, identity versions, sources, claims, evidence,
  entities, editorial decisions, content history, assets, metrics, and insights.
- Experience plane: onboarding, profile management, interviews, dashboards,
  review inboxes, workspaces, evidence inspection, and administrative controls.

The first production persistence target should be PostgreSQL with an append-only
event model and relational knowledge/provenance tables. Local JSON persistence
remains legacy/development material until replaced behind explicit storage
interfaces.

## Validation

Phase 0 validation focuses on repository baseline plus architecture artifacts:

- JSON syntax for all new schema and example files.
- Schema-file JSON syntax.
- Internal documentation link checks where practical.
- Naming consistency and terminology checks.
- Secret scan over Phase 0 artifacts.
- Existing project tests, type checks, lint, source audit, and build status.
- Git diff and final repository status.

Known baseline constraints are documented in
[repository assessment](docs/architecture/repository-assessment.md) and
[Phase 0 closure report](docs/phase-0-closure-report.md).

## Local Commands

Useful commands from the existing repository:

```bash
npm.cmd run test
npm.cmd run test:video
npm.cmd run test:sources
npm.cmd run test:model-gateway
npm.cmd run test:live-provider-validation
npm.cmd run test:editorial-workflow
npm.cmd run test:editorial-workflow-app
npm.cmd run test:editorial-workflow-postgres
npm.cmd run lint:model-gateway
npm.cmd run lint:live-provider-validation
npm.cmd run lint:editorial-workflow
npm.cmd run scan:model-gateway-sensitive-logs
npm.cmd run scan:editorial-workflow-sensitive-logs
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run build
```

On this host, the sandboxed `tsx` runner can fail with `spawn EPERM`; final
lanes are rerun with punctual local authorization. FFmpeg and FFprobe 9.0 are
available on the Windows user PATH and the canonical media and E2E lanes pass.

## Phase Gate

Phase 5 is technically closed. Phase 6 remains unstarted: publication,
distribution, metrics, analytics and learning are not authorized.
