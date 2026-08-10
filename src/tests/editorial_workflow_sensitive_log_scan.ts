import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';

const roots = [
  path.join(process.cwd(), 'src', 'lib', 'editorial-workflow'),
  path.join(process.cwd(), 'src', 'app', 'api', 'editorial-workflow'),
  path.join(process.cwd(), 'src', 'app', 'api', 'ingest'),
  path.join(process.cwd(), 'src', 'app', 'api', 'sources'),
  path.join(process.cwd(), 'src', 'app', 'api', 'candidates'),
  path.join(process.cwd(), 'src', 'app', 'api', 'editorial-packages'),
  path.join(process.cwd(), 'src', 'app', 'api', 'scripts'),
  path.join(process.cwd(), 'src', 'app', 'editorial'),
];
const files = roots.flatMap(walk).filter((file) => /\.(ts|tsx)$/.test(file));
const forbiddenLogs = /console\.(log|debug|info|warn|error)|authorization_header|api[_-]?key|credentialId|ciphertext/i;
const secretLiteral = /(sk-or-v1-|AIza[0-9A-Za-z_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,})/;
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(source, forbiddenLogs, `${path.relative(process.cwd(), file)} contains a forbidden logging/secret field`);
  assert.doesNotMatch(source, secretLiteral, `${path.relative(process.cwd(), file)} contains a secret-like literal`);
}
console.log(`[PASS] Phase 4 sensitive-log scan: ${files.length} files contain no logging or secret-bearing fields`);

function walk(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(root, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  });
}
