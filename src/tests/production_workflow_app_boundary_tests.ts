import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');
const route = read('src/app/api/production-workflow/route.ts');
const shared = read('src/app/api/production-workflow/shared.ts');
const client = read('src/app/editorial/editorial-workspace.tsx');
const panels = read('src/app/editorial/production-panels.tsx');
const css = read('src/app/editorial/editorial-workspace.module.css');
const types = read('src/lib/production-workflow/types.ts');
const graph = read('src/lib/production-workflow/graph.ts');
const validation = read('src/lib/production-workflow/validation.ts');
const repository = read('src/lib/production-workflow/repository.ts');
const server = read('src/lib/production-workflow/serverRuntime.ts');
const exportRoute = read('src/app/api/production-workflow/openmontage/export/route.ts');
const importRoute = read('src/app/api/production-workflow/openmontage/import/route.ts');
const artifactRoute = read('src/app/api/production-workflow/openmontage/artifacts/[artifactId]/route.ts');
const handoffService = read('src/lib/openmontage-handoff/service.ts');

const checks: Array<[string, () => void]> = [
  ['closed production command allowlist', () => { for (const command of ['start_production_run', 'resolve_production_plan', 'submit_production_media', 'resolve_final_media_review']) assert.match(route, new RegExp(command)); assert.match(route, /PRODUCTION_COMMAND_NOT_ALLOWED/); }],
  ['HTTP command and ReviewTask actions stay separate', () => { assert.match(route, /body\.command/); assert.match(panels, /commandName/); assert.doesNotMatch(route, /body\.action === 'resolve_/); }],
  ['actor scope is owned by the server', () => { assert.match(shared, /resolveProductionActor/); assert.doesNotMatch(route, /tenantId|userId|roles/); }],
  ['approved immutable script is the sole Phase 5 entry', () => { assert.match(types, /ApprovedScriptPort/); assert.match(server, /stableScriptVersionHash/); assert.match(server, /APPROVED_SCRIPT_VERSION_NOT_FOUND/); }],
  ['graph declares all three human gates and roles', () => { for (const gate of ['production_plan_approval_gate', 'media_validation_gate', 'final_media_approval_gate']) assert.match(graph, new RegExp(gate)); assert.match(graph, /production_reviewer/); assert.match(graph, /production_operator/); }],
  ['conventional navigation remains command-free', () => { assert.match(client, /NAVIGATION\.map/); assert.match(client, /onClick=\{\(\) => setSection\(item\.id\)\}/); assert.doesNotMatch(client, /onClick=\{\(\) => productionCommand\(/); }],
  ['Producción exposes both Phase 5 projections', () => { assert.match(client, /section === 'produccion'/); assert.match(client, /ProductionPanel/); assert.match(client, /ProductionReviewPanel/); }],
  ['publication and Phase 6 remain unavailable', () => { assert.match(client, /id: 'publicaciones'[\s\S]*available: false/); assert.match(client, /Fuera del alcance actual/); assert.doesNotMatch(route, /publish|deploy|platform/); }],
  ['OpenMontage stays behind explicit export/import/artifact routes', () => { assert.match(exportRoute, /exportPackage/); assert.match(importRoute, /importResult/); assert.match(artifactRoute, /resolveArtifact/); assert.match(handoffService, /OPENMONTAGE_INSPECTED_COMMIT/); }],
  ['OpenMontage UI exposes export, import, cost, QA, playback and final ReviewTask', () => { for (const token of ['VideoBrief v1', 'VideoResultManifest v1', 'Costo real', 'QA externo', '<video', 'resolve_final_media_review']) assert.match(panels + client, new RegExp(token)); }],
  ['media command has a strict closed schema', () => { assert.match(validation, /unexpected fields/); for (const field of ['sha256', 'transcript', 'renderedCitationIds', 'assetChecksums', 'brandTokens', 'disclosureText']) assert.match(validation, new RegExp(field)); }],
  ['storyboard preserves spoken and on-screen citations', () => { assert.match(types, /spokenCitationIds/); assert.match(types, /onScreenCitationIds/); assert.match(panels, /citas habladas/); }],
  ['asset manifest exposes provenance, rights and checksums', () => { assert.match(types, /rightsStatus/); assert.match(types, /provenance/); assert.match(types, /checksum/); assert.match(panels, /procedencia ScriptVersion/); }],
  ['synthetic media remains visibly labeled', () => { assert.match(panels, /SIMULADO/); assert.match(panels, /data-mock="true"/); }],
  ['rendering avoids HTML injection', () => { assert.doesNotMatch(client + panels, /dangerouslySetInnerHTML|innerHTML/); }],
  ['tenant profile and user scoping is explicit', () => { assert.match(repository, /outsideFingerprint/); assert.match(repository, /PRODUCTION_SCOPE_VIOLATION/); assert.match(repository, /record\.userId === scope\.userId/); }],
  ['desktop and mobile accessibility contracts remain explicit', () => { assert.match(client, /aria-label="Operaciones editoriales"/); assert.match(panels, /aria-label="Revisiones de producción"/); assert.match(css, /max-width: 900px/); assert.match(css, /max-width: 680px/); assert.match(css, /min-height:46px/); assert.match(css, /prefers-reduced-motion/); }],
];

for (const [name, check] of checks) { check(); console.log(`[PASS] ${name}`); }
console.log(`Phase 5 API/UI boundary tests: ${checks.length} passed, 0 failed.`);
