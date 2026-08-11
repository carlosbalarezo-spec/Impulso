import assert from 'assert/strict';
import { readFileSync } from 'fs';

const files = [
  'src/lib/product-entry/auth.ts',
  'src/lib/product-entry/configuration.ts',
  'src/lib/product-entry/application.ts',
  'src/lib/product-entry/fileRepository.ts',
  'src/app/api/product/auth/config/route.ts',
  'src/app/api/product/auth/login/route.ts',
  'src/app/api/product/auth/logout/route.ts',
  'src/app/api/product/catalog/route.ts',
  'src/app/product-entry/product-entry-client.tsx',
  'src/app/product-entry/drive-adapter.ts',
  'src/app/product-entry/local-directory.ts',
  'db/migrations/profile-anamnesis/0012_product_entry_auth_storage.sql',
];
const source = files.map((file) => readFileSync(file, 'utf8')).join('\n');

assert.doesNotMatch(source, /console\.(?:log|info|warn|error)/);
assert.doesNotMatch(source, /AIza[0-9A-Za-z_-]{30,}/);
assert.doesNotMatch(source, /-----BEGIN (?:RSA |EC |)PRIVATE KEY-----/);
assert.doesNotMatch(source, /(?:access|refresh|id)_token\s+(?:text|varchar|jsonb)/i);
assert.doesNotMatch(readFileSync('src/app/product-entry/drive-adapter.ts', 'utf8'), /localStorage|sessionStorage|indexedDB/);
assert.doesNotMatch(readFileSync('src/app/api/product/auth/config/route.ts', 'utf8'), /privateKey|clientEmail|FIREBASE_PRIVATE_KEY/);
assert.match(readFileSync('src/lib/product-entry/auth.ts', 'utf8'), /verifyIdToken\(idToken, true\)/);
assert.match(readFileSync('src/lib/product-entry/auth.ts', 'utf8'), /session_hash/);
assert.match(readFileSync('src/lib/product-entry/auth.ts', 'utf8'), /timingSafeEqual/);
assert.match(readFileSync('src/app/api/product/auth/login/route.ts', 'utf8'), /httpOnly: true/);
assert.match(readFileSync('src/app/api/product/catalog/route.ts', 'utf8'), /assertCsrf/);

console.log('Product entry sensitive/security scan: 11 passed, 0 failed.');
