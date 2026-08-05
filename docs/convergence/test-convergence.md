# Test Convergence

The donor's inspected unit script is isolated from local persistence and passed
16/16. Passing behavior is evidence of product intent, not approval of the
prototype architecture.

| Donor test | Disposition | Canonical target |
| --- | --- | --- |
| candidate scoring works | adapt to graph-backed integration test | versioned evaluation capability emits score/reasons/policy decision |
| weak source lowers score | retain as behavioral acceptance test | policy unit fixture plus evaluation integration |
| recent news gets priority | retain as behavioral acceptance test | deterministic clock and policy-version fixture |
| editorial package requires candidate | adapt to graph-backed integration test | typed node input and provenance requirement |
| script requires approved editorial package | adapt to graph-backed integration test | graph edge plus resolved editorial ReviewTask |
| video pack requires approved script | adapt to graph-backed integration test | Phase 5 graph handoff plus review provenance |
| AI visual disclosure is mandatory | retain as behavioral acceptance test | production policy test |
| source citations in voice-over and on-screen | retain as behavioral acceptance test | claim/citation validation test |
| real match recreation is blocked | retain as behavioral acceptance test | versioned policy fixture |
| real athlete likeness is blocked | retain as behavioral acceptance test | versioned production policy fixture |
| minor content is flagged | retain as behavioral acceptance test | policy decision and required-review test |
| automatic publishing is blocked | retain as behavioral acceptance test | publication gateway/policy/idempotency test |
| mock data is visibly marked | adapt to UI component test | projection-backed badge and non-color indicator |
| valid status transitions | replace | versioned graph compiler/executor contract |
| invalid status transitions | replace | illegal graph edge/review bypass contract |
| raw input parser extracts/trusts URL text | retire | provenance-safe parser, URL safety, prompt-injection, deterministic ID tests |

No donor UI, route, JSON persistence, authorization, tenant/profile isolation,
review-role, idempotency, replay, checkpoint, concurrency, accessibility, or
end-to-end test exists. Future migration therefore requires new tests at those
layers; the single donor test runner is not sufficient.

Phase 3 may migrate only clinical-claim/minor/humiliation safety expectations
that apply to identity interviews, profile creation/selection behavior, graph
run/review persistence, versioned identity approval, restart/resume, tenant and
profile isolation, provenance, and Anamnesis UI accessibility. Editorial,
script, video, publication, metrics, and learning tests remain Phase 4-6 work.
