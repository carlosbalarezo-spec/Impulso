# Live provider validation

P3-AI-002 validates one user-selected external model inside the existing Profile
Anamnesis graph. It does not authorize Phase 4. A mock, deterministic adapter,
recorded response, or hand-written output cannot satisfy this gate.

## Two lanes

Lane A is a small synthetic request containing no Alpha profile data. It proves
authentication, endpoint/model eligibility, structured output, schema
validation, normalized reasoning translation, usage, exact-micros accounting,
latency, bounded repair, safe persistence, and real provider provenance. The
operator must acknowledge possible cost. A successful connection probe alone
is not Lane A.

Lane B is a new human-created Profile Anamnesis. The user explicitly consents
before relevant interview context is sent. The real adapter must perform the
capabilities already assigned to the graph: adaptive questioning,
interpretation, hypotheses, gaps, contradictions, synthesis, and revision.
Deterministic provenance invalidates the live claim for that step.

`Dato contra relato` is preserved test evidence and must not be selected or
mutated. The user creates the validation Profile manually; `Live AI Test` is a
suggested label, never injected by application code.

## Preconditions and fail-closed rules

The user selects provider, exact model, normalized reasoning level, and storage
mode in the BYOK surface. Balanced is a conservative first human-test setting,
subject to the node's validated minimum. No vendor is recommended by this gate.
Session-only storage is preferred unless the user intentionally chooses
encrypted-at-rest.

Before any interview content is transmitted, all of these must be true:

- credential status is verified and its server-side value is available;
- provider/model/endpoint-specific capability probe is current;
- authentication, reachability, model availability, exact structured JSON,
  schema compliance, reasoning controls, context compatibility, and token usage
  reporting passed;
- pricing is configured, or unknown/stale pricing was explicitly acknowledged;
- per-call, per-node, and per-run limits permit the request;
- Lane A matches the current configuration fingerprint;
- fallback is disabled; and
- the user accepted the relevant-content routing notice.

Stop on ambiguous provider identity, a failed probe, missing accounting policy,
repeated schema failure, illegal transition, secret leakage, wrong scope, or
unconsented fallback. Do not work around a stop by switching provider or using
deterministic output.

## Authority and evidence

The model proposes typed output. Zod/evidence validation and the Graph Kernel
decide what can enter state and what transition occurs. The model cannot change
configuration, identity/scope, tools, budgets, graph transitions, ReviewTask,
approval, or IdentityVersion directly.

Epistemic origin is immutable: explicit evidence, model inference, unresolved
hypothesis, contradiction, and human-approved conclusion remain distinct.
Human approval changes governance state, not an inference's historical origin.
Every evidence reference must identify a real turn in the active Profile and
session. Unsupported assertions, fabricated references, and cross-profile
references fail validation.

## Safe commands

These commands call the local Alpha API and never accept a secret argument:

```powershell
npm.cmd run alpha:live:status
npm.cmd run alpha:live:smoke
npm.cmd run alpha:live:report
```

Status and report refuse to proceed without a verified, currently available
credential. Smoke states that it may incur provider cost and requires the
operator to type `LIVE`. Credentials are entered only through the local BYOK
form.

## Restart protocol

After two or three Lane B answers, stop Alpha normally, restart it, return to
the same new Profile, and continue. PostgreSQL must restore the session, graph,
turns, pending question, and diagnostics. A session-only secret must disappear
and be re-entered through BYOK; encrypted-at-rest may survive according to its
existing contract. Provider configuration may persist, but it is not usable
while its credential is unavailable. The final path must reach a draft,
mandatory ReviewTask, and legal human approval or requested revision.

The technical report and the human evaluation remain separate. No single
weighted quality score is produced.
