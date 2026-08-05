# Domain Convergence

## Product Relationship

Profile Anamnesis is an editable profile lifecycle outside the recurring
editorial ring. For a new profile, an approved identity version is a prerequisite
for entering the editorial workspace. It is not a ray in the editorial cycle.

The experience order is:

1. Authenticate or enter the application.
2. Select an existing profile or create a new profile container.
3. A new/unapproved profile enters the Profile Anamnesis workspace.
4. Identity approval resolves a durable ReviewTask and activates an immutable
   IdentityVersion.
5. The user may enter the profile-scoped radial editorial workspace.
6. Identity revision starts a separate Anamnesis revision run. The prior
   approved version remains active until a replacement is approved.
7. Multi-profile switching occurs in the App Shell, with no cross-profile state
   carryover.

## MVP Flow Mapping

| Current step | Current implementation | Target graph/future phase | Node/capability concept | Persistence record | Human gate | UI representation | Disposition | Earliest phase |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ingest Mock News | `ingestMockNews` writes source rows | Editorial graph / Phase 4; connectors Phase 7 | `import_source_fixture` development capability | SourceItem + provenance + GraphRun/Event | none for fixture; policy review for risky source | Detectar / Monitoreo / Cola | PRESERVE fixture, REIMPLEMENT ingestion | Phase 4 |
| Rank Candidates | deterministic scoring writes candidates | Editorial graph / Phase 4 | `evaluate_candidate` policy capability | EditorialCandidate + PolicyDecision + NodeRun | candidate approval follows evaluation | Evaluar / Relevancia-Riesgo-Fuente-Prioridad | ADAPT | Phase 4 |
| Create Editorial Package | direct package construction | Editorial graph / Phase 4 | `build_editorial_note` and `propose_angle` | EditorialNote, Claim, Evidence, Citation | review before narration | Evaluar/Narrar context panel | ADAPT | Phase 4 |
| Approve For Script | PATCH calls boolean approval | Editorial graph / Phase 4 | review-gate node | ReviewTask + review events | editorial approver | Review Inbox and Verificar context | REIMPLEMENT route; ADAPT behavior | Phase 4 |
| Create Script | deterministic string assembly | Editorial graph / Phase 4 | `draft_script` model/deterministic capability | Script, ScriptSegment, Citation, ModelCall | script approval after draft | Narrar / Hook-Voz-Citas | ADAPT | Phase 4 |
| Approve For Video | PATCH calls boolean approval | Production handoff / Phase 5 | review-gate node | ReviewTask + approved ScriptVersion | production/editorial approver | Review Inbox | REIMPLEMENT route | Phase 5 |
| Create Video Pack | direct plan construction | Production graph / Phase 5 | `build_production_package` | ProductionPackage, AssetManifest, NodeRun | production-plan approval where policy requires | Visualizar / Clips-Overlays-Prompt-Disclosure | ADAPT | Phase 5 |
| Submit QA | status transition only | Production QA graph / Phase 5 | `run_media_qa` | QAReport, Evidence, GraphEvent | final-media review after automated checks | Verificar / Riesgos-Bloqueos | REIMPLEMENT route | Phase 5 |
| Approve Publish | boolean approval to status | Publication graph / Phase 6 | publication review-gate node | ReviewTask + PublicationPlan | publication approver | Review Inbox / Verificar | REIMPLEMENT | Phase 6 |
| Prepare Manual Publish | guard plus false `published` write | Publication graph / Phase 6 | `prepare_publication_package` | PublicationPlan, export artifact, idempotency record | approved plan required | Preparar / Checklist-Copy-Exportar-Retener | ADAPT invariant; RETIRE route | Phase 6 |
| Future metrics | simulated local record | Publication analytics / Phase 6 | `ingest_metric_batch` | Metric + provider/retrieval provenance | policy review for malformed data | Medir | PRESERVE vocabulary only | Phase 6 |
| Future learning loop | completion-rate message and status rewrites | Learning graph / Phase 6 | `derive_insight` and reviewed profile/editorial adjustment | Insight + evidence + model/policy version | human review before policy/profile change | Aprender / Patrones-Ajustes-Memoria | REIMPLEMENT | Phase 6 |

Measure and Learn do not currently exist as verified product capabilities. The
donor has placeholders and UI claims only. Likewise, manually preparing a
package is not publication and must never emit a publication record.
