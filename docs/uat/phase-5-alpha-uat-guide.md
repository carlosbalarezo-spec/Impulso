# UAT after Phase 5

This local UAT deliberately stops before Phase 6. The only mutable actor scope is
`UAT-CALI-20260810`:

- tenant: `UAT-CALI-20260810`;
- owner: `UAT-CALI-20260810-owner`;
- reviewer/operator: `UAT-CALI-20260810-reviewer`;
- prepared Profile: `UAT-CALI-20260810`.

The server owns these actors. Request bodies cannot override tenant, user or
roles. The preserved `Dato contra relato` tenant is not projected into this UAT
application and is checked read-only by `npm.cmd run alpha:uat:smoke`.

## Safe synthetic material

Use invented information only. For the editorial run, use two independent
`.test` URLs and mark both sources as fixtures/simulations. A suitable factual
claim is: “El programa piloto UAT publicará dos cápsulas sintéticas por semana.”
The UI must retain both imports as `manual_unverified` until the corroboration
ReviewTask records the human decision.

## State labels

- Real and mutable: Profile/Anamnesis commands, ReviewTasks, IdentityVersion,
  editorial graph, ScriptVersion, production graph, QA report and
  ApprovedMediaVersion, all persisted in PostgreSQL within the UAT scope.
- Real and read-only: radial projections, evidence/provenance views, immutable
  approved versions and the protected-profile verification.
- Synthetic fixture: invented interview answers, `.test` sources and media
  metadata used during this UAT.
- `SIMULADO`: records explicitly marked through the UI checkbox. The label does
  not change the fact that graph execution and governance are real.
- Not available: binary media upload/inspection from the Phase 5 form, external
  production/transcription providers, publishing, distribution, metrics and
  learning. The current media gate validates the submitted audiovisual evidence
  manifest; canonical FFmpeg lanes validate real files outside this UAT form.

## Operator commands

```powershell
npm.cmd run alpha:start
npm.cmd run alpha:uat:smoke
npm.cmd run alpha:status
```

Do not run `alpha:stop` while the personal UAT is active. Never run
`alpha:reset` for this UAT.
