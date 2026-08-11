import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';

const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');
const canonicalRoute = read('src/app/api/editorial-workflow/route.ts');
const sharedRoute = read('src/app/api/editorial-workflow/shared.ts');
const client = read('src/app/editorial/editorial-workspace.tsx');
const css = read('src/app/editorial/editorial-workspace.module.css');
const ingest = read('src/app/api/ingest/route.ts');
const candidates = read('src/app/api/candidates/route.ts');
const notes = read('src/app/api/editorial-packages/route.ts');
const scripts = read('src/app/api/scripts/route.ts');
const scriptById = read('src/app/api/scripts/[id]/route.ts');
const noteById = read('src/app/api/editorial-packages/[id]/route.ts');
const validation = read('src/lib/editorial-workflow/validation.ts');

const checks: Array<[string, () => void]> = [
  ['closed command allowlist', () => {
    for (const action of ['start_editorial_run', 'resolve_corroboration', 'resolve_editorial_review', 'resolve_script_review']) assert.match(canonicalRoute, new RegExp(action));
    assert.match(canonicalRoute, /EDITORIAL_COMMAND_NOT_ALLOWED/);
  }],
  ['HTTP command routing is separate from ReviewTask action', () => {
    assert.match(canonicalRoute, /body\.command/);
    assert.match(client, /JSON\.stringify\(\{ command: commandName, \.\.\.payload \}\)/);
    assert.doesNotMatch(canonicalRoute, /body\.action === 'resolve_/);
  }],
  ['server-owned actor boundary', () => {
    assert.match(sharedRoute, /resolveEditorialActor/);
    assert.doesNotMatch(canonicalRoute, /tenantId|userId|roles/);
  }],
  ['manual imports cannot self-assert human verification', () => {
    assert.match(validation, /manual source imports must begin as manual_unverified/);
    assert.match(client, /verificationStatus: 'manual_unverified'/);
    assert.match(client, /ReviewTask registre la verificación humana/);
  }],
  ['legacy JSON authority retired', () => {
    for (const route of [ingest, candidates, notes, scripts]) assert.doesNotMatch(route, /@\/lib\/db|updateCandidateStatus|ingestAllFeeds|db\.json/);
  }],
  ['queries remain read-only projections', () => {
    assert.doesNotMatch(candidates, /export async function POST|export async function PATCH/);
    assert.doesNotMatch(notes, /export async function POST|updateEditorialPackage/);
    assert.doesNotMatch(scripts, /export async function POST/);
  }],
  ['legacy review facades bind the resource path to the scoped run', () => {
    assert.match(scriptById, /run\.scriptDraftId !== id/);
    assert.match(noteById, /run\.editorialNoteId !== id/);
  }],
  ['conventional navigation does not execute graph commands', () => {
    assert.match(client, /NAVIGATION\.map/);
    assert.match(client, /onClick=\{\(\) => setSection\(item\.id\)\}/);
  }],
  ['accessible conventional operating navigation', () => {
    for (const label of ['Hoy', 'Radar', 'Candidatos', 'Guiones', 'Producción', 'Publicaciones', 'Analítica']) assert.match(client, new RegExp(`label: '${label}'`));
    assert.match(client, /aria-label="Operaciones editoriales"/);
    assert.match(client, /aria-current/);
    assert.match(css, /focus-visible/);
    assert.match(css, /prefers-reduced-motion/);
    assert.doesNotMatch(`${client}\n${css}`, /\b(?:radial|ring|orbit|anillo)\b/i);
  }],
  ['safe rendering and outbound links', () => {
    assert.doesNotMatch(client, /dangerouslySetInnerHTML|innerHTML/);
    assert.match(client, /rel="noreferrer"/);
  }],
  ['mock evidence remains visibly labeled', () => {
    assert.match(client, /SIMULADO/);
    assert.match(client, /'REAL'/);
    assert.match(client, /data-mock=\{source\.mock\}/);
  }],
  ['candidate queue exposes persistence, evidence and audit identifiers', () => {
    for (const label of ['Cola persistida', 'Evidencia y fuentes', 'Candidate ID', 'Graph run', 'IdentityVersion', 'ReviewTask', 'Política']) assert.match(client, new RegExp(label));
    assert.match(client, /workspace\.evidence\.filter/);
    assert.match(client, /workspace\.policyDecisions\.find/);
    assert.match(client, /Registrar candidato real/);
    assert.match(client, /const form = event\.currentTarget/);
    assert.doesNotMatch(client, /await command[\s\S]{0,1000}event\.currentTarget\.reset/);
  }],
  ['publication and analytics remain explicitly unavailable while production is routed', () => {
    assert.match(client, /Fuera del alcance actual/);
    assert.match(client, /Seleccionarla no ejecuta nodos ni crea datos/);
    assert.match(client, /id: 'produccion'[\s\S]*available: true/);
    assert.match(client, /id: 'publicaciones'[\s\S]*available: false/);
    assert.match(client, /id: 'analitica'[\s\S]*available: false/);
  }],
  ['human reviews are separate commands', () => {
    assert.match(client, /resolve_corroboration/);
    assert.match(client, /resolve_editorial_review/);
    assert.match(client, /resolve_script_review/);
    assert.match(client, /Descartar candidato/);
    assert.match(client, /Verificar y avanzar/);
  }],
  ['mobile and desktop layouts are explicit', () => {
    assert.match(css, /max-width: 900px/);
    assert.match(css, /max-width: 680px/);
    assert.match(css, /min-height: 46px/);
  }],
];

for (const [name, check] of checks) { check(); console.log(`[PASS] ${name}`); }
console.log(`Phase 4 application/UI boundary tests: ${checks.length} passed, 0 failed.`);
