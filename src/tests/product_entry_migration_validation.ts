import assert from 'assert/strict';
import { readFileSync } from 'fs';

const sql = readFileSync('db/migrations/profile-anamnesis/0012_product_entry_auth_storage.sql', 'utf8');
const runner = readFileSync('src/lib/profile-anamnesis/postgresMigrations.ts', 'utf8');
assert.match(sql, /CREATE TABLE impulso_users/);
assert.match(sql, /CREATE TABLE impulso_external_identities/);
assert.match(sql, /CREATE TABLE impulses/);
assert.match(sql, /CREATE TABLE impulse_memberships/);
assert.match(sql, /CREATE TABLE impulse_profiles/);
assert.match(sql, /CREATE TABLE impulso_auth_sessions/);
assert.match(sql, /CREATE TABLE impulse_file_manifests/);
assert.match(sql, /CREATE TABLE legacy_profile_claims/);
assert.match(sql, /ownership_status IN \('CLAIMED', 'UNCLAIMED'\)/);
assert.match(sql, /pending_owner_verification/);
assert.doesNotMatch(sql, /access_token|refresh_token|firebase_token|google_token/i);
assert.match(runner, /0012_product_entry_auth_storage/);
console.log('Product entry migration validation: 12 passed, 0 failed.');
