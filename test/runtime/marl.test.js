import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PEER_ACTIONS,
  PEER_FEATURE_DIM,
  extractPeerObservation,
  computeLineageCredits,
  PeerActorCritic,
  replayTrainPeerPolicy,
} from '../../src/runtime/marl.js';
import { SharedMemoryPool } from '../../src/runtime/memoryPool.js';
import { SelfOrganizingPool } from '../../src/runtime/pool.js';
import { evaluateECard } from '../../src/runtime/evaluators/ecardEvaluator.js';
import { ModelRouter } from '../../src/runtime/adapters/router.js';
import { MockScriptedProvider } from '../../src/runtime/adapters/mockProvider.js';
import { buildDemoMockProvider, BASELINE_SOLO_HTML } from '../../src/runtime/demoECard.js';

test('MARL lineage credit assignment: credits Round-1 ancestors and edges, ignores unrelated nodes', () => {
  const artifacts = [
    { id: 'r1_a', nodeId: 'node_1', parentIds: [], evalResult: { score: 0.6 } },
    { id: 'r1_b', nodeId: 'node_2', parentIds: [], evalResult: { score: 0.55 } },
    { id: 'r1_unused', nodeId: 'node_3', parentIds: [], evalResult: { score: 0.2 } },
    { id: 'r2_win', nodeId: 'node_4', parentIds: ['r1_a', 'r1_b'], evalResult: { score: 0.95 } },
  ];

  const lineage = computeLineageCredits({
    artifacts,
    winnerId: 'r2_win',
    terminalBonus: 1.0,
    gamma: 0.7,
  });

  assert.equal(lineage.artifactCredits.get('r2_win').lineageWeight, 1.0);
  assert.ok(lineage.artifactCredits.get('r1_a').lineageWeight > 0);
  assert.ok(lineage.artifactCredits.get('r1_b').lineageWeight > 0);
  assert.equal(lineage.artifactCredits.has('r1_unused'), false);
  assert.equal(lineage.edgeCredits.length, 2);
});

test('PeerActorCritic: learns from standard (s, a, r, s\', done) transitions without NaN', () => {
  const agent = new PeerActorCritic({ seed: 42, explorationEpsilon: 0.0 });
  const obs = extractPeerObservation({
    selfCredit: 0.5,
    neighborArtifacts: [
      { id: 'a', style: 'paper', evalResult: { score: 0.7 } },
      { id: 'b', style: 'wax', evalResult: { score: 0.65 } },
    ],
    localRevokedRatio: 0.1,
    rungIndex: 0,
    maxRungIndex: 4,
    round: 2,
    maxRounds: 3,
  });
  assert.equal(obs.length, PEER_FEATURE_DIM);

  const initVal = agent.predictValue(obs);
  const transitions = [
    {
      state: obs,
      actionName: 'crossover',
      validIndices: [PEER_ACTIONS.indexOf('crossover'), PEER_ACTIONS.indexOf('sprout')],
      probs: [0.5, 0.5],
      chosenLocalIdx: 0,
      reward: 1.2,
      nextState: null,
      done: true,
    },
    {
      state: obs,
      actionName: 'sprout',
      validIndices: [PEER_ACTIONS.indexOf('crossover'), PEER_ACTIONS.indexOf('sprout')],
      probs: [0.5, 0.5],
      chosenLocalIdx: 1,
      reward: -0.2,
      nextState: null,
      done: true,
    },
  ];

  const upd = agent.updateFromTransitions(transitions, { epochs: 4, lrPolicy: 0.1, lrValue: 0.1 });
  assert.ok(upd.updatesApplied > 0);
  assert.ok(Number.isFinite(agent.predictValue(obs)));
  assert.notEqual(agent.predictValue(obs), initVal);
});

test('Human feedback propagates discounted credit backward along ancestor transitions', () => {
  const pool = new SharedMemoryPool();
  const obs = extractPeerObservation({ selfCredit: 0.5, round: 1, maxRounds: 2 });
  pool.recordReplayEpisode({
    episodeId: 'ep_lineage',
    taskKind: 'ecard',
    signatureKey: 'global',
    reward: 0.8,
    passed: true,
    finalScore: 0.9,
  });
  pool.recordTransitions([
    {
      episodeId: 'ep_lineage',
      artifactId: 'r1_a',
      nodeId: 'node_1',
      state: obs,
      validIndices: [0, 1],
      probs: [0.5, 0.5],
      chosenLocalIdx: 0,
      reward: 0.3,
      nextState: obs,
      done: false,
      lineageWeight: 0.5,
    },
    {
      episodeId: 'ep_lineage',
      artifactId: 'r2_win',
      nodeId: 'node_2',
      state: obs,
      validIndices: [1, 2],
      probs: [0.5, 0.5],
      chosenLocalIdx: 0,
      reward: 0.9,
      nextState: null,
      done: true,
      lineageWeight: 1.0,
    },
    {
      episodeId: 'ep_lineage',
      artifactId: 'r1_unused',
      nodeId: 'node_3',
      state: obs,
      validIndices: [0, 1],
      probs: [0.5, 0.5],
      chosenLocalIdx: 1,
      reward: 0.1,
      nextState: null,
      done: true,
      lineageWeight: 0,
    },
  ]);

  const fb = pool.applyHumanFeedback({ episodeId: 'ep_lineage', rating: 'great', comment: 'Super clean' });
  assert.equal(fb.creditedTransitions, 2);

  const trs = pool.getTransitions(10);
  const r1a = trs.find((t) => t.artifactId === 'r1_a');
  const r2w = trs.find((t) => t.artifactId === 'r2_win');
  const unused = trs.find((t) => t.artifactId === 'r1_unused');
  assert.equal(r1a.reward, 0.7); // 0.3 + 0.8 * 0.5
  assert.equal(r2w.reward, 1.7); // 0.9 + 0.8 * 1.0
  assert.equal(unused.reward, 0.1); // untouched

  const replay = replayTrainPeerPolicy(pool, { epochs: 2 });
  assert.equal(replay.epochsRun, 2);
  assert.ok(pool.stats().hasPeerPolicyState);
});

test('Zero-shot transfer: policy trained on 7-node Org A transfers cleanly to 4-node Org B with unseen models', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-marl-xfer-'));
  const memPath = path.join(tmpDir, 'shared.json');
  try {
    // Org A: 7 nodes with codex / claude / gemini
    const poolA = new SharedMemoryPool({ storagePath: memPath });
    const demoA = buildDemoMockProvider();
    const resA = await new SelfOrganizingPool({
      router: demoA.router,
      evaluator: (a) => evaluateECard(a, { useBrowser: false }),
      memoryPool: poolA,
      initialNodes: 7,
      maxRounds: 2,
      maxTotalCalls: 20,
      providerFamilies: demoA.providerFamilies,
      seed: 11,
    }).run({ goal: 'Org A greeting card', kind: 'ecard' });

    assert.equal(resA.passed, true);
    assert.ok(resA.lineageSummary.ancestorCount >= 1);
    assert.ok(poolA.stats().transitionCount >= 7);

    // Org B: 4 nodes with completely unseen model families
    const poolB = new SharedMemoryPool({ storagePath: memPath });
    assert.equal(poolB.load(), true);
    const mockB = new MockScriptedProvider({
      handler: (req) =>
        JSON.stringify({
          move: req.round === 1 ? 'sprout' : 'refine',
          title: `Unseen ${req.providerFamily}`,
          style: `style_${req.role}`,
          summary: 'Fresh card from unseen model family',
          html: BASELINE_SOLO_HTML,
        }),
    });
    const routerB = new ModelRouter();
    routerB.registerFamily('new_alpha', { eco: { provider: mockB, model: 'alpha-v1', effort: 'low', weight: 1 } });
    routerB.registerFamily('new_beta', { eco: { provider: mockB, model: 'beta-v1', effort: 'low', weight: 1 } });

    const resB = await new SelfOrganizingPool({
      router: routerB,
      evaluator: (a) => evaluateECard(a, { useBrowser: false }),
      memoryPool: poolB,
      initialNodes: 4,
      maxRounds: 2,
      maxTotalCalls: 12,
      providerFamilies: routerB.listFamilies(),
      seed: 22,
    }).run({ goal: 'Org B greeting card on unseen models', kind: 'ecard' });

    assert.ok(Number.isFinite(resB.poolReward));
    assert.ok(Number.isFinite(resB.peerPolicyUpdate.meanValue));
    assert.deepEqual(Object.keys(resB.quotaReport.byFamily).sort(), ['new_alpha', 'new_beta']);
    const rankings = poolB.rankModels({ taskKind: 'ecard', includeExploration: true });
    assert.ok(rankings.some((m) => m.family === 'new_alpha'));
    assert.ok(rankings.some((m) => m.family === 'new_beta'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});
