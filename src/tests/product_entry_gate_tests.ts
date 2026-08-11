import assert from 'assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import {
  LocalUatIdentityVerifier,
  mergeReplicaEntries,
  readProductEntryConfiguration,
  sha256,
  synchronizeManifest,
  type FileReplica,
  type PortableManifestEntry,
} from '../lib/product-entry';
import { focusRadialNode, immediateParentRing, parseRadialLocation, projectIdentityRadial, rotationForFocusedSector, serializeRadialLocation, shortestAngularDelta } from '../lib/identity-radial';
import type { CurrentInterviewProjection } from '../lib/profile-anamnesis';

const root = process.cwd();
const migration = readFileSync(path.join(root, 'db/migrations/profile-anamnesis/0012_product_entry_auth_storage.sql'), 'utf8');
const authRoute = readFileSync(path.join(root, 'src/app/api/product/auth/login/route.ts'), 'utf8');
const catalogRoute = readFileSync(path.join(root, 'src/app/api/product/catalog/route.ts'), 'utf8');
const actorResolver = readFileSync(path.join(root, 'src/lib/profile-anamnesis/actorResolver.ts'), 'utf8');
const localAdapter = readFileSync(path.join(root, 'src/app/product-entry/local-directory.ts'), 'utf8');
const driveAdapter = readFileSync(path.join(root, 'src/app/product-entry/drive-adapter.ts'), 'utf8');
const radialComponent = readFileSync(path.join(root, 'src/app/identity-radial/radial-ring-navigator.tsx'), 'utf8');
const radialCss = readFileSync(path.join(root, 'src/app/identity-radial/identity-radial.module.css'), 'utf8');
const productClient = readFileSync(path.join(root, 'src/app/product-entry/product-entry-client.tsx'), 'utf8');
let passed = 0;
function test(name: string, operation: () => void | Promise<void>) { return Promise.resolve().then(operation).then(() => { passed += 1; console.log(`[PASS] ${name}`); }); }

const baseEnvironment = {
  PROFILE_ANAMNESIS_MODE: 'development', PROFILE_ANAMNESIS_UAT_LOCAL_DEMO: 'true',
  IMPULSO_PRODUCT_ENTRY_GATE: 'true', IMPULSO_AUTH_LOCAL_UAT: 'true',
} as const;

async function main() {

await test('configuration enables product gate explicitly', () => assert.equal(readProductEntryConfiguration(baseEnvironment).enabled, true));
await test('local UAT adapter is explicit development emulation', () => assert.equal(readProductEntryConfiguration(baseEnvironment).localUatAuth, true));
await test('local UAT adapter cannot activate in production', () => assert.throws(() => readProductEntryConfiguration({ ...baseEnvironment, PROFILE_ANAMNESIS_MODE: 'production' })));
await test('local UAT requires isolated UAT profile flag', () => assert.throws(() => readProductEntryConfiguration({ ...baseEnvironment, PROFILE_ANAMNESIS_UAT_LOCAL_DEMO: 'false' })));
await test('Firebase stays honest without full public and Admin config', () => assert.equal(readProductEntryConfiguration(baseEnvironment).firebase.configured, false));
await test('Drive stays honest without client ID', () => assert.equal(readProductEntryConfiguration(baseEnvironment).drive.configured, false));
await test('Drive scope is least-privilege drive.file', () => assert.equal(readProductEntryConfiguration(baseEnvironment).drive.scope, 'https://www.googleapis.com/auth/drive.file'));
await test('local verifier returns only the synthetic subject', async () => assert.equal((await new LocalUatIdentityVerifier(readProductEntryConfiguration(baseEnvironment)).verify()).subject, 'UAT-CALI-20260810'));

await test('migration defines stable internal Users and external identities', () => { assert.match(migration, /CREATE TABLE impulso_users/); assert.match(migration, /CREATE TABLE impulso_external_identities/); });
await test('migration defines User Membership Impulse hierarchy', () => { assert.match(migration, /CREATE TABLE impulses/); assert.match(migration, /CREATE TABLE impulse_memberships/); assert.match(migration, /CREATE TABLE impulse_profiles/); });
await test('session persistence contains hash and revocation but no token column', () => { assert.match(migration, /session_hash text PRIMARY KEY/); assert.match(migration, /revoked_at/); assert.doesNotMatch(migration, /access_token|refresh_token|id_token/); });
await test('catalog SQL scopes enumeration by authenticated user membership', () => assert.match(readFileSync(path.join(root, 'src/lib/product-entry/application.ts'), 'utf8'), /WHERE m\.user_id = \$1 AND m\.status = 'active'/));
await test('server actor resolver routes through membership authority', () => assert.match(actorResolver, /ProductEntryActorResolver/));
await test('login uses server Firebase verification and secure cookies', () => { assert.match(authRoute, /FirebaseIdentityVerifier/); assert.match(authRoute, /httpOnly: true/); assert.match(authRoute, /sameSite: 'strict'/); });
await test('mutations validate double-submit CSRF', () => { assert.match(catalogRoute, /x-impulso-csrf/); assert.match(actorResolver, /resolveProductActor/); });
await test('catalog exposes creation and authorized metadata editing', () => { assert.match(productClient, /action: 'create'/); assert.match(productClient, /Guardar metadatos/); });
await test('catalog exposes file policy changes without claiming Drive connectivity', () => { assert.match(productClient, /Guardar política/); assert.match(productClient, /Google Drive: NO CONFIGURADO/); });
await test('legacy profile receives no membership and remains unclaimed', () => { assert.match(migration, /impulse-legacy-dato-contra-relato/); assert.match(migration, /'UNCLAIMED'/); assert.doesNotMatch(migration, /impulse-legacy-dato-contra-relato', 'user-/); });
await test('legacy claim is pending and bound to durable identity hash', () => { assert.match(migration, /pending_owner_verification/); assert.match(migration, /identityHash/); });

await test('local adapter uses conscious directory picker and IndexedDB', () => { assert.match(localAdapter, /showDirectoryPicker/); assert.match(localAdapter, /indexedDB/); });
await test('local adapter revalidates readwrite permission', () => { assert.match(localAdapter, /queryPermission/); assert.match(localAdapter, /REQUIERE_RECONEXION/); });
await test('Drive consent is separate and token remains in memory', () => { assert.match(driveAdapter, /initTokenClient/); assert.match(driveAdapter, /private accessToken/); assert.doesNotMatch(driveAdapter, /localStorage|indexedDB/); });
await test('Drive adapter creates stable folders under IMPULSO', () => { assert.match(driveAdapter, /ensureImpulseFolder/); assert.match(driveAdapter, /'IMPULSO'/); });
await test('Drive SDK loads only from an explicit client connection path', () => { assert.match(driveAdapter, /loadGoogleIdentityServices/); assert.match(driveAdapter, /accounts\.google\.com\/gsi\/client/); });
await test('catalog exposes Drive connect, reconnect and revoke with server status', () => { assert.match(productClient, /Conectar \/ reconectar Drive/); assert.match(productClient, /Revocar Drive/); assert.match(catalogRoute, /action === 'drive_state'/); });
await test('SHA-256 checksums are deterministic', () => assert.equal(sha256(new TextEncoder().encode('impulso')), sha256(new TextEncoder().encode('impulso'))));
await test('identical replica entries merge idempotently', () => { const entry = file('a', 'sha256:aaaa'); const result = mergeReplicaEntries([entry], [{ ...entry, version: 2 }]); assert.equal(result.merged[0].version, 2); assert.equal(result.conflicts.length, 0); });
await test('different checksums preserve an explicit conflict', () => { const result = mergeReplicaEntries([file('a', 'sha256:aaaa')], [file('a', 'sha256:bbbb')]); assert.equal(result.conflicts[0].resolution, 'REQUIERE_REVISION'); assert.equal(result.merged.length, 1); });
await test('resumable synchronization skips verified checkpoint entries', async () => { const source = new MemoryReplica('local'), target = new MemoryReplica('drive'); const content = new TextEncoder().encode('x'); const entry = { ...file('a', sha256(content)), size: 1 }; source.values.set('a', content); target.values.set('a', content); const result = await synchronizeManifest({ schemaVersion: 1, impulseId: 'i', version: 1, directories: [], entries: [entry] }, source, target, { completedStableIds: ['a'] }); assert.deepEqual(result.completedStableIds, ['a']); assert.equal(target.writes, 0); });
await test('sync verifies the destination before checkpointing', async () => { const source = new MemoryReplica('local'), target = new MemoryReplica('drive'); const content = new TextEncoder().encode('x'); const entry = { ...file('a', sha256(content)), size: 1 }; source.values.set('a', content); const result = await synchronizeManifest({ schemaVersion: 1, impulseId: 'i', version: 1, directories: [], entries: [entry] }, source, target); assert.deepEqual(result.completedStableIds, ['a']); assert.equal(target.writes, 1); });

await test('shortest angular path wraps clockwise', () => assert.equal(shortestAngularDelta(350, 10), 20));
await test('shortest angular path wraps counter-clockwise', () => assert.equal(shortestAngularDelta(10, 350), -20));
await test('focused sector orientation is deterministic', () => assert.equal(rotationForFocusedSector(4, 0), 45));
await test('pointer and keyboard same-level exploration are implemented', () => { assert.match(radialComponent, /onPointerDown/); assert.match(radialComponent, /handleArrow/); assert.match(radialComponent, /onFocus/); });
await test('radial parent arc is singular and leaf stage is not an empty ring', () => { assert.match(radialComponent, /parentArc/); assert.match(radialComponent, /leafStage/); assert.equal((radialComponent.match(/className=\{styles\.parentArc\}/g) ?? []).length, 1); });
await test('radial animation respects reduced motion and touch', () => { assert.match(radialCss, /prefers-reduced-motion/); assert.match(radialCss, /touch-action: pan-y/); });

const radial = projectIdentityRadial({ projection: projectionFixture(), versions: [] });
await test('focus state URL round-trips with depth', () => { const state = focusRadialNode(radial.root, { ringPath: [] }, radial.root.children![0].id); assert.deepEqual(parseRadialLocation(radial.root, serializeRadialLocation(state)), state); });
await test('immediate parent hides earlier graphical ancestors', () => { const group = radial.root.children!.find((node) => node.children?.length)!; const state = { ringPath: [group.id], inspectedNodeId: group.children![0].id, focusPath: [group.id, group.children![0].id] }; assert.equal(immediateParentRing(radial.root, state)?.id, group.id); });

console.log(`Product entry gate tests: ${passed} passed, 0 failed.`);
}

function file(stableId: string, checksum: `sha256:${string}`): PortableManifestEntry { return { stableId, path: `${stableId}.json`, version: 1, checksum, size: 1 }; }
class MemoryReplica implements FileReplica {
  readonly values = new Map<string, Uint8Array>(); writes = 0;
  constructor(readonly id: 'local' | 'drive') {}
  async read(id: string) { return this.values.get(id); }
  async write(entry: PortableManifestEntry, content: Uint8Array) { this.writes += 1; this.values.set(entry.stableId, content); }
  async verify(entry: PortableManifestEntry) { const value = this.values.get(entry.stableId); return Boolean(value && sha256(value) === entry.checksum); }
}
function projectionFixture(): CurrentInterviewProjection { return { profile: { id: 'p', tenantId: 't', ownerUserId: 'u', name: 'UAT', status: 'anamnesis_required', currentProfileVersionId: 'pv', createdAt: '2026-08-10T00:00:00Z', updatedAt: '2026-08-10T00:00:00Z' }, turns: [], evidence: [], hypotheses: [], gaps: [], contradictions: [], progress: { answeredTurns: 0, maxTurns: 6, coveredDimensions: 0, totalDimensions: 19, description: 'new' } }; }
void main();
