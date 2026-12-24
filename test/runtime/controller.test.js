import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HeuristicProtocolController,
  AdaptiveProtocolController,
  computeEpisodeReward,
} from '../../src/runtime/controller.js';
import { SharedMemoryPool } from '../../src/runtime/memoryPool.js';

test('HeuristicProtocolController: follows P4 + Blue-Bus + sparse escalation sequence', () => {
  const ctrl = new HeuristicProtocolController();
  const baseObs = {
    round: 0,
    maxRounds: 4,
    novelty: 1,
    fileCount: 3,
    allRefs: ['a.js', 'b.js', 'c.js'],
    hasScouted: false,
    targetedScoutDone: false,
    hasAttemptedSynth: false,
    blueBusAvailable: true,
    blueBusFetched: false,
    failureStreak: 0,
    requestedRefs: [],
    affectedRefs: [],
    blackboardStats: { revokedCount: 0 },
    lastVerification: null,
    budgetRemaining: { rounds: 4, calls: 8, escalations: 1 },
  };

  const a1 = ctrl.decide(baseObs);
  assert.equal(a1.type, 'run_scouts');
  assert.equal(a1.mode, 'parallel_sharded');

  const a2 = ctrl.decide({ ...baseObs, round: 1, hasScouted: true });
  assert.equal(a2.type, 'synthesize');
  assert.equal(a2.useBlueBus, false);

  const a3 = ctrl.decide({
    ...baseObs,
    round: 2,
    hasScouted: true,
    hasAttemptedSynth: true,
    affectedRefs: ['b.js'],
    lastVerification: { passed: false, hardPassed: false, score: 0, counterexample: 'fail b.js' },
  });
  assert.equal(a3.type, 'escalate');
  assert.deepEqual(a3.blueBusRefs, ['b.js']);

  const a4 = ctrl.decide({
    ...baseObs,
    round: 3,
    hasScouted: true,
    hasAttemptedSynth: true,
    lastVerification: { passed: true, hardPassed: true, score: 1 },
  });
  assert.equal(a4.type, 'finish');
  assert.equal(a4.status, 'verified');
});

test('AdaptiveProtocolController: Dr.GRPO floored-advantage updates improve reward and persist in SharedMemoryPool', () => {
  const pool = new SharedMemoryPool();
  const ctrl = new AdaptiveProtocolController({
    memoryPool: pool,
    learningRate: 0.25,
    temperature: 0.8,
    explorationEpsilon: 0.05,
    seed: 12345,
  });

  const makeObs = () => ({
    round: 0,
    maxRounds: 4,
    novelty: 0.9,
    fileCount: 3,
    allRefs: ['a.js', 'b.js', 'c.js'],
    hasScouted: false,
    targetedScoutDone: false,
    hasAttemptedSynth: false,
    blueBusAvailable: true,
    blueBusFetched: false,
    failureStreak: 0,
    requestedRefs: [],
    affectedRefs: [],
    blackboardStats: { revokedCount: 0 },
    lastVerification: null,
    budgetRemaining: { rounds: 4, calls: 8, escalations: 1 },
  });

  const earlyRewards = [];
  const lateRewards = [];

  // Simulated environment where `scout_minimal` yields much higher reward than `scout_parallel`
  for (let ep = 0; ep < 30; ep += 1) {
    const act = ctrl.decide(makeObs());
    const reward = act.name === 'scout_minimal' ? 1.2 : 0.1;
    const upd = ctrl.finalizeEpisode({ reward });
    assert.ok(Number.isFinite(upd.advantage));
    if (ep < 6) earlyRewards.push(reward);
    if (ep >= 24) lateRewards.push(reward);
  }

  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  assert.ok(mean(lateRewards) > mean(earlyRewards), `expected late reward (${mean(lateRewards)}) > early (${mean(earlyRewards)})`);
  assert.ok(pool.getPolicyState().updatesApplied > 0);

  // Verify zero-variance batch does not produce NaN
  const flatPool = new SharedMemoryPool();
  const flatCtrl = new AdaptiveProtocolController({ memoryPool: flatPool, seed: 7 });
  flatCtrl.decide(makeObs());
  const flatUpd = flatCtrl.finalizeEpisode({ reward: computeEpisodeReward({ passed: true, score: 1 }) });
  assert.ok(Number.isFinite(flatUpd.advantage));
});
