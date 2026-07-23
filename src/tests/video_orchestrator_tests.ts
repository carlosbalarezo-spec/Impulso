import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildVideoManifestFromEditorial, ManifestBuildError } from '../lib/video/manifestBuilder';
import {
  aggregateProjectCosts,
  OrchestrationError,
  validateTaskGraph,
  VideoOrchestrationService,
  type AssetTaskRunner,
} from '../lib/video/orchestrator';
import { VideoProjectRepository } from '../lib/video/repository';
import { updateAssetTask } from '../lib/video/taskUtils';
import type { AssetTask, ProductionCostRecord } from '../lib/video/types';
import { computeVideoOperationalMetrics } from '../lib/video/observability';
import { createApprovedEditorialFixture } from './video/editorialFixtures';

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

function createHarness(runner?: AssetTaskRunner, budgetMaximum = 10): {
  repository: VideoProjectRepository;
  service: VideoOrchestrationService;
  directory: string;
} {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'impulso-orchestrator-'));
  const fixture = createApprovedEditorialFixture();
  let id = 0;
  const repository = new VideoProjectRepository({
    filePath: path.join(directory, 'projects.json'),
    id: () => `record-${++id}`,
    now: () => '2026-07-22T12:00:00.000Z',
  });
  const service = new VideoOrchestrationService(
    repository,
    (packageId) => packageId === fixture.editorialPackage.id ? fixture.editorialPackage : undefined,
    (candidateId) => candidateId === fixture.candidate.id ? fixture.candidate : undefined,
    runner ? [runner] : [],
    { id: () => `service-${++id}`, now: () => '2026-07-22T12:00:01.000Z', maxRetries: 2 },
  );
  const project = service.createProject({
    projectId: 'orchestrated-project',
    editorialPackageId: fixture.editorialPackage.id,
    duration: 30,
    actor: { type: 'user', id: 'editor-1', role: 'editor' },
    budget: { currency: 'USD', maximumAmount: budgetMaximum },
  });
  const approved = service.approveProduction(
    project.id,
    { type: 'user', id: 'approver-1', role: 'approver' },
    project.revision,
  );
  service.planAssets(
    approved.id,
    { type: 'process', id: 'orchestrator', role: 'orchestrator' },
    approved.revision,
  );
  return { repository, service, directory };
}

function firstRunnableTask(repository: VideoProjectRepository): AssetTask {
  const project = repository.require('orchestrated-project');
  const graph = validateTaskGraph(project);
  const taskId = graph.runnableTaskIds[0];
  const task = project.manifest.scenes.flatMap((scene) => scene.assetTasks)
    .find((item) => item.id === taskId);
  if (!task) throw new Error('Fixture has no runnable task');
  return task;
}

async function main(): Promise<void> {
  console.log('=========================================');
  console.log(' RUNNING IMPULSO ORCHESTRATION TESTS    ');
  console.log('=========================================\n');

  await test('Approved editorial package becomes a source-bound 30-second manifest', () => {
    const fixture = createApprovedEditorialFixture();
    const manifest = buildVideoManifestFromEditorial({
      projectId: 'manifest-project',
      editorialPackage: fixture.editorialPackage,
      candidate: fixture.candidate,
      duration: 30,
      now: '2026-07-22T12:00:00.000Z',
    });
    assert.equal(manifest.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0), 30);
    assert.ok(manifest.scenes.every((scene) => scene.sourceIds[0] === 'source-01'));
    assert.equal(manifest.sources[0].sourceUrl, 'https://example.com/report');
    assert.ok(manifest.scenes.every((scene) => scene.assetTasks.length === 3));

    fixture.editorialPackage.status = 'draft';
    assert.throws(
      () => buildVideoManifestFromEditorial({
        projectId: 'blocked-project',
        editorialPackage: fixture.editorialPackage,
        candidate: fixture.candidate,
        duration: 30,
      }),
      (error: unknown) =>
        error instanceof ManifestBuildError && error.code === 'PACKAGE_NOT_APPROVED',
    );
  });

  await test('Orchestrator persists approval, planning and a valid dependency graph', () => {
    const harness = createHarness();
    try {
      const project = harness.repository.require('orchestrated-project');
      assert.equal(project.pipelineState, 'asset_planning');
      assert.equal(project.transitions.length, 5);
      const graph = validateTaskGraph(project);
      assert.equal(graph.valid, true);
      assert.ok(graph.runnableTaskIds.length > 0);

      const firstScene = project.manifest.scenes[0];
      const cyclic = harness.repository.update(project.id, project.revision, (current) =>
        updateAssetTask(current, firstScene.assetTasks[0].id, (task) => ({
          ...task,
          dependencyTaskIds: [firstScene.assetTasks[2].id],
        })),
      );
      assert.equal(validateTaskGraph(cyclic).valid, false);
    } finally {
      fs.rmSync(harness.directory, { recursive: true, force: true });
    }
  });

  await test('Task execution persists completion and provider-neutral cost', async () => {
    const cost: ProductionCostRecord = {
      id: 'cost-1', projectId: 'orchestrated-project', provider: 'test-runner',
      serviceType: 'other', quantity: 1, unit: 'task', estimatedCost: 0.25,
      currency: 'USD', amountStatus: 'estimated', recordedAt: '2026-07-22T12:00:00.000Z',
    };
    const runner: AssetTaskRunner = {
      name: 'test-runner',
      supports: () => true,
      estimateCost: async () => cost,
      run: async () => ({ logs: ['completed'], cost }),
    };
    const harness = createHarness(runner);
    try {
      const before = harness.repository.require('orchestrated-project');
      const task = firstRunnableTask(harness.repository);
      const after = await harness.service.executeTask(before.id, task.id, before.revision);
      const completed = after.manifest.scenes.flatMap((scene) => scene.assetTasks)
        .find((item) => item.id === task.id);
      assert.equal(completed?.status, 'completed');
      assert.equal(aggregateProjectCosts(after).knownAmount, 0.25);
      assert.equal(computeVideoOperationalMetrics([after]).projectCount, 1);
    } finally {
      fs.rmSync(harness.directory, { recursive: true, force: true });
    }
  });

  await test('Budget is checked before dispatch and unknown prices are not invented', async () => {
    let dispatched = false;
    const estimate: ProductionCostRecord = {
      id: 'cost-over', projectId: 'orchestrated-project', provider: 'test-runner',
      serviceType: 'video_generation', quantity: 1, unit: 'clip', estimatedCost: 2,
      currency: 'USD', amountStatus: 'estimated', recordedAt: '2026-07-22T12:00:00.000Z',
    };
    const runner: AssetTaskRunner = {
      name: 'expensive-runner', supports: () => true,
      estimateCost: async () => estimate,
      run: async () => { dispatched = true; return { logs: [] }; },
    };
    const harness = createHarness(runner, 1);
    try {
      const project = harness.repository.require('orchestrated-project');
      const task = firstRunnableTask(harness.repository);
      await assert.rejects(
        harness.service.executeTask(project.id, task.id, project.revision),
        (error: unknown) =>
          error instanceof OrchestrationError && error.code === 'BUDGET_EXCEEDED',
      );
      assert.equal(dispatched, false);
      assert.equal(harness.repository.require(project.id).costs.length, 0);
    } finally {
      fs.rmSync(harness.directory, { recursive: true, force: true });
    }
  });

  await test('Recoverable failures retry and active tasks cancel through AbortSignal', async () => {
    let mode: 'fail' | 'wait' = 'fail';
    const runner: AssetTaskRunner = {
      name: 'controlled-runner', supports: () => true,
      run: async ({ signal }) => {
        if (mode === 'fail') throw new Error('temporary fixture failure');
        await new Promise<void>((resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
          void resolve;
        });
        return { logs: [] };
      },
    };
    const harness = createHarness(runner);
    try {
      let project = harness.repository.require('orchestrated-project');
      const firstTask = firstRunnableTask(harness.repository);
      project = await harness.service.executeTask(project.id, firstTask.id, project.revision);
      assert.equal(
        project.manifest.scenes.flatMap((scene) => scene.assetTasks)
          .find((item) => item.id === firstTask.id)?.status,
        'failed',
      );
      project = harness.service.retryTask(project.id, firstTask.id, project.revision);
      assert.equal(
        project.manifest.scenes.flatMap((scene) => scene.assetTasks)
          .find((item) => item.id === firstTask.id)?.retryCount,
        1,
      );

      mode = 'wait';
      const execution = harness.service.executeTask(project.id, firstTask.id, project.revision);
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(harness.service.cancelTask(project.id, firstTask.id), true);
      const cancelled = await execution;
      assert.equal(
        cancelled.manifest.scenes.flatMap((scene) => scene.assetTasks)
          .find((item) => item.id === firstTask.id)?.status,
        'cancelled',
      );
    } finally {
      fs.rmSync(harness.directory, { recursive: true, force: true });
    }
  });

  console.log(`\nOrchestration tests complete: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
