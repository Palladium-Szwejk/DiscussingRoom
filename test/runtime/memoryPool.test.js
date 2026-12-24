import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SharedMemoryPool, getDefaultMemoryPath } from '../../src/runtime/memoryPool.js';
import { createTask, computeTaskSignature } from '../../src/runtime/task.js';

test('SharedMemoryPool: unknown task returns novelty 1.0 and tentative probe mode', () => {
  const pool = new SharedMemoryPool();
  const task = createTask({ id: 't1', kind: 'code_debug', goal: 'Fix bug' });
  const sig = computeTaskSignature(task, { fileCount: 3, refs: ['a.js', 'b.js', 'c.js'], verifierKinds: ['syntax', 'test'] });
  const prior = pool.queryPriors(sig);

  assert.equal(prior.novelty, 1.0);
  assert.equal(prior.matchedLevel, 'none');
  assert.equal(prior.suggestedInitialMode, 'probe_tentative');
});

test('SharedMemoryPool: records episodes, lowers novelty, persists and reloads cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-mem-'));
  const storePath = path.join(tmpDir, 'pool.json');
  try {
    const task = createTask({ id: 't1', kind: 'code_debug', goal: 'Fix discount' });
    const sig = computeTaskSignature(task, { fileCount: 2, refs: ['a.js', 'b.js'], verifierKinds: ['syntax', 'lint', 'test'] });

    const pool = new SharedMemoryPool({ storagePath: storePath });
    pool.recordEpisode({
      signature: sig,
      initialAction: 'scout_minimal',
      passed: true,
      score: 1.0,
      reward: 1.15,
      cost: 1200,
      busBytes: 800,
      revocations: 0,
      antiPatterns: ['syntax: missing brace'],
      heuristics: ['minimal probe works well on 2-file repos'],
    });
    pool.setPolicyState({ weights: [[1, 2]], updatesApplied: 1 });
    assert.equal(pool.save(), true);

    const reloaded = new SharedMemoryPool({ storagePath: storePath });
    assert.equal(reloaded.load(), true);
    const prior = reloaded.queryPriors(sig);
    assert.equal(prior.matchedLevel, 'exact');
    assert.ok(prior.novelty < 1.0);
    assert.equal(prior.suggestedInitialMode, 'scout_minimal');
    assert.ok(prior.antiPatterns.includes('syntax: missing brace'));
    assert.ok(prior.relevantHeuristics.includes('minimal probe works well on 2-file repos'));
    assert.equal(reloaded.getPolicyState().updatesApplied, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('SharedMemoryPool: guardrail rejects storagePath inside historical logs/', () => {
  assert.throws(() => new SharedMemoryPool({ storagePath: 'logs/should_fail.json' }), /logs\//i);
  assert.throws(
    () => new SharedMemoryPool({ storagePath: path.resolve(process.cwd(), 'logs', 'nested', 'bad.json') }),
    /logs\//i,
  );
});

test('SharedMemoryPool: auto-retire persistence, metabolism dedup/decay/prune, and human taste feedback', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-evo-'));
  const storePath = path.join(tmpDir, 'evo.json');
  try {
    const pool = new SharedMemoryPool({ storagePath: storePath, importanceThreshold: 0.4 });
    pool.markModelRejected({ family: 'codex', model: 'legacy-x', reason: 'not supported' });
    assert.equal(pool.isModelRetired('codex', 'legacy-x'), true);

    // Duplicate normalized notes (deduped immediately by addMemory) + direct duplicate merged by metabolism + stale low-importance note
    pool.addMemory({ id: 'n1', signatureKey: 'global', kind: 'lesson', summary: 'Use  restrained whitespace', importance: 0.8 });
    pool.addMemory({ id: 'n2', signatureKey: 'global', kind: 'lesson', summary: 'use restrained whitespace', importance: 0.75 });
    pool.publicNotes.push({ id: 'n2_dup', signatureKey: 'global', tier: 'universal', taskKind: 'global', kind: 'lesson', summary: 'use   restrained whitespace', importance: 0.75, hits: 1, score: 0.75, status: 'active' });
    pool.addMemory({ id: 'n3', signatureKey: 'global', kind: 'lesson', summary: 'tiny one-off note', importance: 0.41 });
    const meta = pool.runMetabolism({ forceDecay: true, decayFactor: 0.7, minImportance: 0.35 });
    assert.equal(meta.mergedCount, 1);
    assert.equal(meta.prunedCount, 1);
    assert.equal(pool.listMemories().length, 1);

    pool.recordReplayEpisode({
      episodeId: 'ep_1',
      taskKind: 'ecard',
      signatureKey: 'global',
      reward: 0.9,
      passed: true,
      finalScore: 0.85,
      winnerProfile: { family: 'gemini', model: 'gemini-helium', tier: 'fast/low' },
      structuralSteps: [],
    });

    const fb = pool.applyHumanFeedback({
      rating: 'great',
      comment: 'Warm paper-cut lighting feels truly handcrafted',
    });
    assert.equal(fb.ok, true);
    assert.equal(fb.numericRating, 1);
    assert.ok(fb.adjustedReward > 0.9);
    assert.ok(fb.lessonAdded);
    assert.equal(pool.rankModels({ taskKind: 'ecard' }).length, 1);

    pool.save();
    const reloaded = new SharedMemoryPool({ storagePath: storePath });
    reloaded.load();
    assert.equal(reloaded.isModelRetired('codex', 'legacy-x'), true);
    assert.equal(reloaded.unretireModel({ family: 'codex', model: 'legacy-x' }).ok, true);
    assert.equal(reloaded.isModelRetired('codex', 'legacy-x'), false);
    assert.equal(reloaded.stats().replayEpisodeCount, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('SharedMemoryPool: unified global path, L2/L3 auto-promotion, prioritized retention, and lossless mergeFrom', () => {
  const defaultPath = getDefaultMemoryPath();
  assert.ok(defaultPath.replace(/\\/g, '/').endsWith('.discussing-room/memory.json'));
  assert.ok(defaultPath.toLowerCase().includes('discussingroom'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-tier-'));
  const oldPath = path.join(tmpDir, 'old_project_memory.json');
  try {
    // 1. Multi-tier isolation + L2 -> L3 auto-promotion
    const pool = new SharedMemoryPool({ maxUniversalNotes: 5, maxDomainNotesPerKind: 4, maxTransitions: 6 });
    pool.addMemory({ signatureKey: 'code_debug|lang:js', kind: 'lesson', summary: 'Run syntax check first', importance: 0.85 });
    pool.addMemory({ signatureKey: 'ecard|lang:ecard', kind: 'lesson', summary: 'Keep clean whitespace', importance: 0.88 });
    pool.addMemory({ signatureKey: 'global', tier: 'universal', kind: 'lesson', summary: 'Always break anchoring bias with parallel starts', importance: 0.9 });

    const ecardPriors = pool.queryPriors({ key: 'ecard|lang:ecard', kind: 'ecard' });
    assert.ok(ecardPriors.universalHeuristics.some((h) => h.includes('anchoring')));
    assert.ok(!ecardPriors.relevantHeuristics.some((h) => h.includes('syntax check')));

    // Same lesson seen in a second domain auto-promotes to L3 universal
    pool.addMemory({ signatureKey: 'code_debug|lang:ts', kind: 'lesson', summary: 'Keep clean whitespace', importance: 0.85 });
    const meta = pool.runMetabolism();
    assert.ok(meta.promotedCount >= 1);
    assert.ok(pool.stats().universalNoteCount >= 2);

    // 2. Prioritized RL transition retention keeps humanCredited sample past maxTransitions
    pool.recordTransitions([
      { episodeId: 'ep0', artifactId: 'human_gold', state: [1, 0], reward: 1.5, lineageWeight: 1.0, humanCredited: true },
      { episodeId: 'ep1', artifactId: 'noise_1', state: [1, 0], reward: 0.01, lineageWeight: 0 },
      { episodeId: 'ep2', artifactId: 'noise_2', state: [1, 0], reward: 0.01, lineageWeight: 0 },
      { episodeId: 'ep3', artifactId: 'noise_3', state: [1, 0], reward: 0.02, lineageWeight: 0 },
      { episodeId: 'ep4', artifactId: 'noise_4', state: [1, 0], reward: 0.02, lineageWeight: 0 },
      { episodeId: 'ep5', artifactId: 'noise_5', state: [1, 0], reward: 0.01, lineageWeight: 0 },
      { episodeId: 'ep6', artifactId: 'recent_1', state: [1, 0], reward: 0.01, lineageWeight: 0 },
      { episodeId: 'ep7', artifactId: 'recent_2', state: [1, 0], reward: 0.01, lineageWeight: 0 },
    ]);
    assert.equal(pool.stats().transitionCount, 6);
    assert.ok(pool.getTransitions(10).some((t) => t.artifactId === 'human_gold'));

    // 3. Lossless mergeFrom migrates another project's memory.json
    const oldPool = new SharedMemoryPool({ storagePath: oldPath });
    oldPool.recordModelOutcome({ taskKind: 'ecard', family: 'codex', model: 'gpt-6.2-sol', tier: 'eco/low', score: 0.91, passed: true });
    oldPool.markModelRejected({ family: 'codex', model: 'bad-old', reason: 'unsupported' });
    oldPool.addMemory({ signatureKey: 'ecard|lang:ecard', kind: 'lesson', summary: 'Migrated tactile wax seal tip', importance: 0.9 });
    oldPool.setPeerPolicyState({ updatesApplied: 12, policyWeights: [[0.5]] });
    oldPool.save();

    const merged = pool.mergeFrom(oldPath);
    assert.equal(merged.ok, true);
    assert.equal(pool.isModelRetired('codex', 'bad-old'), true);
    assert.equal(pool.getPeerPolicyState().updatesApplied, 12);
    assert.ok(pool.listMemories().some((n) => n.summary.includes('Migrated tactile wax seal tip')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});
