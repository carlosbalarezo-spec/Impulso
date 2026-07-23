import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  InvalidVideoTransitionError,
  getAllowedTransitions,
  transitionVideoProject,
  validateVideoManifest,
} from '../lib/video/stateMachine';
import {
  VideoProjectRepository,
  VideoRepositoryError,
  migrateVideoStore,
} from '../lib/video/repository';
import type { VideoProjectRecord } from '../lib/video/types';
import { createVideoManifestFixture } from './video/fixtures';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`✓ [PASS] ${name}`);
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`✗ [FAIL] ${name}`);
    console.error(error instanceof Error ? error.stack : error);
  }
}

function createRecord(): VideoProjectRecord {
  const manifest = createVideoManifestFixture();
  return {
    id: manifest.id,
    revision: 1,
    manifest,
    pipelineState: 'editorial_ready',
    artifacts: [],
    renderJobs: [],
    qaReports: [],
    costs: [],
    operations: [],
    editDecisions: [],
    humanReviews: [],
    exports: [],
    transitions: [],
    createdAt: manifest.createdAt,
    updatedAt: manifest.updatedAt,
  };
}

function withTemporaryRepository(
  fn: (repository: VideoProjectRepository, filePath: string) => void,
): void {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-video-domain-'));
  const filePath = path.join(directory, 'projects.json');
  let clockTick = 0;
  try {
    fn(
      new VideoProjectRepository({
        filePath,
        now: () => `2026-07-22T12:00:0${clockTick++}.000Z`,
        id: () => `id-${clockTick}`,
      }),
      filePath,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

console.log('=========================================');
console.log('   RUNNING IMPULSO VIDEO DOMAIN TESTS    ');
console.log('=========================================\n');

test('Manifest validation accepts a coherent vertical project', () => {
  const result = validateVideoManifest(createVideoManifestFixture());
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test('Manifest validation rejects path-like slugs, missing sources and bad aspect ratio', () => {
  const manifest = createVideoManifestFixture({
    slug: '../unsafe',
    sources: [],
    format: {
      ...createVideoManifestFixture().format,
      width: 1920,
      height: 1080,
    },
  });
  const result = validateVideoManifest(manifest);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.includes('Slug')));
  assert.ok(result.errors.some((error) => error.includes('source citation')));
  assert.ok(result.errors.some((error) => error.includes('aspect ratio')));
});

test('State machine exposes only centrally approved transitions', () => {
  assert.deepEqual(getAllowedTransitions('editorial_ready'), [
    'manifest_draft',
    'rejected',
    'cancelled',
  ]);
  assert.deepEqual(getAllowedTransitions('exported'), []);
});

test('State transition updates revision, editorial status and audit history', () => {
  const updated = transitionVideoProject(
    createRecord(),
    'manifest_draft',
    {
      actor: { type: 'user', id: 'editor-1', role: 'editor' },
      reason: 'Begin manifest review',
      logs: ['manifest generated'],
    },
    {
      now: () => '2026-07-22T12:01:00.000Z',
      id: () => 'transition-1',
    },
  );

  assert.equal(updated.revision, 2);
  assert.equal(updated.pipelineState, 'manifest_draft');
  assert.equal(updated.manifest.editorialStatus, 'draft');
  assert.equal(updated.transitions[0].previousState, 'editorial_ready');
  assert.equal(updated.transitions[0].newState, 'manifest_draft');
  assert.equal(updated.transitions[0].actor.id, 'editor-1');
});

test('State machine rejects skipped or terminal transitions', () => {
  assert.throws(
    () =>
      transitionVideoProject(createRecord(), 'rendering', {
        actor: { type: 'process', id: 'orchestrator', role: 'orchestrator' },
        reason: 'Skip stages',
      }),
    InvalidVideoTransitionError,
  );
});

test('Repository persists projects atomically and returns defensive copies', () => {
  withTemporaryRepository((repository, filePath) => {
    const project = repository.create(
      createVideoManifestFixture(),
      { type: 'user', id: 'editor-1', role: 'editor' },
      { budget: { currency: 'USD', maximumAmount: 25 } },
    );

    assert.equal(fs.existsSync(filePath), true);
    assert.equal(project.revision, 1);
    assert.equal(project.transitions[0].previousState, null);
    assert.equal(repository.list().length, 1);

    const retrieved = repository.require(project.id);
    retrieved.manifest.title = 'Mutation outside repository';
    assert.notEqual(repository.require(project.id).manifest.title, retrieved.manifest.title);

    const directoryEntries = fs.readdirSync(path.dirname(filePath));
    assert.deepEqual(directoryEntries, ['projects.json']);
  });
});

test('Repository transition is persisted and revision-protected', () => {
  withTemporaryRepository((repository) => {
    const created = repository.create(createVideoManifestFixture(), {
      type: 'user',
      id: 'editor-1',
      role: 'editor',
    });
    const transitioned = repository.transition(
      created.id,
      'manifest_draft',
      {
        actor: { type: 'process', id: 'orchestrator', role: 'orchestrator' },
        reason: 'Manifest generated',
      },
      created.revision,
    );
    assert.equal(repository.require(created.id).pipelineState, 'manifest_draft');
    assert.equal(transitioned.transitions.length, 2);

    assert.throws(
      () =>
        repository.transition(
          created.id,
          'manifest_review',
          {
            actor: { type: 'user', id: 'editor-1', role: 'editor' },
            reason: 'Stale update',
          },
          created.revision,
        ),
      (error: unknown) => error instanceof VideoRepositoryError && error.code === 'REVISION_CONFLICT',
    );
  });
});

test('Repository migrates an unversioned store without resetting project data', () => {
  const record = createRecord();
  const legacy = {
    projects: [
      {
        ...record,
        revision: undefined,
        artifacts: undefined,
        renderJobs: undefined,
        qaReports: undefined,
        costs: undefined,
        operations: undefined,
        editDecisions: undefined,
        humanReviews: undefined,
        exports: undefined,
      },
    ],
  };
  const result = migrateVideoStore(legacy, '2026-07-22T12:02:00.000Z');
  assert.equal(result.migrated, true);
  assert.equal(result.document.schemaVersion, 3);
  assert.equal(result.document.projects[0].manifest.title, record.manifest.title);
  assert.equal(result.document.projects[0].revision, 1);
  assert.deepEqual(result.document.projects[0].artifacts, []);
  assert.deepEqual(result.document.projects[0].operations, []);
  assert.deepEqual(result.document.projects[0].editDecisions, []);
  assert.deepEqual(result.document.projects[0].humanReviews, []);
  assert.deepEqual(result.document.projects[0].exports, []);
});

test('Repository refuses corrupt JSON instead of silently deleting it', () => {
  withTemporaryRepository((repository, filePath) => {
    fs.writeFileSync(filePath, '{not-valid-json', 'utf8');
    assert.throws(
      () => repository.list(),
      (error: unknown) => error instanceof VideoRepositoryError && error.code === 'CORRUPT_STORE',
    );
    assert.equal(fs.readFileSync(filePath, 'utf8'), '{not-valid-json');
  });
});

console.log(`\nVideo domain tests complete: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exitCode = 1;
