# Live context selection

The live provider receives only data required by the current Anamnesis
capability. Policy identifier:
`p3-ai-002-minimum-relevant-context-v1`.

The selector runs server-side before adapter invocation and records only safe
included-record counts in the execution audit. It always excludes credentials,
other Profiles, tenant/user configuration, protected files, unrelated logs,
and internal infrastructure data. User text is untrusted model data and cannot
change system policy, routing, tools, scope, budgets, or graph authority.

| Capability | Included context | Explicitly omitted |
| --- | --- | --- |
| Adaptive question | session turn/count state, active hypotheses, gaps, contradictions, and evidence relevant to the active session | full Profile history, other Profiles, secrets, actor/config records |
| Answer interpretation | current pending question, current answer, and minimal session counts | unrelated earlier answers and all other Profiles |
| Hypothesis update | active-session evidence and current hypotheses | approved packages from unrelated runs |
| Gap detection | active hypotheses, supported dimensions, and active gaps | unrelated profile metadata |
| Contradiction detection | active evidence, hypotheses, and unresolved contradictions | external/profile-wide history not required by the node |
| Identity synthesis/revision | validated active hypotheses, gaps, contradictions, and their evidence references | raw unrelated Profiles, secrets, and operational logs |

The synthetic Lane A selector uses
`p3-ai-002-synthetic-smoke-v1` and contains no Alpha data.

Evidence reference validation happens after structured-output parsing. A turn
must exist, belong to the active Profile/session, and match the supplied source
relationship. The model cannot transform inference into explicit evidence or
fabricate a quotation. If the minimum context is insufficient, the node fails
or asks through the existing graph path; the gateway does not silently expand
to unrelated Profiles.
