import assert from 'assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { NextRequest } from 'next/server';
import { GraphKernelError } from '../lib/graph-kernel';
import {
  ALPHA_DEMO_OWNER,
  ALPHA_DEMO_REVIEWER,
  UAT_DEMO_OWNER,
  UAT_DEMO_REVIEWER,
  createActorResolver,
  readProfileAnamnesisConfiguration,
} from '../lib/profile-anamnesis';

const root = process.cwd();
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const scripts = fs.readdirSync(path.join(root, 'scripts', 'alpha'))
  .filter((name) => name.endsWith('.ps1'))
  .map((name) => ({ name, source: read(path.join('scripts', 'alpha', name)) }));
const common = read(path.join('scripts', 'alpha', 'common.ps1'));
const setup = read(path.join('scripts', 'alpha', 'setup.ps1'));
const start = read(path.join('scripts', 'alpha', 'start.ps1'));
const stop = read(path.join('scripts', 'alpha', 'stop.ps1'));
const reset = read(path.join('scripts', 'alpha', 'reset.ps1'));
const packageJson = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

async function main(): Promise<void> {
  assert.deepEqual(
    ['setup', 'start', 'status', 'stop', 'reset', 'smoke'].map((name) => packageJson.scripts[`alpha:${name}`] !== undefined),
    [true, true, true, true, true, true],
  );
  pass('all required Windows operator commands are registered');
  assert.deepEqual(
    ['status', 'smoke', 'report'].map((name) => packageJson.scripts[`alpha:live:${name}`] !== undefined),
    [true, true, true],
  );
  pass('all opt-in Alpha live validation commands are registered');

  assert.match(common, /127\.0\.0\.1:\$\(\$Settings\.DatabasePort\):5432/);
  assert.match(start, /Start-Process[\s\S]*-WindowStyle Hidden/);
  assert.match(read(path.join('scripts', 'alpha', 'web.ps1')), /--hostname 127\.0\.0\.1/);
  assert.match(common, /--pull never/);
  assert.match(common, /PROFILE_ANAMNESIS_DETERMINISTIC_MODEL_DEMO = 'true'/);
  assert.match(common, /PROFILE_ANAMNESIS_UAT_LOCAL_DEMO = 'true'/);
  pass('PostgreSQL and web bindings are loopback-only and setup never pulls implicitly');

  assert.match(common, /RandomNumberGenerator/);
  assert.match(common, /\.alpha/);
  assert.match(read('.gitignore'), /\/\.alpha\//);
  assert.doesNotMatch(common, /postgresql:\/\/impulso_alpha:[^$\r\n]+@/);
  pass('local credentials are generated at setup time and ignored by Git');

  assert.match(common, /if \(-not \(Test-AlphaContainerExists \$Settings\)\)/);
  assert.match(common, /if \(-not \(Test-AlphaVolumeExists \$Settings\)\)/);
  assert.match(setup, /Invoke-AlphaMigrations \$settings 'apply'/);
  assert.match(setup, /Invoke-AlphaMigrations \$settings 'validate'/);
  pass('clean and repeated setup are idempotent and validate migrations');

  assert.match(common, /running\|healthy/);
  assert.match(common, /did not become healthy/);
  assert.match(common, /Docker Desktop is not running/);
  assert.match(common, /does not start or repair Docker automatically/);
  pass('Docker absence and PostgreSQL health failure are reported explicitly');

  assert.doesNotMatch(stop, /volume rm|container rm|system prune/);
  assert.match(stop, /volume was preserved/);
  assert.match(reset, /if \(-not \$confirm\)/);
  assert.match(reset, /Assert-AlphaContainerOwnership/);
  assert.match(reset, /Assert-AlphaVolumeOwnership/);
  assert.match(reset, /docker container rm --force \$settings\.ContainerName/);
  assert.match(reset, /docker volume rm \$settings\.VolumeName/);
  pass('stop preserves data and reset is confirmation-gated to owned Alpha resources');

  const refusal = spawnSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.join(root, 'scripts', 'alpha', 'reset.ps1'),
  ], { cwd: root, encoding: 'utf8' });
  assert.equal(refusal.status, 64);
  assert.match(`${refusal.stdout}\n${refusal.stderr}`, /Refusing to reset Alpha data/);
  pass('alpha:reset refuses before Docker access when confirmation is absent');

  confirmedResetSimulation();
  pass('confirmed reset simulation removes and recreates only exact owned Alpha resources');

  for (const { name, source } of scripts) {
    assert.doesNotMatch(source, /data[\\/]media|lanzar_impulso\.bat|["']public[\\/]/i, name);
    assert.doesNotMatch(source, /n8n|docker\s+(?:stop|rm|restart)\s+\$?\([^)]*docker\s+ps/i, name);
    assert.doesNotMatch(source, /docker\s+system\s+prune|docker\s+volume\s+prune/i, name);
    assert.doesNotMatch(source, /p3og_/i, name);
  }
  pass('Alpha scripts cannot address protected artifacts, P3-OG schemas, n8n, or bulk Docker resources');

  assert.throws(
    () => readProfileAnamnesisConfiguration({
      PROFILE_ANAMNESIS_MODE: 'development',
      PROFILE_ANAMNESIS_PERSISTENCE: 'memory',
      PROFILE_ANAMNESIS_DEVELOPMENT_DEMO: 'true',
      PROFILE_ANAMNESIS_ALPHA_LOCAL_DEMO: 'true',
    }),
    (error: unknown) => error instanceof GraphKernelError
      && error.code === 'INVALID_PROFILE_ANAMNESIS_CONFIGURATION',
  );
  assert.throws(
    () => readProfileAnamnesisConfiguration({
      PROFILE_ANAMNESIS_MODE: 'development',
      PROFILE_ANAMNESIS_PERSISTENCE: 'postgres',
      PROFILE_ANAMNESIS_DATABASE_URL: 'postgresql://local.invalid/alpha',
      PROFILE_ANAMNESIS_DEVELOPMENT_DEMO: 'false',
      PROFILE_ANAMNESIS_ALPHA_LOCAL_DEMO: 'true',
    }),
    (error: unknown) => error instanceof GraphKernelError
      && error.code === 'INVALID_PROFILE_ANAMNESIS_CONFIGURATION',
  );
  const alphaConfiguration = readProfileAnamnesisConfiguration({
    PROFILE_ANAMNESIS_MODE: 'development',
    PROFILE_ANAMNESIS_PERSISTENCE: 'postgres',
    PROFILE_ANAMNESIS_DATABASE_URL: 'postgresql://local.invalid/alpha',
    PROFILE_ANAMNESIS_DEVELOPMENT_DEMO: 'true',
    PROFILE_ANAMNESIS_ALPHA_LOCAL_DEMO: 'true',
    PROFILE_ANAMNESIS_MIGRATION_MODE: 'validate',
  });
  assert.equal(alphaConfiguration.persistence, 'postgres');
  assert.equal(alphaConfiguration.alphaLocalDemo, true);
  pass('Alpha configuration refuses memory fallback and requires the explicit server demo actor');

  const injectedActorRequest = new NextRequest('http://127.0.0.1/api/profile-anamnesis', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      actor: { tenantId: 'attacker-tenant', userId: 'attacker-user', roles: ['identity_reviewer'] },
    }),
  });
  const resolver = createActorResolver(alphaConfiguration);
  assert.deepEqual(await resolver.resolve(injectedActorRequest, 'owner'), ALPHA_DEMO_OWNER);
  assert.deepEqual(await resolver.resolve(injectedActorRequest, 'reviewer'), ALPHA_DEMO_REVIEWER);
  assert.equal(ALPHA_DEMO_OWNER.tenantId, ALPHA_DEMO_REVIEWER.tenantId);
  pass('Alpha owner and reviewer remain server-owned in one isolated tenant');

  const uatConfiguration = readProfileAnamnesisConfiguration({
    PROFILE_ANAMNESIS_MODE: 'development',
    PROFILE_ANAMNESIS_PERSISTENCE: 'postgres',
    PROFILE_ANAMNESIS_DATABASE_URL: 'postgresql://local.invalid/alpha',
    PROFILE_ANAMNESIS_DEVELOPMENT_DEMO: 'true',
    PROFILE_ANAMNESIS_ALPHA_LOCAL_DEMO: 'true',
    PROFILE_ANAMNESIS_UAT_LOCAL_DEMO: 'true',
  });
  const uatResolver = createActorResolver(uatConfiguration);
  assert.deepEqual(await uatResolver.resolve(injectedActorRequest, 'owner'), UAT_DEMO_OWNER);
  assert.deepEqual(await uatResolver.resolve(injectedActorRequest, 'reviewer'), UAT_DEMO_REVIEWER);
  assert.equal(UAT_DEMO_OWNER.tenantId, 'UAT-CALI-20260810');
  assert.equal(UAT_DEMO_OWNER.tenantId, UAT_DEMO_REVIEWER.tenantId);
  assert.notEqual(UAT_DEMO_OWNER.tenantId, ALPHA_DEMO_OWNER.tenantId);
  pass('UAT uses an explicit server-owned tenant and cannot inherit the preserved Alpha profile');

  const route = read(path.join('src', 'app', 'api', 'profile-anamnesis', 'route.ts'));
  assert.doesNotMatch(route, /body\.(?:actor|tenantId|userId|roles)/);
  assert.match(route, /interviewEngine: 'deterministic_demo_or_byok'/);
  const healthRoute = read(path.join('src', 'app', 'api', 'profile-anamnesis', 'health', 'route.ts'));
  assert.match(healthRoute, /persistence: configuration\.persistence/);
  assert.match(healthRoute, /interviewEngine: 'deterministic_demo_or_byok'/);
  const client = read(path.join('src', 'app', 'profile-anamnesis-client.tsx'));
  const configurationPanel = read(path.join('src', 'app', 'identity-configuration-panel.tsx'));
  assert.match(route, /Alpha 0\.3 Live Intelligence Pilot/);
  assert.match(client, /persistenceLabel\(state\.environment\.persistence\)/);
  assert.match(client, /configuración ocasional del Profile/);
  assert.match(client, /environment\?\.contextLabel/);
  assert.match(configurationPanel, /Guardar y continuar/);
  assert.match(client, /Detalle diagnóstico/);
  assert.match(configurationPanel, /providerDataConsent/);
  assert.match(configurationPanel, /Configuración inicial/);
  assert.match(configurationPanel, /Volver al trabajo editorial/);
  pass('browser readiness reports Alpha 0.3 mode, persistence, consent, linear identity status, resume, and diagnostics');

  console.log('Alpha 0.3 readiness tests: 14 passed, 0 failed.');
}

function confirmedResetSimulation(): void {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-alpha-reset-test-'));
  try {
    const temporaryScripts = path.join(temporaryRoot, 'scripts', 'alpha');
    const fakeBin = path.join(temporaryRoot, 'fake-bin');
    fs.mkdirSync(temporaryScripts, { recursive: true });
    fs.mkdirSync(fakeBin, { recursive: true });
    for (const { name, source } of scripts) {
      fs.writeFileSync(path.join(temporaryScripts, name), source, 'utf8');
    }
    const fakeDocker = String.raw`
const fs = require('fs');
const path = require('path');
const root = __dirname;
const statePath = path.join(root, 'state.json');
const logPath = path.join(root, 'operations.log');
const args = process.argv.slice(2);
const labels = { 'com.impulso.environment': 'alpha-0.1-local', 'com.impulso.project': 'impulso' };
const state = fs.existsSync(statePath)
  ? JSON.parse(fs.readFileSync(statePath, 'utf8'))
  : { container: true, containerStatus: 'running', volume: true, network: true };
fs.appendFileSync(logPath, JSON.stringify(args) + '\n');
const save = () => fs.writeFileSync(statePath, JSON.stringify(state));
const output = (value) => process.stdout.write(String(value) + '\n');
if (args[0] === 'info') output('17.10');
else if (args[0] === 'image' && args[1] === 'inspect') output('{}');
else if (args[0] === 'container' && args[1] === 'inspect') {
  if (!state.container) process.exit(1);
  const format = args.includes('--format') ? args[args.indexOf('--format') + 1] : '';
  if (format.includes('json .Config.Labels')) output(JSON.stringify(labels));
  else if (format.includes('State.Health')) output(state.containerStatus + '|healthy');
  else if (format.includes('State.Status')) output(state.containerStatus);
  else output('[]');
} else if (args[0] === 'container' && args[1] === 'rm') {
  state.container = false; save(); output(args.at(-1));
} else if (args[0] === 'container' && args[1] === 'create') {
  state.container = true; state.containerStatus = 'created'; save(); output('fake-container-id');
} else if (args[0] === 'container' && args[1] === 'start') {
  state.containerStatus = 'running'; save(); output(args.at(-1));
} else if (args[0] === 'volume' && args[1] === 'inspect') {
  if (!state.volume) process.exit(1);
  const format = args.includes('--format') ? args[args.indexOf('--format') + 1] : '';
  output(format.includes('json .Labels') ? JSON.stringify(labels) : '[]');
} else if (args[0] === 'volume' && args[1] === 'rm') {
  state.volume = false; save(); output(args.at(-1));
} else if (args[0] === 'volume' && args[1] === 'create') {
  state.volume = true; save(); output(args.at(-1));
} else if (args[0] === 'network' && args[1] === 'inspect') {
  if (!state.network) process.exit(1);
  const format = args.includes('--format') ? args[args.indexOf('--format') + 1] : '';
  output(format.includes('json .Labels') ? JSON.stringify(labels) : '[]');
} else if (args[0] === 'network' && args[1] === 'create') {
  state.network = true; save(); output(args.at(-1));
} else process.exit(2);
`;
    fs.writeFileSync(path.join(fakeBin, 'fake-docker.cjs'), fakeDocker, 'utf8');
    fs.writeFileSync(path.join(fakeBin, 'docker.cmd'), '@node "%~dp0fake-docker.cjs" %*\r\n', 'utf8');
    fs.writeFileSync(path.join(fakeBin, 'npm.cmd'), '@exit /b 0\r\n', 'utf8');
    const result = spawnSync('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(temporaryScripts, 'reset.ps1'),
      '--confirm',
    ], {
      cwd: temporaryRoot,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ''}` },
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const operations = fs.readFileSync(path.join(fakeBin, 'operations.log'), 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as string[]);
    const removals = operations.filter((args) => args[1] === 'rm');
    assert.deepEqual(removals, [
      ['container', 'rm', '--force', 'impulso-alpha-0-1-postgres'],
      ['volume', 'rm', 'impulso-alpha-0-1-postgres-data'],
    ]);
    assert(operations.some((args) => args[0] === 'container' && args[1] === 'create'));
    assert(operations.some((args) => args[0] === 'volume' && args[1] === 'create'));
    assert(operations.every((args) => !args.join(' ').match(/n8n|system prune|volume prune|p3og_/i)));
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
}

function pass(name: string): void {
  console.log(`[PASS] ${name}`);
}

void main();
