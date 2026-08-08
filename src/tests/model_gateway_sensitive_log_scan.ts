import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const serverFiles = [
  'src/lib/model-gateway/adapters.ts',
  'src/lib/model-gateway/anamnesis.ts',
  'src/lib/model-gateway/configurationService.ts',
  'src/lib/model-gateway/defaultPolicy.ts',
  'src/lib/model-gateway/gateway.ts',
  'src/lib/model-gateway/liveValidation.ts',
  'src/lib/model-gateway/openRouter.ts',
  'src/lib/model-gateway/contextSelection.ts',
  'src/lib/model-gateway/runtime.ts',
  'src/lib/model-gateway/secrets.ts',
  'src/app/api/model-settings/route.ts',
  'src/app/api/alpha-live/route.ts',
];

async function main(): Promise<void> {
  for (const relative of serverFiles) {
    const source = await readFile(path.join(process.cwd(), relative), 'utf8');
    assert.doesNotMatch(source, /console\.(?:log|info|warn|error)\s*\(/, `${relative} must not log model or credential data`);
    assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie/, `${relative} must not use browser storage`);
  }

  const client = await readFile(path.join(process.cwd(), 'src/app/model-settings-panel.tsx'), 'utf8');
  assert.match(client, /type="password"/);
  assert.match(client, /autoComplete="new-password"/);
  assert.match(client, /setApiKey\(''\)/);
  assert.doesNotMatch(client, /localStorage|sessionStorage|document\.cookie|URLSearchParams/);

  const handlers = await readFile(path.join(process.cwd(), 'src/lib/profile-anamnesis/handlers.ts'), 'utf8');
  assert.doesNotMatch(handlers, /apiKey|credential|ciphertext|prompt\.untrustedData/);
  assert.match(handlers, /provider: metadata\.provider/);
  assert.match(handlers, /model: metadata\.model/);
  assert.match(handlers, /reconciledCostMicros/);

  const api = await readFile(path.join(process.cwd(), 'src/app/api/model-settings/route.ts'), 'utf8');
  assert.match(api, /saveCredential/);
  assert.doesNotMatch(api, /return NextResponse\.json\([^\n]*apiKey/);
  assert.doesNotMatch(api, /`[^`]*\$\{body\./, 'request-body values must not be reflected into model-settings errors');

  const migrations = await Promise.all([
    '0005_p3_ai_002_live_validation.sql',
    '0006_p3_ai_002_provider_diagnostics.sql',
    '0007_p3_ai_002a_zero_cost_policy.sql',
  ].map((name) => readFile(path.join(process.cwd(), 'db/migrations/profile-anamnesis', name), 'utf8')));
  for (const migration of migrations) {
    assert.doesNotMatch(migration, /prompt_json|output_json|credential_id|api_key|ciphertext|authorization_header/);
  }

  console.log('[PASS] model gateway sensitive scan: browser storage, server logs, live audits, graph events, and API responses exclude raw credentials');
}

void main();
