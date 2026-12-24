/**
 * Experiment 8: Procedural Unknown ProblemGraphs + In-Episode Dynamic Topology Rewiring
 * via Label-Free Unsupervised Intrinsic RL vs DeepSeek-R1-Style Outcome-Only GRPO.
 *
 * State-conditioned linear policy pi_theta(a_t | s_t) maps 8 strictly label-free
 * room observables to 4 dynamic controls every 5 ticks:
 *   - intraWeight  in [0, 2.0]  (within-subgroup connectivity & weight)
 *   - bridgeWeight in [0, 2.0]  (cross-subgroup bridge connectivity & weight)
 *   - globalProb   in [0, 1.0]  (stochastic long-range cross-links)
 *   - talkGate     in {0, 1}    (dynamic discuss vs solo-think pause)
 *
 * Compares 3 GRPO reward regimes trained on the SAME 200 unknown procedural graphs:
 *   1. grpo_outcome_only       : binary terminal outcome (goalReached ? 1 : 0) - small comm cost
 *   2. grpo_naive_intrinsic    : ZERO labels; rewards fast consensus (anti-pattern control)
 *   3. grpo_epistemic_intrinsic: ZERO labels; rewards multi-source corroboration + early diversity + dissent survival
 *
 * Evaluated on:
 *   - 100 unseen procedural graphs (seeds 70000..70099)
 *   - 3 OOD classic graphs never seen in training (synthesis_with_trap, multi_trap_maze, deep_serial_chain)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';
import { generateProceduralProblemGraph } from './proceduralGraph.js';
import { runSimulation } from './simulation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

const NUM_FEATURES = 8;
const NUM_ACTIONS = 4; // intraLogit, bridgeLogit, globalLogit, talkLogit
const FEATURE_NAMES = [
  'bias',
  'timeFrac',
  'activeDiversity',
  'topConsensusShare',
  'recentChallengeRate',
  'recentNoveltyRate',
  'bbFillRatio',
  'maxActiveRootBreadth',
];
const ACTION_NAMES = ['intraWeight', 'bridgeWeight', 'globalProb', 'talkGate'];

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function randn(rng) {
  const u1 = Math.max(1e-7, rng.next());
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function obsToFeatures(obs) {
  return [
    1.0,
    obs.timeFrac ?? 0,
    obs.activeDiversity ?? 0,
    obs.topConsensusShare ?? 0,
    obs.recentChallengeRate ?? 0,
    obs.recentNoveltyRate ?? 0,
    obs.bbFillRatio ?? 0,
    obs.maxActiveRootBreadth ?? 0,
  ];
}

function computeRegimeReward(regime, metrics, ticks) {
  const commPenalty = 0.10 * Math.min(1.5, metrics.messagesSent / 1000);
  const ep = metrics.epistemic || {};

  if (regime === 'grpo_outcome_only') {
    // DeepSeek-R1 style: strictly sparse terminal outcome + small comm cost (no step reward, no trap label)
    return (metrics.goalReached ? 1.0 : 0.0) - commPenalty;
  }

  if (regime === 'grpo_naive_intrinsic') {
    // Label-free anti-pattern: reward fast high consensus without corroboration or diversity
    const speedBonus = ep.firstConsensusTick
      ? 1 - ep.firstConsensusTick / ticks
      : 0;
    return (ep.finalTopConsensusShare ?? 0) + 0.4 * speedBonus - commPenalty;
  }

  if (regime === 'grpo_epistemic_intrinsic') {
    // Purely unsupervised epistemic reward (ZERO access to truth, GOAL, or falseGoalIds)
    const breadth = Math.min(1, (ep.finalConsensusRootBreadth ?? 0) / 3.5);
    const share = ep.finalTopConsensusShare ?? 0;
    const earlyDiv = Math.min(1, (ep.earlyDiversity ?? 0) / 6.0);
    const dissentBonus = ep.hadDissentAndSurvived ? 1.0 : 0.0;
    return 0.55 * breadth + 0.25 * share + 0.20 * earlyDiv + 0.15 * dissentBonus - commPenalty;
  }

  throw new Error(`Unknown reward regime: ${regime}`);
}

function makePolicyCallback(W, rng = null, noiseStd = 0, recorder = null) {
  return (obs) => {
    const x = obsToFeatures(obs);
    const logits = new Array(NUM_ACTIONS).fill(0);
    for (let k = 0; k < NUM_ACTIONS; k += 1) {
      let s = 0;
      for (let d = 0; d < NUM_FEATURES; d += 1) s += W[k][d] * x[d];
      logits[k] = clamp(s, -4.0, 4.0);
    }

    const noise = new Array(3).fill(0);
    const sampledLogits = new Array(3);
    for (let k = 0; k < 3; k += 1) {
      noise[k] = noiseStd > 0 ? randn(rng) * noiseStd : 0;
      sampledLogits[k] = clamp(logits[k] + noise[k], -4.5, 4.5);
    }

    const talkProb = sigmoid(logits[3]);
    const talkGate = noiseStd > 0 ? (rng.chance(talkProb) ? 1 : 0) : (talkProb >= 0.5 ? 1 : 0);

    if (recorder) {
      recorder.push({ x, logits, noise, talkProb, talkGate });
    }

    return {
      intraWeight: 2.0 * sigmoid(sampledLogits[0]),
      bridgeWeight: 2.0 * sigmoid(sampledLogits[1]),
      globalProb: sigmoid(sampledLogits[2]),
      talkGate,
    };
  };
}

function meanPhaseObj(arr) {
  const valid = arr.filter(Boolean);
  if (!valid.length) return null;
  const avg = (key) =>
    Number((valid.reduce((a, p) => a + p[key], 0) / valid.length).toFixed(3));
  return {
    density: avg('density'),
    intraWeight: avg('intraWeight'),
    bridgeWeight: avg('bridgeWeight'),
    globalProb: avg('globalProb'),
    talkRate: avg('talkRate'),
  };
}

/**
 * Trains a dynamic in-episode rewiring policy via GRPO (zero value critic).
 */
export function trainDynamicRoomGRPO(options = {}) {
  const {
    regime = 'grpo_epistemic_intrinsic',
    updates = 50,
    tasksPerStep = 4,
    groupSize = 6,
    lr = 0.08,
    noiseStdInit = 0.85,
    noiseStdFinal = 0.25,
    l2 = 0.008,
    ticks = 80,
    policyWindow = 5,
    seed = 202608,
    taskSeedBase = 50000,
  } = options;

  const rng = createRng(seed);
  // Start from neutral policy (slightly open talk bias so early rollouts actually communicate)
  const W = Array.from({ length: NUM_ACTIONS }, () => new Array(NUM_FEATURES).fill(0));
  W[3][0] = 0.4; // talk bias slightly > 0.5 initially

  const mW = Array.from({ length: NUM_ACTIONS }, () => new Array(NUM_FEATURES).fill(0));
  const vW = Array.from({ length: NUM_ACTIONS }, () => new Array(NUM_FEATURES).fill(0));
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;

  const trainLog = [];

  for (let step = 1; step <= updates; step += 1) {
    const progress = (step - 1) / Math.max(1, updates - 1);
    const noiseStd = noiseStdInit * (1 - progress) + noiseStdFinal * progress;
    const varInv = 1 / (noiseStd * noiseStd + 1e-6);

    const grad = Array.from({ length: NUM_ACTIONS }, () => new Array(NUM_FEATURES).fill(0));
    let totalRollouts = 0;
    let rewardSum = 0;
    let diagGoals = 0;
    let diagFalseEnd = 0;
    const earlyPhases = [];
    const midPhases = [];
    const latePhases = [];

    for (let t = 0; t < tasksPerStep; t += 1) {
      // Sample a brand-new unseen procedural problem graph for this step
      const graphSeed = taskSeedBase + step * 10 + t;
      const graph = generateProceduralProblemGraph(graphSeed);

      const group = [];
      let gRewardSum = 0;

      for (let g = 0; g < groupSize; g += 1) {
        const rec = [];
        const simSeed = graphSeed * 100 + g;
        const res = runSimulation({
          seed: simSeed,
          ticks,
          unitCount: 8,
          problemGraphInstance: graph,
          speakingOrder: 'free_competition',
          interruptPolicy: 'immediate_interrupt',
          blackboardMode: 'structured',
          memoryCapacity: 4,
          policyWindow,
          onWindowPolicy: makePolicyCallback(W, rng, noiseStd, rec),
          recordTrace: false,
        });

        const reward = computeRegimeReward(regime, res.metrics, ticks);
        gRewardSum += reward;
        rewardSum += reward;
        if (res.metrics.goalReached) diagGoals += 1;
        if (res.metrics.falseConsensusActiveAtEnd) diagFalseEnd += 1;
        if (res.metrics.dynamicTrajectory) {
          earlyPhases.push(res.metrics.dynamicTrajectory.early);
          midPhases.push(res.metrics.dynamicTrajectory.mid);
          latePhases.push(res.metrics.dynamicTrajectory.late);
        }
        group.push({ rec, reward });
        totalRollouts += 1;
      }

      // GRPO: within-group relative advantage (no critic network)
      const mu = gRewardSum / groupSize;
      let variance = 0;
      for (const ro of group) variance += (ro.reward - mu) * (ro.reward - mu);
      const std = Math.sqrt(variance / groupSize);
      if (std < 1e-5) continue; // Zero-variance group contributes no policy gradient

      for (const ro of group) {
        const adv = clamp((ro.reward - mu) / (std + 1e-4), -3, 3);
        const wLen = Math.max(1, ro.rec.length);
        for (const stepRec of ro.rec) {
          const { x, noise, talkProb, talkGate } = stepRec;
          for (let k = 0; k < 3; k += 1) {
            const gScale = (adv * noise[k] * varInv) / wLen;
            for (let d = 0; d < NUM_FEATURES; d += 1) {
              grad[k][d] += gScale * x[d];
            }
          }
          const tScale = (adv * (talkGate - talkProb)) / wLen;
          for (let d = 0; d < NUM_FEATURES; d += 1) {
            grad[3][d] += tScale * x[d];
          }
        }
      }
    }

    // Normalize gradient across rollouts + mild L2 regularization + Adam ascent
    const b1c = 1 - Math.pow(beta1, step);
    const b2c = 1 - Math.pow(beta2, step);
    for (let k = 0; k < NUM_ACTIONS; k += 1) {
      for (let d = 0; d < NUM_FEATURES; d += 1) {
        const g = grad[k][d] / Math.max(1, totalRollouts) - l2 * W[k][d];
        mW[k][d] = beta1 * mW[k][d] + (1 - beta1) * g;
        vW[k][d] = beta2 * vW[k][d] + (1 - beta2) * g * g;
        const mh = mW[k][d] / b1c;
        const vh = vW[k][d] / b2c;
        W[k][d] = clamp(W[k][d] + (lr * mh) / (Math.sqrt(vh) + eps), -3.2, 3.2);
      }
    }

    trainLog.push({
      regime,
      step,
      meanReward: Number((rewardSum / totalRollouts).toFixed(4)),
      diagGoalRate: Number((diagGoals / totalRollouts).toFixed(3)),
      diagFalseEndRate: Number((diagFalseEnd / totalRollouts).toFixed(3)),
      early: meanPhaseObj(earlyPhases),
      mid: meanPhaseObj(midPhases),
      late: meanPhaseObj(latePhases),
    });
  }

  return { regime, W, trainLog };
}

function evalDynamicOrStatic(suite, label, evalSeeds, graphFactory, configBuilder) {
  const records = [];
  let goals = 0;
  let falseEnds = 0;
  let msgSum = 0;
  const earlyPhases = [];
  const midPhases = [];
  const latePhases = [];

  for (const seed of evalSeeds) {
    const graph = graphFactory(seed);
    const cfg = configBuilder(seed, graph);
    const res = runSimulation({ ...cfg, seed, recordTrace: false });
    const m = res.metrics;
    if (m.goalReached) goals += 1;
    if (m.falseConsensusActiveAtEnd) falseEnds += 1;
    msgSum += m.messagesSent;
    if (m.dynamicTrajectory) {
      earlyPhases.push(m.dynamicTrajectory.early);
      midPhases.push(m.dynamicTrajectory.mid);
      latePhases.push(m.dynamicTrajectory.late);
    }
    records.push({
      exp: 'exp8_eval',
      suite,
      variant: label,
      seed,
      graphId: graph ? graph.id : cfg.problemGraph,
      metrics: m,
    });
  }

  return {
    suite,
    label,
    trials: evalSeeds.length,
    goalRate: goals / evalSeeds.length,
    falseEndRate: falseEnds / evalSeeds.length,
    meanMsgs: msgSum / evalSeeds.length,
    profile: earlyPhases.length
      ? {
          early: meanPhaseObj(earlyPhases),
          mid: meanPhaseObj(midPhases),
          late: meanPhaseObj(latePhases),
        }
      : null,
    records,
  };
}

export function runExp8() {
  console.log('=== Experiment 8: Procedural Unknown Graphs & Dynamic In-Episode GRPO ===');
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  const regimes = [
    { regime: 'grpo_outcome_only', seed: 202681 },
    { regime: 'grpo_naive_intrinsic', seed: 202682 },
    { regime: 'grpo_epistemic_intrinsic', seed: 202683 },
  ];

  const trained = {};
  const allTrain = [];
  for (const { regime, seed } of regimes) {
    const res = trainDynamicRoomGRPO({
      regime,
      updates: 50,
      tasksPerStep: 4,
      groupSize: 6,
      lr: 0.08,
      seed,
      taskSeedBase: 50000, // Completely disjoint from held-out eval seeds 70000+
    });
    trained[regime] = res;
    allTrain.push(...res.trainLog);
    const tail = res.trainLog.slice(-5);
    const avgGoal = tail.reduce((a, r) => a + r.diagGoalRate, 0) / tail.length;
    const avgR = tail.reduce((a, r) => a + r.meanReward, 0) / tail.length;
    console.log(`  Trained ${regime}: tailReward=${avgR.toFixed(3)}, tailDiagGoal=${(avgGoal * 100).toFixed(1)}%`);
  }

  const trainPath = path.join(LOGS_DIR, 'exp8_dynamic_rl_train.jsonl');
  fs.writeFileSync(trainPath, allTrain.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const zeroW = Array.from({ length: NUM_ACTIONS }, () => new Array(NUM_FEATURES).fill(0));
  zeroW[3][0] = 0.4;

  const baseEnv = {
    ticks: 80,
    unitCount: 8,
    speakingOrder: 'free_competition',
    interruptPolicy: 'immediate_interrupt',
    blackboardMode: 'structured',
    memoryCapacity: 4,
    policyWindow: 5,
  };

  const candidates = [
    {
      label: 'untrained_dynamic',
      build: (graph, preset) => ({
        ...baseEnv,
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
        onWindowPolicy: makePolicyCallback(zeroW, null, 0),
      }),
    },
    {
      label: 'grpo_outcome_only',
      build: (graph, preset) => ({
        ...baseEnv,
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
        onWindowPolicy: makePolicyCallback(trained.grpo_outcome_only.W, null, 0),
      }),
    },
    {
      label: 'grpo_naive_intrinsic',
      build: (graph, preset) => ({
        ...baseEnv,
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
        onWindowPolicy: makePolicyCallback(trained.grpo_naive_intrinsic.W, null, 0),
      }),
    },
    {
      label: 'grpo_epistemic_intrinsic',
      build: (graph, preset) => ({
        ...baseEnv,
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
        onWindowPolicy: makePolicyCallback(trained.grpo_epistemic_intrinsic.W, null, 0),
      }),
    },
    {
      label: 'static_isolated',
      build: (graph, preset) => ({
        ...baseEnv,
        blackboardMode: 'off',
        topology: 'isolated',
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
      }),
    },
    {
      label: 'static_all_to_all',
      build: (graph, preset) => ({
        ...baseEnv,
        topology: 'all_to_all',
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
      }),
    },
    {
      label: 'static_ring',
      build: (graph, preset) => ({
        ...baseEnv,
        topology: 'ring',
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
      }),
    },
    {
      label: 'static_groups_bridge',
      build: (graph, preset) => ({
        ...baseEnv,
        topology: 'groups_bridge',
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
      }),
    },
    {
      label: 'static_star_leader',
      build: (graph, preset) => ({
        ...baseEnv,
        topology: 'star_leader',
        ...(graph ? { problemGraphInstance: graph } : { problemGraph: preset }),
      }),
    },
  ];

  // Suite A: 100 unseen procedural graphs (70000..70099)
  const procSeeds = Array.from({ length: 100 }, (_, i) => 70000 + i);
  const allEval = [];
  const profiles = {};

  console.log('\n  [Held-out 100 Unseen Procedural Graphs]');
  for (const c of candidates) {
    const s = evalDynamicOrStatic(
      'procedural_unseen',
      c.label,
      procSeeds,
      (seed) => generateProceduralProblemGraph(seed),
      (_seed, graph) => c.build(graph, null),
    );
    allEval.push(...s.records);
    if (s.profile) profiles[c.label] = s.profile;
    console.log(
      `    ${c.label}: Goal=${(s.goalRate * 100).toFixed(1)}%, EndFalse=${(s.falseEndRate * 100).toFixed(1)}%, Msgs=${s.meanMsgs.toFixed(0)}`,
    );
  }

  // Suite B: OOD Classic Graphs never seen during training (60 seeds each)
  const oodPresets = ['synthesis_with_trap', 'multi_trap_maze', 'deep_serial_chain'];
  const oodSeeds = Array.from({ length: 60 }, (_, i) => 80000 + i);
  for (const preset of oodPresets) {
    console.log(`\n  [OOD Classic Graph: ${preset}]`);
    for (const c of candidates) {
      const s = evalDynamicOrStatic(
        `ood_${preset}`,
        c.label,
        oodSeeds,
        () => null,
        () => c.build(null, preset),
      );
      allEval.push(...s.records);
      console.log(
        `    ${c.label}: Goal=${(s.goalRate * 100).toFixed(1)}%, EndFalse=${(s.falseEndRate * 100).toFixed(1)}%, Msgs=${s.meanMsgs.toFixed(0)}`,
      );
    }
  }

  const evalPath = path.join(LOGS_DIR, 'exp8_dynamic_rl_eval.jsonl');
  fs.writeFileSync(evalPath, allEval.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const policiesPath = path.join(LOGS_DIR, 'exp8_dynamic_rl_policies.json');
  fs.writeFileSync(
    policiesPath,
    JSON.stringify(
      {
        featureNames: FEATURE_NAMES,
        actionNames: ACTION_NAMES,
        policies: Object.fromEntries(
          Object.entries(trained).map(([k, v]) => [
            k,
            {
              weights: v.W.map((row) => row.map((val) => Number(val.toFixed(3)))),
            },
          ]),
        ),
        dynamicProfilesProcedural: profiles,
      },
      null,
      2,
    ),
    'utf8',
  );

  return { trainPath, evalPath, policiesPath, trained, profiles };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  runExp8();
}
