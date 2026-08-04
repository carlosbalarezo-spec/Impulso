# Threat Model

| Threat | Impact | Initial controls | Future validation |
| --- | --- | --- | --- |
| Prompt injection | External content changes model or tool behavior | Treat external content as untrusted data; isolate instructions from data; tool allowlists | Red-team fixtures with embedded instructions |
| Poisoned external sources | False or manipulative claims enter content | Source quality assessment, claim verification, contradiction tracking | Source reliability tests and corroboration contracts |
| Unsupported factual claims | Fabricated support damages trust | Claim/evidence graph; unsupported claims fail validation | Script tests requiring evidence for every factual claim |
| Cross-tenant data leakage | Privacy breach | Tenant scope on records and authorization checks | Multi-tenant isolation tests |
| Cross-profile data leakage | Identity contamination | Profile-scoped memory and knowledge; explicit cross-profile policy | Profile isolation tests |
| Unrestricted tool execution | Data loss or external side effects | ToolGateway allowlists; node capability constraints | Capability contract tests |
| Replayed side effects | Duplicate writes, charges, or publications | Idempotency keys and compensation policy | Replay and retry tests |
| Duplicate publication | Same content published twice | Publication approval gate and idempotent PublicationGateway | Publication idempotency tests |
| Secret exposure | Credential compromise | Environment secrets only; secret redaction; no secrets in events/docs | Secret scan and log snapshot tests |
| Corrupted graph state | Invalid run decisions | Append-only events, schema validation, deterministic reducers | Event replay and state integrity tests |
| Unauthorized approval bypass | Unsafe output progresses | Durable ReviewTask gate and role checks | Gate bypass tests |
| Cost exhaustion | Unexpected model/provider spend | Token and financial budgets; budget warnings and hard stops | Budget enforcement tests |
| Malicious file uploads | Malware, path traversal, oversized files | File validation, path containment, checksum, quarantine | Upload security tests |
| Unsafe URL retrieval | SSRF or hostile content ingestion | URL validation, redirect limits, private IP blocking | URL safety tests |
| Model output schema violations | Bad state patches or artifacts | Structured output validation and retry/escalation policy | Invalid model output tests |
| Compromised external adapters | False results or hidden side effects | Provider-neutral gateways, audit logging, scoped credentials | Adapter fault-injection tests |

## Phase 0 Scope

Phase 0 identifies threats and required controls. It does not implement the
controls beyond documentation and non-executable schema proposals.
