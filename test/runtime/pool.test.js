import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SharedMemoryPool } from '../../src/runtime/memoryPool.js';
import { evaluateECard } from '../../src/runtime/evaluators/ecardEvaluator.js';
import { SelfOrganizingPool, replayTrainPoolPolicy } from '../../src/runtime/pool.js';
import { buildDemoMockProvider, BASELINE_SOLO_HTML } from '../../src/runtime/demoECard.js';

test('SharedMemoryPool: enforces selective importance and supports add/update/revoke/delete', () => {
  const pool = new SharedMemoryPool({ importanceThreshold: 0.7 });

  const low = pool.addMemory({ summary: 'trivial tweak', importance: 0.4 });
  assert.equal(low.accepted, false);

  const high = pool.addMemory({
    id: 'mem_1',
    signatureKey: 'global',
    kind: 'lesson',
    summary: 'Always validate inline JS syntax before promoting HTML artifacts.',
    importance: 0.9,
  });
  assert.equal(high.accepted, true);
  assert.equal(pool.listMemories().length, 1);

  const upd = pool.updateMemory('mem_1', { summary: 'Always syntax-check inline JS and CSS braces.', importance: 0.95 });
  assert.equal(upd.ok, true);
  assert.equal(pool.listMemories()[0].importance, 0.95);

  const rev = pool.revokeMemory('mem_1', 'superseded by stricter rule');
  assert.equal(rev.ok, true);
  assert.equal(pool.listMemories().length, 0);
  assert.equal(pool.listMemories({ includeRevoked: true }).length, 1);

  const del = pool.deleteMemory('mem_1');
  assert.equal(del.ok, true);
  assert.equal(pool.listMemories({ includeRevoked: true }).length, 0);
});

test('SelfOrganizingPool: 7-node fast start, revocation, structural evolution, quota caps, and RL persistence', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-pool-e2e-'));
  const memPath = path.join(tmpDir, 'memory.json');
  try {
    const memoryPool = new SharedMemoryPool({ storagePath: memPath });
    const { router, providerFamilies } = buildDemoMockProvider();

    const pool = new SelfOrganizingPool({
      router,
      evaluator: (artifact) => evaluateECard(artifact, { useBrowser: false }),
      memoryPool,
      initialNodes: 7,
      minNodes: 2,
      maxNodes: 10,
      maxRounds: 3,
      maxUpgrades: 2,
      maxStrongCalls: 2,
      maxTotalCalls: 24,
      providerFamilies,
      seed: 42,
    });

    const res = await pool.run({
      taskId: 'pool_test_ecard',
      goal: 'Create a refined interactive HTML greeting card.',
      kind: 'ecard',
    });

    assert.equal(res.passed, true);
    assert.equal(res.roundHistory[0].nodeCount, 7);
    // Verify all 7 peers start on the cheapest latest `eco` rung across all 3 families
    assert.ok((res.quotaReport.byTier.eco || 0) >= 7, `Expected >=7 eco calls in R1, got ${JSON.stringify(res.quotaReport.byTier)}`);
    assert.deepEqual(Object.keys(res.quotaReport.byFamily).sort(), ['claude', 'codex', 'gemini']);
    assert.ok(res.modelPerformanceReport.thisRun.length >= 3);
    assert.ok(res.modelPerformanceReport.thisRun.some((m) => m.tier.includes('/')));
    assert.ok(res.modelPerformanceReport.learnedRankings.length >= 3);
    assert.ok(res.finalBestScore > res.round1BestScore, `Expected final ${res.finalBestScore} > round1 ${res.round1BestScore}`);
    assert.ok(res.blackboardStats.revokedCount >= 1, 'Expected broken JS branch to be revoked');
    assert.ok(res.structuralEvents.length >= 1, 'Expected dynamic structural events');
    assert.ok(res.quotaReport.callsUsed <= 24);
    assert.ok(res.quotaReport.upgradesUsed <= 2);
    assert.ok(res.quotaReport.strongCallsUsed <= 2);
    assert.ok(Number.isFinite(res.policyUpdate.advantage));
    assert.ok(fs.existsSync(memPath));

    const reloaded = new SharedMemoryPool({ storagePath: memPath });
    assert.equal(reloaded.load(), true);
    assert.equal(reloaded.stats().hasPoolPolicyState, true);
    assert.ok(reloaded.stats().modelProfileCount >= 3);
    assert.ok(reloaded.rankModels({ taskKind: 'ecard' }).length >= 3);
    assert.ok(reloaded.stats().replayEpisodeCount >= 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('SelfOrganizingPool: optional hostDraft equal peer + zero-cost offline Dr.GRPO replay', async () => {
  const memoryPool = new SharedMemoryPool();
  const { router, providerFamilies } = buildDemoMockProvider();
  const pool = new SelfOrganizingPool({
    router,
    evaluator: (artifact) => evaluateECard(artifact, { useBrowser: false }),
    memoryPool,
    initialNodes: 4,
    maxRounds: 2,
    maxTotalCalls: 12,
    providerFamilies,
    seed: 9,
  });

  const r1 = await pool.run({
    goal: 'Create a greeting card',
    kind: 'ecard',
    hostDraft: { title: 'Host Main Draft', html: BASELINE_SOLO_HTML, model: 'host-main' },
  });
  assert.equal(r1.hostParticipated, true);
  assert.ok(r1.metabolismReport !== null);

  const r2 = await pool.run({ goal: 'Create another greeting card', kind: 'ecard' });
  assert.equal(r2.replayUpdate.episodesUsed, 2);
  assert.ok(r2.replayUpdate.updatesApplied >= 0);
  const replay = replayTrainPoolPolicy(memoryPool, { epochs: 2 });
  assert.equal(replay.epochsRun, 2);
  assert.ok(Number.isFinite(replay.meanReward));
});
