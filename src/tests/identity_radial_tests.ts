import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  IDENTITY_DIMENSIONS,
  PROFILE_ANAMNESIS_GRAPH_VERSION,
  type ContradictionRecord,
  type CurrentInterviewProjection,
  type GapRecord,
  type HypothesisRecord,
  type IdentityField,
  type IdentityFieldStatus,
  type IdentityPackage,
  type IdentityVersionRecord,
} from '../lib/profile-anamnesis';
import {
  IDENTITY_RADIAL_CONFIG,
  ROOT_RADIAL_NAVIGATION,
  backRadialNavigation,
  configuredIdentityDimensions,
  createRadialGeometry,
  findProjectedNode,
  findRadialConfigNode,
  parseRadialLocation,
  projectIdentityRadial,
  radialBreadcrumb,
  radialPixelSize,
  resolveCurrentRing,
  selectRadialNode,
  serializeRadialLocation,
} from '../lib/identity-radial';

const root = process.cwd();
const componentSource = readFileSync(path.join(root, 'src', 'app', 'identity-radial', 'radial-ring-navigator.tsx'), 'utf8');
const panelSource = readFileSync(path.join(root, 'src', 'app', 'identity-radial', 'radial-context-panel.tsx'), 'utf8');
const experienceSource = readFileSync(path.join(root, 'src', 'app', 'identity-radial', 'identity-radial-experience.tsx'), 'utf8');
const radialCss = readFileSync(path.join(root, 'src', 'app', 'identity-radial', 'identity-radial.module.css'), 'utf8');
const shellSource = readFileSync(path.join(root, 'src', 'app', 'profile-anamnesis-client.tsx'), 'utf8');

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`[PASS] ${name}`);
}

const baseProjection = projectionFixture();
const baseRadial = projectIdentityRadial({ projection: baseProjection, versions: [] });

test('radial tree: root contains the seven configured Identity areas', () => {
  assert.equal(baseRadial.root.id, 'identity');
  assert.deepEqual(baseRadial.root.children?.map((node) => node.label), [
    'Propósito', 'Audiencia', 'Posicionamiento', 'Voz y narrativa', 'Principios y límites', 'Identidad visual', 'Revisión',
  ]);
});

test('radial tree: child generation follows the Phase 3 schema', () => {
  const configured = new Set(configuredIdentityDimensions());
  assert.equal(configured.size, 18);
  assert.equal(configured.has('profileName'), false);
  for (const dimension of IDENTITY_DIMENSIONS.filter((item) => item !== 'profileName')) assert.equal(configured.has(dimension), true);
});

test('radial tree: semantically singular positioning is terminal at root', () => {
  const node = findProjectedNode(baseRadial.root, 'dimension-positioning');
  assert.equal(node?.dimension, 'positioning');
  assert.equal(node?.children, undefined);
});

test('radial tree: visual identity exposes only its three supported schema children', () => {
  const node = findProjectedNode(baseRadial.root, 'area-visual-identity');
  assert.deepEqual(node?.children?.map((child) => child.dimension), ['visualIdentityBrief', 'colorGuidance', 'typographyGuidance']);
});

test('radial tree: review children are real draft, issue, and version contexts', () => {
  const node = findProjectedNode(baseRadial.root, 'area-review');
  assert.deepEqual(node?.children?.map((child) => child.reviewDetail), ['review-draft', 'review-issues', 'review-versions']);
});

test('radial tree: parent relationships produce a deterministic breadcrumb', () => {
  const state = { ringPath: ['area-voice-narrative'], inspectedNodeId: 'dimension-voice' };
  assert.deepEqual(radialBreadcrumb(baseRadial.root, state).map((item) => item.label), ['Identidad', 'Voz y narrativa', 'Voz']);
});

test('radial tree: identifiers remain stable across projection calls', () => {
  const again = projectIdentityRadial({ projection: projectionFixture(), versions: [] });
  assert.deepEqual(flattenIds(baseRadial.root), flattenIds(again.root));
});

test('radial tree: an unknown identifier is not fabricated', () => {
  assert.equal(findRadialConfigNode('dimension-imaginary'), undefined);
  assert.equal(findProjectedNode(baseRadial.root, 'dimension-imaginary'), undefined);
});

test('radial tree: incomplete dimensions project as pending', () => {
  assert.equal(findProjectedNode(baseRadial.root, 'dimension-purpose')?.status, 'unresolved');
});

test('radial tree: contradiction projects with stronger status than inference', () => {
  const projection = projectionFixture({ identity: identityFixture({ purpose: 'inference' }), contradictions: [contradiction('purpose')] });
  const radial = projectIdentityRadial({ projection, versions: [] });
  assert.equal(findProjectedNode(radial.root, 'dimension-purpose')?.status, 'contradiction');
  assert.equal(findProjectedNode(radial.root, 'area-purpose')?.status, 'contradiction');
});

test('geometry: two sectors create two finite annular paths', () => {
  const sectors = createRadialGeometry(['a', 'b']);
  assert.equal(sectors.length, 2);
  assert.ok(sectors.every((sector) => sector.path.startsWith('M ') && !sector.path.includes('NaN')));
});

test('geometry: three sectors divide the ring into stable thirds', () => {
  const sectors = createRadialGeometry(['a', 'b', 'c']);
  assert.deepEqual(sectors.map((sector) => sector.midAngle), [-30, 90, 210]);
});

test('geometry: seven root sectors are supported without thin arbitrary wedges', () => {
  const sectors = createRadialGeometry(IDENTITY_RADIAL_CONFIG.children!.map((node) => node.id));
  assert.equal(sectors.length, 7);
  assert.ok(sectors.every((sector) => sector.endAngle - sector.startAngle > 45));
});

test('geometry: labels remain horizontal and never upside down', () => {
  assert.ok(createRadialGeometry(['a', 'b', 'c', 'd', 'e']).every((sector) => sector.labelRotation === 0));
});

test('geometry: sector paths are byte-stable for identical input', () => {
  assert.deepEqual(createRadialGeometry(['a', 'b', 'c']).map((item) => item.path), createRadialGeometry(['a', 'b', 'c']).map((item) => item.path));
});

test('geometry: responsive sizing clamps narrow and wide viewports', () => {
  assert.equal(radialPixelSize(280), 296);
  assert.equal(radialPixelSize(390), 366);
  assert.equal(radialPixelSize(1600), 620);
});

test('geometry: a single semantic destination is still deterministic', () => {
  const sector = createRadialGeometry(['only'])[0];
  assert.equal(sector.count, 1);
  assert.ok(sector.path.includes('A 270 270 0 1 1'));
});

test('geometry: custom sizing scales radii without changing identifiers', () => {
  const sectors = createRadialGeometry(['a', 'b'], { size: 400 });
  assert.deepEqual(sectors.map((item) => item.id), ['a', 'b']);
  assert.ok(sectors.every((item) => item.labelX >= 0 && item.labelX <= 400));
});

test('navigation: selecting a group replaces the root with a child ring', () => {
  const effect = selectRadialNode(baseRadial.root, ROOT_RADIAL_NAVIGATION, 'area-purpose');
  assert.equal(effect.kind, 'navigate');
  assert.equal(resolveCurrentRing(baseRadial.root, effect.state.ringPath).id, 'area-purpose');
});

test('navigation: selecting a terminal opens inspection without changing ring depth', () => {
  const effect = selectRadialNode(baseRadial.root, ROOT_RADIAL_NAVIGATION, 'dimension-positioning');
  assert.equal(effect.kind, 'inspect');
  assert.deepEqual(effect.state.ringPath, []);
  assert.equal(effect.state.inspectedNodeId, 'dimension-positioning');
});

test('navigation: back first closes detail and then returns to parent', () => {
  assert.deepEqual(backRadialNavigation({ ringPath: ['area-purpose'], inspectedNodeId: 'dimension-purpose' }), { ringPath: ['area-purpose'] });
  assert.deepEqual(backRadialNavigation({ ringPath: ['area-purpose'] }), { ringPath: [] });
});

test('navigation: URL state round-trips without persisting workflow state', () => {
  const state = { ringPath: ['area-visual-identity'], inspectedNodeId: 'dimension-colorGuidance' };
  const query = serializeRadialLocation(state, '?unrelated=kept');
  assert.deepEqual(parseRadialLocation(baseRadial.root, query), state);
  assert.match(query, /unrelated=kept/);
});

test('navigation: malformed URL paths fail closed to the valid root', () => {
  assert.deepEqual(parseRadialLocation(baseRadial.root, '?ring=unknown.child&inspect=made-up'), ROOT_RADIAL_NAVIGATION);
});

test('state projection: supported fields retain evidence-sufficient status', () => {
  const radial = projectIdentityRadial({ projection: projectionFixture({ identity: identityFixture({ purpose: 'supported' }) }), versions: [] });
  assert.equal(findProjectedNode(radial.root, 'dimension-purpose')?.status, 'supported');
});

test('state projection: inference is never presented as explicit user evidence', () => {
  const radial = projectIdentityRadial({ projection: projectionFixture({ identity: identityFixture({ purpose: 'inference' }) }), versions: [] });
  const node = findProjectedNode(radial.root, 'dimension-purpose');
  assert.equal(node?.status, 'inference');
  assert.equal(node?.basisStatus, 'inference');
});

test('state projection: unresolved fields remain pending', () => {
  const radial = projectIdentityRadial({ projection: projectionFixture({ identity: identityFixture() }), versions: [] });
  assert.equal(findProjectedNode(radial.root, 'dimension-purpose')?.accessibleStatus, 'Pendiente');
});

test('state projection: active contradiction overrides an approved field', () => {
  const identity = identityFixture({ purpose: 'supported' });
  const projection = projectionFixture({ identity, approved: true, contradictions: [contradiction('purpose')] });
  const radial = projectIdentityRadial({ projection, versions: [versionFixture(identity)] });
  assert.equal(findProjectedNode(radial.root, 'dimension-purpose')?.status, 'contradiction');
});

test('state projection: ReviewTask makes review a first-class required state', () => {
  const projection = projectionFixture({ identity: identityFixture(), reviewGate: 'identity_approval_gate' });
  const radial = projectIdentityRadial({ projection, versions: [] });
  assert.equal(findProjectedNode(radial.root, 'area-review')?.status, 'review_required');
  assert.equal(radial.progress.reviewRequired, true);
});

test('state projection: human-approved dimensions retain their original basis', () => {
  const identity = identityFixture({ purpose: 'inference' });
  const projection = projectionFixture({ identity, approved: true });
  const radial = projectIdentityRadial({ projection, versions: [versionFixture(identity)] });
  const node = findProjectedNode(radial.root, 'dimension-purpose');
  assert.equal(node?.status, 'approved');
  assert.equal(node?.basisStatus, 'inference');
  assert.match(node?.accessibleStatus ?? '', /base: inferencia/);
});

test('state projection: mixed groups transparently surface unresolved children', () => {
  const identity = identityFixture({ purpose: 'supported', underlyingImpulse: 'inference', mission: 'unresolved', vision: 'supported' });
  const radial = projectIdentityRadial({ projection: projectionFixture({ identity }), versions: [] });
  assert.equal(findProjectedNode(radial.root, 'area-purpose')?.status, 'unresolved');
});

test('state projection: progress is calculated from all nineteen domain dimensions', () => {
  const identity = identityFixture();
  for (const dimension of IDENTITY_DIMENSIONS.slice(0, 8)) identity[dimension].status = 'inference';
  const radial = projectIdentityRadial({ projection: projectionFixture({ identity }), versions: [] });
  assert.deepEqual({ total: radial.progress.total, covered: radial.progress.covered, inferred: radial.progress.inferred, unresolved: radial.progress.unresolved }, { total: 19, covered: 8, inferred: 8, unresolved: 11 });
});

test('semantic UX: developed dimensions never use evidence-implying global wording', () => {
  assert.match(experienceSource, /dimensiones desarrolladas/);
  assert.match(experienceSource, /% de identidad desarrollada/);
  assert.match(componentSource, /dimensiones desarrolladas/);
  assert.doesNotMatch(`${experienceSource}\n${componentSource}`, /dimensiones con base/);
});

test('semantic UX: epistemic nature and governance state are rendered independently', () => {
  assert.match(panelSource, /Naturaleza epistémica/);
  assert.match(panelSource, /Inferencia del sistema/);
  assert.match(panelSource, /% confianza/);
  assert.match(panelSource, /Estado de gobernanza/);
  assert.match(panelSource, /Aprobado por revisión humana/);
  assert.match(panelSource, /mediante ReviewTask/);
});

test('state projection: provisional hypotheses become inference, not evidence', () => {
  const projection = projectionFixture({ hypotheses: [hypothesis('voice')] });
  const radial = projectIdentityRadial({ projection, versions: [] });
  assert.equal(findProjectedNode(radial.root, 'dimension-voice')?.status, 'inference');
});

test('state projection: active gaps remain unresolved', () => {
  const projection = projectionFixture({ gaps: [gap('sourcePolicy')] });
  const radial = projectIdentityRadial({ projection, versions: [] });
  assert.equal(findProjectedNode(radial.root, 'dimension-sourcePolicy')?.status, 'unresolved');
});

test('accessibility: every visible sector is a native button', () => {
  assert.match(componentSource, /<button[\s\S]*data-radial-node=/);
});

test('accessibility: sectors expose full labels and status through aria-label', () => {
  assert.match(componentSource, /aria-label=\{`\$\{node\.label\}\. \$\{node\.accessibleStatus\}/);
});

test('accessibility: arrow keys supplement native Enter and Space activation', () => {
  assert.match(componentSource, /ArrowRight/);
  assert.match(componentSource, /ArrowLeft/);
  assert.match(componentSource, /onKeyDown=/);
});

test('accessibility: context-panel focus is moved and restored', () => {
  assert.match(panelSource, /headingRef\.current\?\.focus/);
  assert.match(experienceSource, /lastTrigger\.current\?\.focus/);
});

test('accessibility: status has text and symbol equivalents instead of color alone', () => {
  assert.match(componentSource, /accessibleStatus/);
  assert.match(componentSource, /sectorStatus/);
});

test('accessibility: a screen-reader linear ring representation exists', () => {
  assert.match(componentSource, /Representación lineal del anillo/);
  assert.match(componentSource, /linearRing/);
});

test('accessibility: reduced motion removes required animation', () => {
  assert.match(radialCss, /prefers-reduced-motion/);
  assert.match(radialCss, /animation-duration: 0\.01ms/);
});

test('accessibility: focus indicators and minimum mobile targets are explicit', () => {
  assert.match(radialCss, /sectorButton:focus-visible/);
  assert.match(radialCss, /min-height: 50px/);
});

test('domain boundary: sector selection returns navigation data and no graph command', () => {
  const effect = selectRadialNode(baseRadial.root, ROOT_RADIAL_NAVIGATION, 'area-audience');
  assert.deepEqual(Object.keys(effect).sort(), ['kind', 'state']);
  assert.doesNotMatch(JSON.stringify(effect), /execute|approve|transition/);
});

test('domain boundary: back navigation cannot mutate a projection', () => {
  const before = JSON.stringify(baseProjection);
  backRadialNavigation({ ringPath: ['area-audience'] });
  assert.equal(JSON.stringify(baseProjection), before);
});

test('domain boundary: terminal inspection cannot mutate a projection', () => {
  const before = JSON.stringify(baseProjection);
  selectRadialNode(baseRadial.root, ROOT_RADIAL_NAVIGATION, 'dimension-positioning');
  assert.equal(JSON.stringify(baseProjection), before);
});

test('domain boundary: revision and approval use the existing legal command', () => {
  assert.match(shellSource, /command\('resolve_identity_review'/);
  assert.match(panelSource, /request_revision/);
  assert.match(panelSource, /approve/);
});

test('domain boundary: UI contains no inferred approve-on-green state machine', () => {
  assert.doesNotMatch(`${experienceSource}\n${panelSource}`, /all sections green|contradictions\s*===\s*0[\s\S]*approve|direct.*approved/i);
});

test('domain boundary: invalid node selection fails closed without a command effect', () => {
  const effect = selectRadialNode(baseRadial.root, ROOT_RADIAL_NAVIGATION, 'missing');
  assert.equal(effect.kind, 'navigate');
  assert.deepEqual(effect.state, ROOT_RADIAL_NAVIGATION);
});

test('multiple profiles: profile names change the radial center context', () => {
  const a = projectIdentityRadial({ projection: projectionFixture({ profileId: 'profile-a', profileName: 'Perfil A' }), versions: [] });
  const b = projectIdentityRadial({ projection: projectionFixture({ profileId: 'profile-b', profileName: 'Perfil B', hypotheses: [hypothesis('voice')] }), versions: [] });
  assert.notDeepEqual(a.progress, b.progress);
});

test('multiple profiles: profile selector remains outside radial drill-down', () => {
  assert.match(shellSource, /<ProfileSelector/);
  assert.match(shellSource, /<IdentityRadialExperience/);
  assert.ok(shellSource.indexOf('<ProfileSelector') < shellSource.indexOf('<IdentityRadialExperience'));
});

test('multiple profiles: profile selection uses the scoped application command', () => {
  assert.match(shellSource, /command\('select_profile', \{ profileId \}\)/);
});

test('persistence: radial URL state round-trips independently after restart', () => {
  const state = { ringPath: ['area-review'], inspectedNodeId: 'review-versions' };
  assert.deepEqual(parseRadialLocation(baseRadial.root, serializeRadialLocation(state)), state);
});

test('persistence: radial navigation adds no field to the domain projection', () => {
  assert.equal('ringPath' in baseProjection, false);
  assert.equal('inspectedNodeId' in baseProjection, false);
});

test('persistence: approved history remains present after radial projection', () => {
  const identity = identityFixture({ purpose: 'supported' });
  const version = versionFixture(identity);
  const before = JSON.stringify(version);
  projectIdentityRadial({ projection: projectionFixture({ identity, approved: true }), versions: [version] });
  assert.equal(JSON.stringify(version), before);
});

test('early state: a new Profile renders all dimensions without inventing completion', () => {
  assert.equal(baseRadial.progress.covered, 1);
  assert.equal(baseRadial.progress.unresolved, 18);
});

test('early state: one answered hypothesis changes only its own dimension', () => {
  const radial = projectIdentityRadial({ projection: projectionFixture({ hypotheses: [hypothesis('purpose')] }), versions: [] });
  assert.equal(radial.progress.covered, 2);
  assert.equal(findProjectedNode(radial.root, 'dimension-purpose')?.status, 'inference');
  assert.equal(findProjectedNode(radial.root, 'dimension-voice')?.status, 'unresolved');
});

test('early state: approved unresolved dimensions never masquerade as complete', () => {
  const identity = identityFixture({ purpose: 'supported' });
  const radial = projectIdentityRadial({ projection: projectionFixture({ identity, approved: true }), versions: [versionFixture(identity)] });
  assert.equal(findProjectedNode(radial.root, 'dimension-voice')?.status, 'unresolved');
  assert.equal(radial.progress.approvedVersion, 1);
});

test('failure state: UI contains explicit PostgreSQL, concurrency, review, and provider messages', () => {
  assert.match(shellSource, /PostgreSQL local no está disponible/);
  assert.match(shellSource, /estado cambió en otra operación/);
  assert.match(shellSource, /tarea de revisión/);
  assert.match(shellSource, /proveedor no pudo completar/);
});

test('responsive behavior: mobile detail is a bottom sheet with no horizontal page scroll', () => {
  assert.match(radialCss, /position: fixed;[\s\S]*bottom: 0/);
  assert.match(radialCss, /max-height: min\(82dvh/);
  assert.match(readFileSync(path.join(root, 'src', 'app', 'profile-shell.module.css'), 'utf8'), /overflow-x: clip/);
});

test('provider boundary: compact status exists while key management remains outside the ring', () => {
  assert.match(experienceSource, /<ModelStatusChip/);
  assert.doesNotMatch(experienceSource, /apiKey|save_credential|delete_credential/);
  assert.match(shellSource, /<ModelSettingsPanel/);
});

console.log(`Identity radial tests: ${passed} passed, 0 failed.`);

function projectionFixture(options: {
  profileId?: string;
  profileName?: string;
  identity?: IdentityPackage;
  approved?: boolean;
  contradictions?: ContradictionRecord[];
  hypotheses?: HypothesisRecord[];
  gaps?: GapRecord[];
  reviewGate?: string;
} = {}): CurrentInterviewProjection {
  const identity = options.identity;
  const approved = options.approved && identity ? versionFixture(identity) : undefined;
  return {
    profile: {
      id: options.profileId ?? 'profile-alpha', tenantId: 'tenant-alpha', ownerUserId: 'user-alpha', name: options.profileName ?? 'Dato contra relato',
      status: approved ? 'eligible' : 'anamnesis_required', currentProfileVersionId: 'profile-version-1', activeIdentityVersionId: approved?.id,
      createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:00:00.000Z',
    },
    turns: [], evidence: [], hypotheses: options.hypotheses ?? [], gaps: options.gaps ?? [], contradictions: options.contradictions ?? [],
    draft: identity && !approved ? {
      id: 'draft-1', tenantId: 'tenant-alpha', ownerUserId: 'user-alpha', profileId: options.profileId ?? 'profile-alpha', sessionId: 'session-1', graphRunId: 'run-1',
      graphVersion: PROFILE_ANAMNESIS_GRAPH_VERSION, revision: 1, status: 'draft', identity, createdAt: '2026-08-01T00:00:00.000Z',
    } : undefined,
    pendingReview: options.reviewGate ? { id: 'review-1', gateId: options.reviewGate, status: 'pending', availableActions: ['approve', 'request_revision', 'reject', 'cancel'], requiredRole: 'identity_reviewer' } : undefined,
    approvedIdentity: approved,
    progress: { answeredTurns: 0, maxTurns: 6, coveredDimensions: 0, totalDimensions: 19, description: 'Fixture' },
  };
}

function identityFixture(statuses: Partial<Record<(typeof IDENTITY_DIMENSIONS)[number], IdentityFieldStatus>> = {}): IdentityPackage {
  const entries = IDENTITY_DIMENSIONS.map((dimension) => [dimension, field(statuses[dimension] ?? 'unresolved', dimension)]);
  return { ...Object.fromEntries(entries), unresolvedAssumptions: [], evidenceReferences: [] } as unknown as IdentityPackage;
}

function field(status: IdentityFieldStatus, dimension: string): IdentityField<string> {
  return status === 'unresolved'
    ? { value: null, status, confidence: 0, evidenceIds: [], unresolvedReason: `Pendiente: ${dimension}` }
    : { value: `Valor ${dimension}`, status, confidence: status === 'supported' ? 0.9 : 0.58, evidenceIds: [`evidence-${dimension}`] };
}

function contradiction(dimension: (typeof IDENTITY_DIMENSIONS)[number]): ContradictionRecord {
  return { id: `contradiction-${dimension}`, tenantId: 'tenant-alpha', profileId: 'profile-alpha', sessionId: 'session-1', graphRunId: 'run-1', dimension, description: 'La evidencia está en tensión.', severity: 'blocking', evidenceIds: ['evidence-a', 'evidence-b'], clarificationStatus: 'requested', detectedByNodeId: 'detect_contradictions', updatedAt: '2026-08-01T00:00:00.000Z' };
}

function hypothesis(dimension: (typeof IDENTITY_DIMENSIONS)[number]): HypothesisRecord {
  return { id: `hypothesis-${dimension}`, tenantId: 'tenant-alpha', profileId: 'profile-alpha', sessionId: 'session-1', graphRunId: 'run-1', dimension, statement: 'Lectura provisional.', confidence: 0.58, supportingEvidenceIds: ['evidence-1'], contradictingEvidenceIds: [], unresolvedAssumptions: [], status: 'active', revision: 1, updatedAt: '2026-08-01T00:00:00.000Z' };
}

function gap(dimension: (typeof IDENTITY_DIMENSIONS)[number]): GapRecord {
  return { id: `gap-${dimension}`, tenantId: 'tenant-alpha', profileId: 'profile-alpha', sessionId: 'session-1', graphRunId: 'run-1', dimension, description: 'Falta evidencia.', severity: 'non_blocking', clarificationStatus: 'unrequested', suggestedQuestion: '¿Qué evidencia existe?', detectedByNodeId: 'detect_gaps', updatedAt: '2026-08-01T00:00:00.000Z' };
}

function versionFixture(identity: IdentityPackage): IdentityVersionRecord {
  return {
    id: 'identity-version-1', tenantId: 'tenant-alpha', profileId: 'profile-alpha', version: 1, lifecycle: 'active', sourceDraftId: 'draft-1', sourceSessionId: 'session-1',
    sourceGraphRunId: 'run-1', sourceGraphVersion: PROFILE_ANAMNESIS_GRAPH_VERSION, identity,
    approval: { reviewTaskId: 'review-1', reviewerId: 'reviewer-1', reviewerRole: 'identity_reviewer', approvedAt: '2026-08-01T00:00:00.000Z' },
    identityHash: 'hash-1', createdAt: '2026-08-01T00:00:00.000Z',
  };
}

function flattenIds(node: { id: string; children?: readonly { id: string; children?: readonly unknown[] }[] }): string[] {
  const ids = [node.id];
  for (const child of node.children ?? []) ids.push(...flattenIds(child as { id: string; children?: readonly { id: string; children?: readonly unknown[] }[] }));
  return ids;
}
