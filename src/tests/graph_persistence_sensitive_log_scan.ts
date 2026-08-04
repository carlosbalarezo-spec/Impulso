import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';

const telemetryPath = path.join(process.cwd(), 'src', 'lib', 'graph-kernel', 'persistence', 'telemetry.ts');
const telemetrySource = fs.readFileSync(telemetryPath, 'utf-8');

const requiredRedactions = [
  'apiKey',
  'authorization',
  'input',
  'output',
  'password',
  'secret',
  'state',
  'token',
];

for (const key of requiredRedactions) {
  assert.match(telemetrySource, new RegExp(`['"]${key}['"]`), `Missing default redaction key ${key}`);
}

assert.doesNotMatch(telemetrySource, /console\.(log|info|warn|error)\(/, 'Telemetry implementation must not write raw console logs');
assert.match(telemetrySource, /redactJson\(event\.payload\)/, 'Event payloads must be redacted before logging');

console.log('[PASS] sensitive log scan: telemetry redacts sensitive payload fields by default');
