import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { runSimulation } from '../src/simulation.js';
import { runBatch } from '../src/experiments.js';
import { createDefaultProblemGraph, createProblemGraph, PROBLEM_GRAPH_PRESETS } from '../src/problemGraph.js';
import { buildNetwork } from '../src/network.js';
import { trainRlTopology, computeGraphMetrics } from '../src/rlTopology.js';
import { trainRlNeurons } from '../src/rlNeurons.js';
import { generateProceduralProblemGraph } from '../src/proceduralGraph.js';
import { trainDynamicRoomGRPO } from '../src/rlDynamicRoom.js';
import { trainModularNeurons, buildModularMask } from '../src/rlModularNeurons.js';
import {
  RevocableBlackboard,
  VerifierGate,
  TelemetryLedger,
  DiscussingRoomEngine,
  createOpenAICompatibleAdapter,
} from '../src/engine/index.js';
import { MATH_TASKS } from '../benchmarks/mathTrack.js';
import { CODE_TASKS } from '../benchmarks/codeTrack.js';
import { runExp18, finalOracleEvaluate, processVerifierGate } from '../src/exp18AblationNeurons.js';
import {
  MiniLatentTransformer,
  checkNumericalGradients,
  kvCacheBytes,
  estimateQwen3_8B_KvBytes,
} from '../src/miniTransformer.js';
import { runExp19 } from '../src/exp19LatentMAS.js';
import { runExp20, checkExp20Gradients } from '../src/exp20CognitiveBoundary.js';
import { runExp21 } from '../src/exp21ProtocolEvolution.js';
import { validateSubmission, wilsonCi95 } from '../src/validateResultSubmission.js';
import { generateReport } from '../src/generateReport.js';
import { generateGuide } from '../src/generateGuide.js';

test('determinism: identical seed and config yield identical metrics and trace', () => {
  const cfg = {
    seed: 12345,
    ticks: 40,
    unitCount: 8,
    topology: 'groups_bridge',
    speakingOrder: 'novelty_priority',
    interruptPolicy: 'immediate_interrupt',
    rhythm: 'continuous',
    blackboardMode: 'structured',
    memoryCapacity: 4,
    recordTrace: true,
  };
  const a = runSimulation(cfg);
  const b = runSimulation(cfg);
  assert.deepEqual(a.metrics, b.metrics);
  assert.deepEqual(a.trace, b.trace);
});

test('invariant: unit memory never exceeds memoryCapacity at any tick', () => {
  for (const M of [2, 3, 4, 6]) {
    const res = runSimulation({
      seed: 77 + M,
      ticks: 60,
      unitCount: 8,
      topology: 'groups_bridge',
      blackboardMode: 'structured',
      memoryCapacity: M,
      recordTrace: true,
    });
    assert.ok(res.metrics.maxMemorySize <= M, `maxMemorySize ${res.metrics.maxMemorySize} > ${M}`);
    for (const snap of res.trace) {
      for (const u of snap.units) {
        assert.ok(u.memory.length <= M, `tick ${snap.tick} unit ${u.id} memory ${u.memory.length} > ${M}`);
      }
    }
  }
});

test('invariant: isolated topology sends zero messages and keeps trust equal', () => {
  const res = runSimulation({
    seed: 99,
    ticks: 60,
    unitCount: 8,
    topology: 'isolated',
    blackboardMode: 'off',
    memoryCapacity: 4,
  });
  assert.equal(res.metrics.messagesSent, 0);
  assert.equal(res.metrics.trustGini, 0);
});

test('structure: problem graph and network builders match Graph.jpg abstractions', () => {
  const g = createDefaultProblemGraph();
  assert.equal(g.nodes.length, 17);
  assert.equal(g.byId.get('GOAL').recipes.length, 2);
  assert.equal(g.byId.get('F_GOAL').truth, false);

  const gb = buildNetwork('groups_bridge', 8);
  assert.equal(gb.groups.length, 2);
  const bridgeEdges = gb.edges.filter((e) => e.isBridge);
  assert.equal(bridgeEdges.length, 1);
});

test('blackboard: structured mode revokes false consensus under challenge across seeded runs', () => {
  let sawRevocation = false;
  let sawHypothesis = false;
  for (let seed = 1; seed <= 40; seed += 1) {
    const res = runSimulation({
      seed,
      ticks: 60,
      unitCount: 8,
      topology: 'groups_bridge',
      speakingOrder: 'free_competition',
      interruptPolicy: 'immediate_interrupt',
      blackboardMode: 'structured',
      memoryCapacity: 4,
      recordTrace: true,
    });
    if (res.metrics.revocations > 0) sawRevocation = true;
    if (res.trace.some((snap) => snap.blackboard.hypotheses.length > 0)) {
      sawHypothesis = true;
    }
    if (sawRevocation && sawHypothesis) break;
  }
  assert.ok(sawHypothesis, 'structured blackboard should record open hypotheses');
  assert.ok(sawRevocation, 'structured blackboard should revoke challenged false consensus');
});

test('empirical hypothesis 1: collaborative groups_bridge beats isolated at M=4', () => {
  const iso = runBatch(
    'iso',
    {
      ticks: 80,
      unitCount: 8,
      topology: 'isolated',
      blackboardMode: 'off',
      memoryCapacity: 4,
    },
    80,
    4000,
  );
  const gb = runBatch(
    'gb',
    {
      ticks: 80,
      unitCount: 8,
      topology: 'groups_bridge',
      speakingOrder: 'novelty_priority',
      interruptPolicy: 'immediate_interrupt',
      blackboardMode: 'structured',
      memoryCapacity: 4,
    },
    80,
    4000,
  );
  assert.ok(
    gb.goalRate > iso.goalRate + 0.5,
    `Expected groups_bridge (${gb.goalRate}) >> isolated (${iso.goalRate})`,
  );
});

test('empirical hypothesis 2: structured blackboard rescues tight memory (M=2, M=3)', () => {
  for (const M of [2, 3]) {
    const off = runBatch(
      `off-${M}`,
      {
        ticks: 80,
        unitCount: 8,
        topology: 'groups_bridge',
        speakingOrder: 'novelty_priority',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'off',
        memoryCapacity: M,
      },
      80,
      5000,
    );
    const on = runBatch(
      `on-${M}`,
      {
        ticks: 80,
        unitCount: 8,
        topology: 'groups_bridge',
        speakingOrder: 'novelty_priority',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
        memoryCapacity: M,
      },
      80,
      5000,
    );
    assert.ok(
      on.goalRate > off.goalRate + 0.15,
      `At M=${M}, expected structured BB (${on.goalRate}) > off (${off.goalRate}) + 0.15`,
    );
  }
});

test('empirical hypothesis 3: immediate_interrupt + structured BB reduces false consensus vs consensus_only', () => {
  const vulnerable = runBatch(
    'vulnerable',
    {
      ticks: 80,
      unitCount: 8,
      topology: 'all_to_all',
      speakingOrder: 'free_competition',
      interruptPolicy: 'wait_turn',
      blackboardMode: 'consensus_only',
      memoryCapacity: 4,
    },
    80,
    6000,
  );
  const defended = runBatch(
    'defended',
    {
      ticks: 80,
      unitCount: 8,
      topology: 'all_to_all',
      speakingOrder: 'free_competition',
      interruptPolicy: 'immediate_interrupt',
      blackboardMode: 'structured',
      memoryCapacity: 4,
    },
    80,
    6000,
  );
  assert.ok(
    defended.falseRate < vulnerable.falseRate - 0.25,
    `Expected defended falseRate (${defended.falseRate}) < vulnerable (${vulnerable.falseRate}) - 0.25`,
  );
  assert.ok(
    defended.falseEndRate < vulnerable.falseEndRate,
    `Expected defended falseEndRate (${defended.falseEndRate}) < vulnerable (${vulnerable.falseEndRate})`,
  );
});

test('problem graph presets: all 3 presets construct cleanly and run deterministically', () => {
  for (const id of Object.keys(PROBLEM_GRAPH_PRESETS)) {
    const g = createProblemGraph(id);
    assert.ok(g.nodes.length >= 14);
    assert.ok(g.byId.has(g.goalId));
    assert.ok(g.falseGoalIds.length >= 1);
    const a = runSimulation({ seed: 321, ticks: 35, problemGraph: id, topology: 'ring' });
    const b = runSimulation({ seed: 321, ticks: 35, problemGraph: id, topology: 'ring' });
    assert.deepEqual(a.metrics, b.metrics);
  }
});

test('customNetwork: local-interference parallel speakers honor directed edges and weights', () => {
  // Two disconnected 2-unit pairs -> both pairs can talk concurrently
  const neighbors = [[1], [0], [3], [2]];
  const edgeWeights = [
    [0, 1.5, 0, 0],
    [1.5, 0, 0, 0],
    [0, 0, 0, 1.5],
    [0, 0, 1.5, 0],
  ];
  const res = runSimulation({
    seed: 55,
    ticks: 30,
    unitCount: 4,
    topology: 'custom',
    customNetwork: { neighbors, edgeWeights, speakBias: [0.5, 0, 0.5, 0] },
    memoryCapacity: 4,
  });
  assert.ok(res.metrics.messagesSent > 0);
  const gm = computeGraphMetrics(
    [
      [0, 1, 0, 0],
      [1, 0, 0, 0],
      [0, 0, 0, 1],
      [0, 0, 1, 0],
    ],
    [0.5, 0, 0.5, 0],
  );
  assert.equal(gm.edgeCount, 4);
  assert.ok(gm.modularity > 0.4);
});

test('RL topology smoke: REINFORCE produces valid finite probabilities and graph metrics', () => {
  const res = trainRlTopology({ updates: 6, batchSize: 4, ticks: 40, commCost: 0.2, seed: 101 });
  assert.equal(res.trainLog.length, 6);
  assert.ok(Number.isFinite(res.graphMetrics.edgeDensity));
  assert.ok(res.graphMetrics.edgeDensity >= 0 && res.graphMetrics.edgeDensity <= 1);
  for (const row of res.probs) {
    for (const p of row) {
      assert.ok(Number.isFinite(p) && p >= 0 && p <= 1);
    }
  }
});

test('RL neurons: three-factor local RL solves staggered AND+trap task with sparse pruning', () => {
  const rl = trainRlNeurons({ mode: 'three_factor_rl', episodes: 20000, seed: 202607, initSeed: 777 });
  assert.ok(rl.finalStats.density < 0.35, `Expected sparse circuit density < 0.35, got ${rl.finalStats.density}`);
  assert.equal(rl.finalStats.trapToOutWeight, 0, 'Expected direct trap shortcut IN_F->OUT_GOAL to be pruned');
  const tail = rl.trainLog.slice(-4);
  const meanAcc = tail.reduce((a, r) => a + r.accuracy, 0) / tail.length;
  assert.ok(meanAcc > 0.90, `Expected final rolling accuracy > 0.90, got ${meanAcc}`);
});

test('report generator: writes reports/experiment_report.md from logs/', () => {
  const outPath = generateReport();
  assert.ok(fs.existsSync(outPath));
  const text = fs.readFileSync(outPath, 'utf8');
  assert.ok(text.includes('实验 6'));
  assert.ok(text.includes('实验 7'));
  assert.ok(text.includes('实验 8'));
  assert.ok(text.includes('实验 9'));
  assert.ok(path.basename(outPath) === 'experiment_report.md');
});

test('guide generator: writes beginner-friendly reports/实验解读.md from logs/', () => {
  const outPath = generateGuide();
  assert.ok(fs.existsSync(outPath));
  const text = fs.readFileSync(outPath, 'utf8');
  assert.ok(text.includes('故事一'));
  assert.ok(text.includes('故事二'));
  assert.ok(text.includes('故事三'));
  assert.ok(text.includes('故事四'));
  assert.ok(!text.includes('NaN') && !text.includes('undefined'));
  assert.ok(path.basename(outPath) === '实验解读.md');
});

test('procedural graph generator: deterministic, valid structure, and label-free rootPremiseCounts', () => {
  const g1 = generateProceduralProblemGraph(70001);
  const g2 = generateProceduralProblemGraph(70001);
  assert.equal(g1.nodes.length, g2.nodes.length);
  assert.ok(g1.byId.has('GOAL'));
  assert.ok(g1.falseGoalIds.length >= 1);
  assert.ok(g1.rootPremiseCounts.get('GOAL') >= 2);
});

test('dynamic rewiring: onWindowPolicy receives strictly label-free obs and records trajectory', () => {
  const seenKeys = new Set();
  const g = generateProceduralProblemGraph(70005);
  const res = runSimulation({
    seed: 101,
    ticks: 40,
    unitCount: 8,
    problemGraphInstance: g,
    policyWindow: 5,
    onWindowPolicy: (obs) => {
      Object.keys(obs).forEach((k) => seenKeys.add(k));
      return {
        intraWeight: 1.5,
        bridgeWeight: 1.2,
        globalProb: 0.1,
        talkGate: 1,
      };
    },
  });
  assert.ok(res.metrics.epistemic);
  assert.ok(res.metrics.dynamicTrajectory);
  assert.ok(res.metrics.dynamicTrajectory.early);
  assert.ok(!seenKeys.has('truth') && !seenKeys.has('goalId') && !seenKeys.has('falseGoalIds'));
});

test('Exp 8 dynamic GRPO smoke: runs without NaN and produces policy weights', () => {
  const out = trainDynamicRoomGRPO({
    regime: 'grpo_epistemic_intrinsic',
    updates: 3,
    tasksPerStep: 2,
    groupSize: 3,
    ticks: 35,
    seed: 303,
  });
  assert.equal(out.trainLog.length, 3);
  for (const row of out.W) {
    for (const val of row) assert.ok(Number.isFinite(val));
  }
});

test('Exp 9 neuron pretrain + binary GRPO: pretraining boosts short-budget sparse binary RL', () => {
  const evalPath = path.resolve('logs/exp9_neuron_pretrain_grpo_eval.json');
  assert.ok(fs.existsSync(evalPath));
  const data = JSON.parse(fs.readFileSync(evalPath, 'utf8'));
  assert.ok(
    data.results.pretrain_plus_binary_grpo.accuracy > data.results.binary_grpo_short.accuracy + 0.15,
    'Expected unsupervised pretraining + binary GRPO to strongly outperform short-budget scratch RL',
  );
  assert.ok(
    data.results.pretrain_plus_binary_grpo.falseTrapRate < data.results.unsup_predictive_only.falseTrapRate,
    'Expected sparse binary GRPO to reduce false trap rate after pretraining',
  );
});

test('scaling topologies: N=1 and N=32 modular_clusters run cleanly across all presets', () => {
  const n1 = buildNetwork('modular_clusters', 1);
  assert.equal(n1.unitCount, 1);
  assert.equal(n1.edges.length, 0);

  const n32 = buildNetwork('modular_clusters', 32);
  assert.equal(n32.groups.length, 8);
  assert.ok(n32.edges.length > 0);

  const r = runSimulation({
    seed: 707,
    ticks: 40,
    unitCount: 32,
    problemGraph: 'large_research_web',
    topology: 'modular_clusters',
    blackboardCap: 14,
  });
  assert.equal(r.finalState.units.length, 32);

  // Also ensure star_leader handles N=1 without null crash
  const s1 = runSimulation({
    seed: 708,
    ticks: 20,
    unitCount: 1,
    problemGraph: 'large_research_web',
    topology: 'star_leader',
  });
  assert.equal(s1.metrics.messagesSent, 0);
});

test('Exp 11 bottleneck invariant: M=3 teams cannot solve 4-way simultaneous step while M=8 large can', () => {
  const smallTeam = runSimulation({
    seed: 110000,
    ticks: 100,
    unitCount: 16,
    problemGraph: 'high_arity_bottleneck',
    topology: 'modular_clusters',
    memoryCapacity: 3,
    blackboardMode: 'structured',
    blackboardCap: 8,
  });
  assert.equal(smallTeam.metrics.goalReached, false);

  const largeSolo = runSimulation({
    seed: 110000,
    ticks: 100,
    unitCount: 1,
    problemGraph: 'high_arity_bottleneck',
    topology: 'isolated',
    memoryCapacity: 8,
    blackboardMode: 'off',
    abilities: {
      assocScale: 1.45,
      detectFalseProb: 0.45,
      falseRejectProb: 0.02,
      speakThreshold: 0.34,
      blackboardReadProb: 0.45,
    },
  });
  assert.equal(largeSolo.metrics.goalReached, true);
});

test('reports include Exp 10 scaling law and Exp 11 small vs large results', () => {
  const rep = fs.readFileSync(generateReport(), 'utf8');
  const guide = fs.readFileSync(generateGuide(), 'utf8');
  assert.ok(rep.includes('实验 10') && rep.includes('实验 11'));
  assert.ok(rep.includes('实验 12') && rep.includes('实验 13') && rep.includes('实验 14'));
  assert.ok(rep.includes('实验 15') && rep.includes('实验 16') && rep.includes('实验 17') && rep.includes('实验 18'));
  assert.ok(guide.includes('故事五') && guide.includes('故事六') && guide.includes('故事七') && guide.includes('故事八') && guide.includes('故事九') && guide.includes('故事十'));
  assert.ok(!guide.includes('NaN') && !guide.includes('undefined'));
});

test('realism features: local_squad/hierarchical BB, tx noise, byzantine nodes, and paradigm shift run cleanly', () => {
  const rLocal = runSimulation({
    seed: 901,
    ticks: 40,
    unitCount: 16,
    problemGraph: 'large_research_web',
    topology: 'modular_clusters',
    blackboardMode: 'structured',
    blackboardScope: 'local_squad',
    blackboardCap: 12,
    transmissionNoise: 0.2,
  });
  assert.equal(rLocal.finalState.units.length, 16);

  const rByz = runSimulation({
    seed: 902,
    ticks: 40,
    unitCount: 16,
    problemGraph: 'synthesis_with_trap',
    topology: 'ring',
    byzantineFraction: 0.25,
    blackboardMode: 'structured',
    blackboardScope: 'hierarchical',
  });
  assert.ok(rByz.metrics.messagesSent > 0);

  const rShift = runSimulation({
    seed: 903,
    ticks: 60,
    unitCount: 16,
    problemGraph: 'shifting_goal_web',
    topology: 'ring',
    paradigmShiftTick: 25,
  });
  assert.equal(typeof rShift.metrics.shiftRecovered, 'boolean');
});

test('Exp 15 mechanisms: small_world_clusters, gossipInterval, and GWT pulse run cleanly and deterministically', () => {
  const sw1 = buildNetwork('small_world_clusters', 32, 77);
  const sw2 = buildNetwork('small_world_clusters', 32, 77);
  assert.equal(sw1.groups.length, 8);
  assert.equal(sw1.edges.length, sw2.edges.length);

  const rGossip = runSimulation({
    seed: 1501,
    ticks: 40,
    unitCount: 32,
    problemGraph: 'large_research_web',
    topology: 'modular_clusters',
    blackboardMode: 'structured',
    blackboardScope: 'local_squad',
    gossipInterval: 3,
    blackboardCap: 14,
  });
  assert.ok(rGossip.metrics.messagesSent > 0);
  assert.equal(rGossip.finalState.units.length, 32);

  const rGwt = runSimulation({
    seed: 1502,
    ticks: 40,
    unitCount: 32,
    problemGraph: 'large_research_web',
    topology: 'modular_clusters',
    blackboardMode: 'structured',
    blackboardScope: 'local_squad',
    gwtCapacity: 4,
    gwtInterval: 4,
    blackboardCap: 14,
  });
  assert.ok(rGwt.metrics.messagesSent > 0);
  assert.equal(rGwt.finalState.units.length, 32);

  const rZero = runSimulation({
    seed: 1503,
    ticks: 40,
    unitCount: 32,
    problemGraph: 'large_research_web',
    topology: 'modular_clusters',
    blackboardMode: 'off',
    gossipInterval: 3,
  });
  assert.ok(rZero.metrics.messagesSent > 0);
});

test('Exp 16 modular neurons: thalamic mask forbids direct cross-module edges and smoke-trains cleanly', () => {
  const mask = buildModularMask('thalamic_relay_hub');
  // M1 hidden indices 3..11 must have zero direct connections to M2 hidden indices 15..23
  for (let i = 3; i <= 11; i += 1) {
    for (let j = 15; j <= 23; j += 1) {
      assert.equal(mask[i][j], 0);
      assert.equal(mask[j][i], 0);
    }
  }
  const out = trainModularNeurons({ topology: 'thalamic_relay_hub', episodes: 200, seed: 1601, initSeed: 1602 });
  assert.ok(out.initialEdges > 0);
  assert.ok(Number.isFinite(out.b[26]));
});

test('Exp 17 engine: RevocableBlackboard cascade-revokes dependents and blocks revoked reuse', () => {
  const bb = new RevocableBlackboard();
  bb.propose({ id: 'base_claim', author: 'scout_1', kind: 'claim', summary: 'x=1', deps: [] });
  bb.propose({ id: 'derived', author: 'synth', kind: 'candidate', summary: 'y=2', deps: ['base_claim'] });
  bb.verifyPass('derived', { passed: true }, 2);
  const rev = bb.revoke('base_claim', 'counterexample found', 'x!=1', 'verifier', 3);
  assert.deepEqual(rev.revokedIds.sort(), ['base_claim', 'derived']);
  assert.equal(bb.verified.size, 0);
  const blocked = bb.propose({ id: 'repeat', author: 'scout_2', kind: 'claim', summary: 'retry', deps: ['base_claim'] });
  assert.equal(blocked.accepted, false);
  const txt = bb.renderCompact();
  assert.ok(txt.includes('[VERIFIED]') && txt.includes('[REVOKED_DO_NOT_REPEAT]') && txt.includes('x!=1'));
});

test('Exp 17 engine: VerifierGate checks math and isolates code patches from source dir', async () => {
  const gate = new VerifierGate();
  const mathOk = await gate.verify(MATH_TASKS[0], MATH_TASKS[0].referenceAnswer);
  assert.equal(mathOk.passed, true);
  const mathBad = await gate.verify(MATH_TASKS[0], { x: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
  assert.equal(mathBad.passed, false);
  assert.ok(mathBad.counterexample.length > 0);

  const c1 = CODE_TASKS[0];
  const origLedger = fs.readFileSync(path.join(c1.taskDir, 'ledger.js'), 'utf8');
  const buggy = await gate.verify(c1, { files: {} });
  assert.equal(buggy.passed, false);
  assert.equal(fs.readFileSync(path.join(c1.taskDir, 'ledger.js'), 'utf8'), origLedger);
});

test('Exp 17 engine: DiscussingRoomEngine early-stops on pass and sparsely escalates on fail', async () => {
  const task = MATH_TASKS[2]; // M3_crypt_tuple6
  const ledger = new TelemetryLedger();

  // Case 1: Helium synthesizer passes -> 0 Carbon calls
  const earlyAdapter = {
    async call({ role }) {
      if (role.startsWith('scout_')) return { reply: '{"cards":[{"id":"c1","summary":"hint"}]}', wallClockMs: 100 };
      return { reply: '```json\n{"a":11,"b":4,"c":9,"d":3,"e":10,"f":6}\n```', wallClockMs: 200 };
    },
  };
  const eng1 = new DiscussingRoomEngine({ adapter: earlyAdapter, ledger });
  const r1 = await eng1.runTask(task, 'P4_discussing_room_engine');
  assert.equal(r1.verifierResult.passed, true);
  assert.equal(r1.escalated, false);
  assert.equal(r1.serialRounds, 2);

  // Case 2: Helium synthesizer fails -> cascade revoke -> Carbon rescues
  const escAdapter = {
    async call({ role }) {
      if (role.startsWith('scout_')) return { reply: '{"cards":[{"id":"c1","summary":"bad"}]}', wallClockMs: 100 };
      if (role === 'helium_synthesizer') return { reply: '```json\n{"a":1,"b":2,"c":3,"d":4,"e":5,"f":6}\n```', wallClockMs: 150 };
      return { reply: '```json\n{"a":11,"b":4,"c":9,"d":3,"e":10,"f":6}\n```', wallClockMs: 500 };
    },
  };
  const eng2 = new DiscussingRoomEngine({ adapter: escAdapter, ledger });
  const r2 = await eng2.runTask(task, 'P4_discussing_room_engine');
  assert.equal(r2.verifierResult.passed, true);
  assert.equal(r2.escalated, true);
  assert.equal(r2.serialRounds, 3);
  assert.ok(r2.blackboardStats.totalRevocations >= 1);
  const sum = ledger.summarizeAll([5, 10, 15]).P4_discussing_room_engine;
  assert.equal(sum.tasksTotal, 2);
  assert.equal(sum.escalationRate, 0.5);
});

test('Exp 18 ablation: summary invariants hold and verifier/oracle stay separated', () => {
  const sumPath = path.resolve('logs/exp18_neuron_ablation_summary.json');
  assert.ok(fs.existsSync(sumPath));
  const data = JSON.parse(fs.readFileSync(sumPath, 'utf8'));
  assert.equal(data.zeroLiveLlmCalls, true);
  assert.equal(data.summaries.B_no_strong_escalation.escalationRate, 0);
  assert.equal(data.summaries.F_full_ctx_simple_serial.escalationRate, 0);
  assert.equal(data.summaries.D_no_process_verifier.avgVerifierCalls, 0);
  assert.ok(data.summaries.A_full_P4.exactMatchRate > data.summaries.F0_lossy_serial_ref.exactMatchRate);

  const oracle = finalOracleEvaluate([1, 0, 1, 0, 1, 0, 1, 0], [1, 0, 1, 0, 1, 0, 1, 1]);
  assert.equal(oracle.exactMatch, false);
  const proc = processVerifierGate([1, 0, 1, 0, 1, 0, 1, 0], [1, 0, 1, 0, 1, 0, 1, 1]);
  assert.deepEqual(proc, { passed: false, localPass: true, ifacePass: true, coupledPass: false });

  // Small smoke run (no disk overwrite)
  const smoke = runExp18({ stdCount: 10, hardCount: 10, writeLogs: false });
  assert.ok(Number.isFinite(smoke.summaries.A_full_P4.exactMatchRate));
});

test('MiniLatentTransformer: numerical gradient check and bit-exact KV-cache step equivalence', () => {
  const model = new MiniLatentTransformer({
    vocabSize: 12,
    dModel: 8,
    nHeads: 2,
    nLayers: 2,
    dFF: 12,
    maxSeqLen: 12,
    seed: 19,
  });
  const tokens = [1, 3, 2, 5, 4, 7];
  const targets = [3, 2, 5, 4, 7, 8];
  const mask = [0, 1, 1, 1, 0, 1];
  const gc = checkNumericalGradients(model, tokens, targets, mask);
  assert.ok(gc.maxAbsErr < 1e-4, `Expected maxAbsErr < 1e-4, got ${gc.maxAbsErr}`);

  const full = model.forwardSequence(tokens);
  const kv = model.createEmptyKvCache();
  let maxKvDiff = 0;
  for (let t = 0; t < tokens.length; t += 1) {
    const step = model.forwardStep(model.getTokenEmbedding(tokens[t]), t, kv);
    for (let v = 0; v < model.vocabSize; v += 1) {
      maxKvDiff = Math.max(maxKvDiff, Math.abs(step.logits[v] - full.logits[t][v]));
    }
  }
  assert.ok(maxKvDiff < 1e-10, `Expected incremental KV cache diff < 1e-10, got ${maxKvDiff}`);
});

test('LatentMAS operators: closed-form ridge W_a alignment and KV byte accounting', () => {
  const model = new MiniLatentTransformer({
    vocabSize: 16,
    dModel: 12,
    nHeads: 3,
    nLayers: 2,
    dFF: 24,
    maxSeqLen: 12,
    seed: 42,
    outSpaceNoise: 0.08,
  });
  const align = model.computeAlignmentMatrix(1e-2);
  assert.ok(Number.isFinite(align.meanCosineSim) && Number.isFinite(align.meanInNorm));
  assert.ok(align.meanCosineSim > align.rawHiddenCosineSim);
  assert.ok(align.meanCosineSim > 0.85, `Expected W_a cosine > 0.85, got ${align.meanCosineSim}`);

  assert.equal(kvCacheBytes(10, 2, 20, 4), 2 * 2 * 10 * 20 * 4);
  assert.equal(kvCacheBytes(10, 2, 20, 2), 2 * 2 * 10 * 20 * 2);
  assert.equal(estimateQwen3_8B_KvBytes(1024), 2 * 36 * 1024 * 8 * 128 * 2);
});

test('Exp 19 LatentMAS: logged summary invariants, smoke run, and dual-report inclusion', () => {
  const sumPath = path.resolve('logs/exp19_latent_mas_summary.json');
  assert.ok(fs.existsSync(sumPath));
  const data = JSON.parse(fs.readFileSync(sumPath, 'utf8'));
  assert.equal(data.zeroLiveLlmCalls, true);
  assert.equal(data.fiveQuestions.length, 5);

  const requiredGroups = [
    'A_single_nl',
    'B_single_latent',
    'C_multi_nl',
    'D_multi_latent',
    'C_sharded_nl',
    'D_sharded_latent',
    'D_modelB_ref',
    'D_hetero_unaligned',
    'D_no_Wa',
  ];
  for (const g of requiredGroups) {
    assert.ok(data.summaries[g], `Missing Exp 19 group ${g}`);
  }
  assert.equal(data.summaries.A_single_nl.avgCommBytesFP32, 0);
  assert.equal(data.summaries.B_single_latent.avgCommBytesFP32, 0);
  assert.equal(data.bVsDVerdict.flopsRatio_D_over_B, 1);
  assert.ok(data.summaries.D_sharded_latent.accuracy > data.summaries.C_sharded_nl.accuracy);
  assert.ok(data.summaries.D_multi_latent.accuracy > data.summaries.D_hetero_unaligned.accuracy);
  assert.ok(data.summaries.D_modelB_ref.accuracy > data.summaries.D_hetero_unaligned.accuracy);

  const reportText = fs.readFileSync(path.resolve('reports/experiment_report.md'), 'utf8');
  const guideText = fs.readFileSync(path.resolve('reports/实验解读.md'), 'utf8');
  assert.ok(reportText.includes('实验 19') && !reportText.includes('NaN') && !reportText.includes('undefined'));
  assert.ok(guideText.includes('故事十一') && !guideText.includes('NaN') && !guideText.includes('undefined'));

  // Minimal smoke run (no disk overwrite)
  const smoke = runExp19({ trainCount: 20, testCount: 10, epochs: 1, batchSize: 10, writeLogs: false });
  assert.ok(Number.isFinite(smoke.summaries.D_multi_latent.accuracy));
  assert.equal(smoke.bVsDVerdict.flopsRatio_D_over_B, 1);
});

test('Exp 20 cognitive boundary: analytical gradients pass machine-precision check', () => {
  const gc = checkExp20Gradients();
  assert.ok(gc.maxAbsErr < 1e-4, `Expected maxAbsErr < 1e-4, got ${gc.maxAbsErr}`);
});

test('Exp 20 cognitive boundary: logged summary invariants, smoke run, and dual-report inclusion', () => {
  const sumPath = path.resolve('logs/exp20_cognitive_boundary_summary.json');
  assert.ok(fs.existsSync(sumPath));
  const data = JSON.parse(fs.readFileSync(sumPath, 'utf8'));
  assert.equal(data.zeroLiveLlmCalls, true);
  assert.equal(data.keyVerdicts.isoParamCheck, true);

  const archs = [
    'S0_solo_isoparam',
    'C1_low_coupling',
    'C2_mid_coupling',
    'C3_high_coupling',
    'C4_selective_three_bus',
  ];
  for (const a of archs) {
    assert.ok(data.architectures[a], `Missing Exp 20 arch ${a}`);
    assert.ok(Number.isFinite(data.architectures[a].emergentConcepts.fineFactorR2));
    assert.ok(Number.isFinite(data.architectures[a].emergentConcepts.effectiveRank));
  }
  assert.ok(data.keyVerdicts.c4BlueRateOnT2 > data.keyVerdicts.c4BlueRateOnT1);
  assert.ok(data.keyVerdicts.c4BlueRateOnT3 > data.keyVerdicts.c4BlueRateOnT1);
  assert.ok(
    data.architectures.C3_high_coupling.tasks.T2_latent_sum.accuracy >
      data.architectures.C1_low_coupling.tasks.T2_latent_sum.accuracy,
  );
  assert.ok(
    data.architectures.C3_high_coupling.summary.t5OodAccuracy >
      data.architectures.S0_solo_isoparam.summary.t5OodAccuracy,
  );
  assert.ok(
    data.architectures.C4_selective_three_bus.summary.t5OodAccuracy >
      data.architectures.S0_solo_isoparam.summary.t5OodAccuracy,
  );

  const reportText = fs.readFileSync(path.resolve('reports/experiment_report.md'), 'utf8');
  const guideText = fs.readFileSync(path.resolve('reports/实验解读.md'), 'utf8');
  assert.ok(reportText.includes('实验 20') && !reportText.includes('${') && !reportText.includes('NaN') && !reportText.includes('undefined'));
  assert.ok(guideText.includes('故事十二') && !guideText.includes('${') && !guideText.includes('NaN') && !guideText.includes('undefined'));

  const smoke = runExp20({
    trainPerTask: 30,
    testPerTask: 20,
    probeTrainCount: 30,
    transferTrainCount: 16,
    epochs: 1,
    transferEpochs: 1,
    batchSize: 16,
    writeLogs: false,
  });
  assert.ok(Number.isFinite(smoke.architectures.C4_selective_three_bus.summary.avgT123Accuracy));
});

test('Exp 21 protocol evolution: frozen base weights invariant, reward dominance, and dual-report inclusion', () => {
  const sumPath = path.resolve('logs/exp21_protocol_evolution_summary.json');
  assert.ok(fs.existsSync(sumPath));
  const data = JSON.parse(fs.readFileSync(sumPath, 'utf8'));
  assert.equal(data.zeroLiveLlmCalls, true);
  assert.equal(data.baseWeightsUnchanged, true);

  const e1 = data.protocols.E1_rl_evolved_protocol;
  const b0 = data.protocols.B0_unadapted_raw_freeze;
  const b1 = data.protocols.B1_fixed_isolate;
  const b2 = data.protocols.B2_fixed_green_sym;
  const b3 = data.protocols.B3_fixed_full_latent;
  assert.ok(e1.overallAvgReward > b0.overallAvgReward);
  assert.ok(e1.overallAvgReward > b1.overallAvgReward);
  assert.ok(e1.overallAvgReward > b2.overallAvgReward);
  assert.ok(e1.overallAvgReward > b3.overallAvgReward);
  assert.ok(e1.overallAvgBytes < b3.overallAvgBytes);
  assert.ok(e1.emergentMetrics.r1IsolateRate >= 0.9);
  assert.ok(e1.emergentMetrics.r2GreenSymRate >= 0.9);
  assert.ok(e1.emergentMetrics.r3DirectedRoutingAcc >= 0.8);
  assert.ok(e1.emergentMetrics.r4HardR2LatentRewireRate >= 0.9);
  assert.ok(e1.emergentMetrics.r4HardRescueGain_pp > 20);

  const reportText = fs.readFileSync(path.resolve('reports/experiment_report.md'), 'utf8');
  const guideText = fs.readFileSync(path.resolve('reports/实验解读.md'), 'utf8');
  assert.ok(reportText.includes('实验 21') && !reportText.includes('${') && !reportText.includes('NaN') && !reportText.includes('undefined'));
  assert.ok(guideText.includes('故事十三') && !guideText.includes('${') && !guideText.includes('NaN') && !guideText.includes('undefined'));

  const smoke = runExp21({
    pretrainCount: 40,
    pretrainEpochs: 2,
    warmupSteps: 20,
    grpoUpdates: 10,
    episodesPerUpdate: 4,
    groupSize: 2,
    testPerRegime: 20,
    writeLogs: false,
  });
  assert.equal(smoke.baseWeightsUnchanged, true);
  assert.ok(Number.isFinite(smoke.protocols.E1_rl_evolved_protocol.overallAvgReward));
});

test('Open-source prep: result submission validator, Wilson CI, and path hygiene', () => {
  const ci = wilsonCi95(8, 8);
  assert.equal(ci.low, 0.6756);
  assert.equal(ci.high, 1);

  const example = JSON.parse(fs.readFileSync(path.resolve('schemas/example_submission_exp17.json'), 'utf8'));
  const ok = validateSubmission(example);
  assert.equal(ok.valid, true, `Expected valid example submission, got: ${ok.errors.join('; ')}`);

  const bad = { ...example, schemaVersion: '9.9.9', audit: { ...example.audit, rawTraceSha256: 'not-a-hash', knownConfounds: [] } };
  const fail = validateSubmission(bad);
  assert.equal(fail.valid, false);
  assert.ok(fail.errors.length >= 3);

  const guideText = fs.readFileSync(path.resolve('reports/实验解读.md'), 'utf8');
  assert.ok(!guideText.toLowerCase().includes('d:\\projects\\'));
});

test('OpenAI-compatible adapter + DiscussingRoomEngine: exact usage tokens, explicit tiers, no key leak', async () => {
  const secretKey = 'sk-test-secret-do-not-leak-987654';
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      if (parsed.model === 'fail-model') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `Invalid key ${secretKey}` }));
        return;
      }
      const isStrong = parsed.model === 'qwen3:32b';
      const content = isStrong
        ? '```json\n{"scores":{"ALPHA":634,"BETA":607,"GAMMA":681,"DELTA":621,"EPSILON":759,"ZETA":749},"topPlant":"EPSILON"}\n```'
        : '```json\n{"scores":{"ALPHA":0,"BETA":0,"GAMMA":0,"DELTA":0,"EPSILON":0,"ZETA":0},"topPlant":"ALPHA"}\n```';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{ message: { content } }],
        usage: { prompt_tokens: isStrong ? 120 : 40, completion_tokens: isStrong ? 30 : 10 },
      }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const adapter = createOpenAICompatibleAdapter({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: secretKey,
      timeoutMs: 5000,
    });
    const ledger = new TelemetryLedger();
    const engine = new DiscussingRoomEngine({
      adapter,
      ledger,
      config: { heliumModel: 'qwen3:4b', carbonModel: 'qwen3:32b' },
    });

    const m4 = MATH_TASKS.find((t) => t.id === 'M4_ops_override_ledger');
    const out = await engine.runTask(m4, 'P4_discussing_room_engine');
    assert.equal(out.verifierResult.passed, true);
    assert.equal(out.escalated, true);

    const summary = ledger.summarizeProtocol('P4_discussing_room_engine');
    assert.equal(summary.estimatedTokenCalls, 0);
    assert.ok(summary.exactTokenCalls >= 2);
    assert.equal(summary.carbonTokens, 150);
    assert.ok(summary.heliumTokens > 0);
    assert.equal(JSON.stringify(ledger.calls).includes(secretKey), false);

    // Ensure thrown HTTP error sanitizes leaked API key
    await assert.rejects(
      () => adapter.call({ model: 'fail-model', prompt: 'hi' }),
      (err) => err.message.includes('HTTP 401') && !err.message.includes(secretKey),
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Community benchmark CLI: --dry-run validates tasks and protocols offline', () => {
  const out = execFileSync(
    process.execPath,
    ['src/runCommunityBench.js', '--dry-run', '--tasks=M1,C4', '--protocols=P1,P4'],
    { encoding: 'utf8' },
  );
  assert.ok(out.includes('[DRY RUN]'));
  assert.ok(out.includes('M1_perm9_coupled'));
  assert.ok(out.includes('C4_kvstore_hidden'));
  assert.ok(out.includes('P1_carbon_solo_1shot'));
  assert.ok(out.includes('P4_discussing_room_engine'));
});

