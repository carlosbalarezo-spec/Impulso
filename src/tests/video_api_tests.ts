import assert from 'node:assert/strict';
import { authorizeVideoRequest, VideoApiAuthError } from '../lib/video/apiAuth';
import { readVideoJsonBody, VideoApiInputError } from '../lib/video/api';
import { loadVideoConfig } from '../lib/video/config';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log(`✓ [PASS] ${name}`);
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`✗ [FAIL] ${name}`);
    console.error(error instanceof Error ? error.stack : error);
  }
}

function request(headers: Record<string, string>): Request {
  return new Request('http://localhost/api/video-projects', { headers });
}

async function main(): Promise<void> {
  console.log('=========================================');
  console.log('    RUNNING IMPULSO VIDEO API TESTS     ');
  console.log('=========================================\n');

  const token = 'test-token-with-at-least-thirty-two-characters';
  const environment = {
    IMPULSO_VIDEO_API_CREDENTIALS: JSON.stringify([
      { token, role: 'approver', id: 'reviewer@example.test' },
    ]),
  };

  await test('Video API fails closed when authentication is not configured', () => {
    assert.throws(
      () => authorizeVideoRequest(request({}), ['viewer'], {}),
      (error: unknown) =>
        error instanceof VideoApiAuthError && error.code === 'AUTH_CONFIGURATION_REQUIRED',
    );
  });

  await test('Bearer authentication and role checks reject invalid callers', () => {
    assert.throws(
      () => authorizeVideoRequest(request({
        authorization: 'Bearer incorrect-token',
      }), ['admin'], environment),
      (error: unknown) => error instanceof VideoApiAuthError && error.code === 'UNAUTHORIZED',
    );
    assert.throws(
      () => authorizeVideoRequest(request({
        authorization: `Bearer ${token}`,
      }), ['editor'], environment),
      (error: unknown) => error instanceof VideoApiAuthError && error.code === 'FORBIDDEN',
    );
  });

  await test('Authorized actor identity is explicit and bounded', () => {
    const actor = authorizeVideoRequest(request({
      authorization: `Bearer ${token}`,
    }), ['approver', 'admin'], environment);
    assert.deepEqual(actor, {
      type: 'user', role: 'approver', id: 'reviewer@example.test',
    });
  });

  await test('JSON request parsing rejects oversized and non-object bodies', async () => {
    await assert.rejects(
      readVideoJsonBody(new Request('http://localhost', {
        method: 'POST',
        headers: { 'content-length': '200' },
        body: '{}',
      }), 100),
      VideoApiInputError,
    );
    await assert.rejects(
      readVideoJsonBody(new Request('http://localhost', {
        method: 'POST', body: '[]', headers: { 'content-type': 'application/json' },
      })),
      VideoApiInputError,
    );
  });

  await test('Runtime limits reject unsafe concurrency values', () => {
    assert.throws(() => loadVideoConfig({ MAX_CONCURRENT_RENDER_JOBS: '1000' }));
    const config = loadVideoConfig({
      MAX_CONCURRENT_RENDER_JOBS: '2',
      MAX_CONCURRENT_GENERATION_JOBS: '4',
    });
    assert.equal(config.maxConcurrentRenderJobs, 2);
    assert.equal(config.maxConcurrentGenerationJobs, 4);
  });

  console.log(`\nVideo API tests complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
