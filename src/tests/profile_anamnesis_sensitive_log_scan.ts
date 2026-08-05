import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';

const telemetry = fs.readFileSync(
  path.join(process.cwd(), 'src', 'lib', 'graph-kernel', 'persistence', 'telemetry.ts'),
  'utf8',
);
const handlers = fs.readFileSync(
  path.join(process.cwd(), 'src', 'lib', 'profile-anamnesis', 'handlers.ts'),
  'utf8',
);

for (const key of ['answer', 'content', 'excerpt', 'notes', 'prompt', 'response', 'text']) {
  assert.match(telemetry, new RegExp(`['"]${key}['"]`), `Missing Phase 3 redaction key: ${key}`);
}
assert.match(telemetry, /redactJson\(event\.payload\)/);
assert.doesNotMatch(telemetry, /console\.(log|info|warn|error)\(/);
assert.doesNotMatch(handlers, /console\.(log|info|warn|error)\(/);
assert.match(handlers, /injectionLikeContentDetected/);

console.log('[PASS] sensitive log scan: Phase 3 interview content is redacted and handlers emit no raw console logs');
