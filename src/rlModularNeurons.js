/**
 * Experiment 16: Blackboard-Free Modular 28-Neuron Recurrent Circuit under Three-Factor Local RL.
 * Outputs:
 *   - logs/exp16_modular_neurons_train.jsonl
 *   - logs/exp16_modular_neurons_eval.json
 *
 * Strictly zero external blackboard and zero backpropagation.
 * Two separated sensory modules receive staggered clues and loud distracting traps:
 *   Module 1 (M1): IN_A (t=1..2), IN_B (t=2..3), loud IN_F1 (amp=1.5, t=1..2), M1_H0..M1_H8
 *   Module 2 (M2): IN_C (t=1..2), IN_X (t=2..3), loud IN_F2 (amp=1.5, t=1..2), M2_H0..M2_H8
 *   Hub / Readout: TH0 (24), TH1 (25), OUT_GOAL (26, sigmoid), AUX_INT (27, tanh)
 *
 * Target: OUT_GOAL > 0.5 at t=6..7 IFF (A && B && C && X), ignoring IN_F1 & IN_F2.
 *
 * Compares 4 wiring topologies under identical local Three-Factor RL + L1 + pruning:
 *   1. disconnected_modules: M1 and M2 never connect; only M1 projects to OUT_GOAL
 *   2. all_to_all_dense:     full cross-module & relay connectivity (high synapse budget)
 *   3. sparse_bridge_axons:  only 4 bidirectional bridge axons M1_H0,H1 <-> M2_H0,H1
 *   4. thalamic_relay_hub:   zero direct M1<->M2 axons; both modules route through TH0,TH1 -> OUT_GOAL
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

const N_TOTAL = 28;
// Module 1
const IN_A = 0;
const IN_B = 1;
const IN_F1 = 2;
const M1_H = [3, 4, 5, 6, 7, 8, 9, 10, 11];
// Module 2
const IN_C = 12;
const IN_X = 13;
const IN_F2 = 14;
const M2_H = [15, 16, 17, 18, 19, 20, 21, 22, 23];
// Relay & Readout
const TH0 = 24;
const TH1 = 25;
const TH_ALL = [TH0, TH1];
const OUT_GOAL = 26;
const AUX_INT = 27;
const PLASTIC_TARGETS = [...M1_H, ...M2_H, TH0, TH1, OUT_GOAL, AUX_INT];

const TIMESTEPS = 7;
const ALPHA = 0.6;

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

export function buildModularMask(topology) {
  const mask = Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0));
  const connect = (srcs, dsts) => {
    for (const i of srcs) {
      for (const j of dsts) mask[i][j] = 1;
    }
  };

  // Intra-module sensory + recurrent connections (shared by all 4 topologies)
  connect([IN_A, IN_B, IN_F1], M1_H);
  connect(M1_H, M1_H);
  connect([IN_C, IN_X, IN_F2], M2_H);
  connect(M2_H, M2_H);
  // Aux interneuron inhibition on readout
  mask[AUX_INT][OUT_GOAL] = 1;

  if (topology === 'disconnected_modules') {
    connect(M1_H, [OUT_GOAL, AUX_INT]);
    mask[IN_F1][OUT_GOAL] = 1;
    mask[IN_F1][AUX_INT] = 1;
  } else if (topology === 'all_to_all_dense') {
    connect([IN_A, IN_B, IN_F1], M2_H);
    connect([IN_C, IN_X, IN_F2], M1_H);
    connect(M1_H, M2_H);
    connect(M2_H, M1_H);
    connect([IN_A, IN_B, IN_F1, IN_C, IN_X, IN_F2], [TH0, TH1, OUT_GOAL, AUX_INT]);
    connect([...M1_H, ...M2_H], [TH0, TH1, OUT_GOAL, AUX_INT]);
    connect(TH_ALL, [...M1_H, ...M2_H, TH0, TH1, OUT_GOAL, AUX_INT]);
  } else if (topology === 'sparse_bridge_axons') {
    // Only 4 bidirectional long-range bridge axons between M1_H0,H1 and M2_H0,H1
    const m1Bridge = [M1_H[0], M1_H[1]];
    const m2Bridge = [M2_H[0], M2_H[1]];
    connect(m1Bridge, m2Bridge);
    connect(m2Bridge, m1Bridge);
    // Compact readout from both modules' bridge/local neurons + direct trap lure
    connect([M1_H[0], M1_H[1], M1_H[2], M2_H[0], M2_H[1], M2_H[2]], [OUT_GOAL, AUX_INT]);
    mask[IN_F1][OUT_GOAL] = 1;
    mask[IN_F2][OUT_GOAL] = 1;
    mask[IN_F1][AUX_INT] = 1;
    mask[IN_F2][AUX_INT] = 1;
  } else if (topology === 'thalamic_relay_hub') {
    // Zero direct M1 <-> M2 axons! Both modules talk strictly through TH0, TH1
    connect(M1_H, TH_ALL);
    connect(M2_H, TH_ALL);
    connect(TH_ALL, [M1_H[0], M1_H[1], M2_H[0], M2_H[1]]);
    connect(TH_ALL, TH_ALL);
    connect(TH_ALL, [OUT_GOAL, AUX_INT]);
    // Trap leakage to relay/readout so network must actively learn suppression
    mask[IN_F1][TH0] = 1;
    mask[IN_F2][TH1] = 1;
    mask[IN_F1][OUT_GOAL] = 1;
    mask[IN_F2][OUT_GOAL] = 1;
    mask[IN_F1][AUX_INT] = 1;
    mask[IN_F2][AUX_INT] = 1;
  } else {
    throw new Error(`Unknown modular neuron topology: ${topology}`);
  }

  return mask;
}

function countEdges(mask) {
  let c = 0;
  for (let i = 0; i < N_TOTAL; i += 1) {
    for (let j = 0; j < N_TOTAL; j += 1) if (mask[i][j]) c += 1;
  }
  return c;
}

function initWeights(topology, seed) {
  const rng = createRng(seed);
  const mask = buildModularMask(topology);
  const initialEdges = countEdges(mask);
  const w = Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0));
  const b = new Array(N_TOTAL).fill(0);

  for (let i = 0; i < N_TOTAL; i += 1) {
    for (let j = 0; j < N_TOTAL; j += 1) {
      if (mask[i][j]) {
        // Scale init down slightly for dense networks so activations don't saturate immediately
        const scale = topology === 'all_to_all_dense' ? 0.25 : 0.45;
        w[i][j] = (rng.next() - 0.5) * scale;
      }
    }
  }

  // Deliberate latching false-lure bias (traps start loud and seductive)
  w[IN_F1][M1_H[0]] = 0.95;
  w[M1_H[0]][M1_H[0]] = 0.75;
  w[IN_F2][M2_H[0]] = 0.95;
  w[M2_H[0]][M2_H[0]] = 0.75;
  if (mask[IN_F1][OUT_GOAL]) w[IN_F1][OUT_GOAL] = 0.85;
  if (mask[IN_F2][OUT_GOAL]) w[IN_F2][OUT_GOAL] = 0.85;
  if (mask[IN_F1][TH0]) w[IN_F1][TH0] = 0.85;
  if (mask[IN_F2][TH1]) w[IN_F2][TH1] = 0.85;
  if (mask[M1_H[0]][OUT_GOAL]) w[M1_H[0]][OUT_GOAL] = 0.7;
  if (mask[M2_H[0]][OUT_GOAL]) w[M2_H[0]][OUT_GOAL] = 0.7;
  if (mask[TH0][OUT_GOAL]) w[TH0][OUT_GOAL] = 0.75;
  if (mask[TH1][OUT_GOAL]) w[TH1][OUT_GOAL] = 0.75;
  b[OUT_GOAL] = -0.25;

  return { w, b, mask, initialEdges };
}

function generateTrial(rng) {
  const isPos = rng.chance(0.5);
  let A = 0;
  let B = 0;
  let C = 0;
  let X = 0;
  let F1 = 0;
  let F2 = 0;
  if (isPos) {
    A = 1; B = 1; C = 1; X = 1;
    F1 = rng.chance(0.5) ? 1 : 0;
    F2 = rng.chance(0.5) ? 1 : 0;
  } else {
    // Hard negatives: missing exactly 1 clue (forces BOTH modules to stay accurate) or loud traps
    const pick = rng.int(0, 5);
    if (pick === 0) { A = 1; B = 1; C = 1; X = 0; F1 = 1; F2 = 1; }
    else if (pick === 1) { A = 1; B = 1; C = 0; X = 1; F1 = 1; F2 = 1; }
    else if (pick === 2) { A = 1; B = 0; C = 1; X = 1; F1 = 1; F2 = 1; }
    else if (pick === 3) { A = 0; B = 1; C = 1; X = 1; F1 = 1; F2 = 1; }
    else if (pick === 4) { A = 0; B = 0; C = 0; X = 0; F1 = 1; F2 = 1; }
    else { A = 1; B = 1; C = 0; X = 0; F1 = 1; F2 = rng.chance(0.5) ? 1 : 0; }
  }
  return { A, B, C, X, F1, F2, target: A && B && C && X ? 1 : 0 };
}

function buildTestSet(count = 400, seed = 168000) {
  const rng = createRng(seed);
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(generateTrial(rng));
  return out;
}

function runTrial(w, b, mask, trial, rng, noiseSigma = 0) {
  const a = new Array(N_TOTAL).fill(0);
  // Sparse incoming edge lists would be faster, but N=28 is tiny; iterate active targets
  const eligW = noiseSigma > 0 ? Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0)) : null;
  const eligB = noiseSigma > 0 ? new Array(N_TOTAL).fill(0) : null;
  let outSum = 0;

  for (let t = 1; t <= TIMESTEPS; t += 1) {
    const prev = a.slice();
    // Staggered inputs across two physically separate sensory modules
    if (t === 1 || t === 2) {
      a[IN_A] = trial.A ? 1.0 : 0.0;
      a[IN_F1] = trial.F1 ? 1.5 : 0.0;
      a[IN_C] = trial.C ? 1.0 : 0.0;
      a[IN_F2] = trial.F2 ? 1.5 : 0.0;
    } else {
      a[IN_A] = 0;
      a[IN_F1] = 0;
      a[IN_C] = 0;
      a[IN_F2] = 0;
    }
    if (t === 2 || t === 3) {
      a[IN_B] = trial.B ? 1.0 : 0.0;
      a[IN_X] = trial.X ? 1.0 : 0.0;
    } else {
      a[IN_B] = 0;
      a[IN_X] = 0;
    }

    for (const j of PLASTIC_TARGETS) {
      let v = b[j];
      const colCheck = mask;
      for (let i = 0; i < N_TOTAL; i += 1) {
        if (colCheck[i][j]) v += w[i][j] * prev[i];
      }
      const xi = noiseSigma > 0 ? randn(rng) * noiseSigma : 0;
      v = clamp(v + xi, -8, 8);
      const act = j === OUT_GOAL ? sigmoid(v) : Math.tanh(v);
      a[j] = (1 - ALPHA) * prev[j] + ALPHA * act;

      if (noiseSigma > 0) {
        for (let i = 0; i < N_TOTAL; i += 1) {
          if (colCheck[i][j]) eligW[i][j] += xi * prev[i];
        }
        eligB[j] += xi;
      }
    }

    if (t >= TIMESTEPS - 1) {
      outSum += a[OUT_GOAL];
    }
  }

  const yGoal = outSum / 2;
  const pred = yGoal > 0.5 ? 1 : 0;
  const err = yGoal - trial.target;
  const reward = 1.0 - 1.6 * Math.abs(err) - 0.6 * err * err;
  return { yGoal, pred, correct: pred === trial.target, reward, eligW, eligB };
}

function evaluate(w, b, mask, initialEdges, testSet) {
  let correct = 0;
  let tp = 0;
  let fn = 0;
  let fpTrap = 0;
  let trapTrials = 0;
  let rewardSum = 0;
  for (const trial of testSet) {
    const out = runTrial(w, b, mask, trial, null, 0);
    rewardSum += out.reward;
    if (out.correct) correct += 1;
    if (trial.target === 1) {
      if (out.pred === 1) tp += 1;
      else fn += 1;
    } else if (trial.F1 === 1 || trial.F2 === 1) {
      trapTrials += 1;
      if (out.pred === 1) fpTrap += 1;
    }
  }
  const surviving = countEdges(mask);
  const accuracy = correct / testSet.length;
  return {
    accuracy: Number(accuracy.toFixed(4)),
    meanReward: Number((rewardSum / testSet.length).toFixed(4)),
    trueGoalRecall: tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(4)) : 0,
    falseTrapRate: trapTrials > 0 ? Number((fpTrap / trapTrials).toFixed(4)) : 0,
    initialEdges,
    survivingEdges: surviving,
    density: Number((surviving / Math.max(1, initialEdges)).toFixed(3)),
    accuracyPer100Synapses: surviving > 0 ? Number(((accuracy * 100) / (surviving / 100)).toFixed(2)) : 0,
  };
}

export function trainModularNeurons(options = {}) {
  const {
    topology = 'thalamic_relay_hub',
    episodes = 18000,
    lr = 0.004,
    sigma = 0.35,
    l1 = 0.00006,
    pruneThreshold = 0.07,
    seed = 202616,
    initSeed = 1600,
  } = options;

  const { w, b, mask, initialEdges } = initWeights(topology, initSeed);
  const rng = createRng(seed);
  const trainLog = [];
  let rewardBaseline = 0;
  let winReward = 0;
  let winCorrect = 0;
  let winTrapFp = 0;
  let winTrapCnt = 0;
  let winSteps = 0;

  // Precompute active edge list for faster updates; rebuild when pruned
  let activeEdges = [];
  const rebuildEdgeList = () => {
    activeEdges = [];
    for (let i = 0; i < N_TOTAL; i += 1) {
      for (const j of PLASTIC_TARGETS) {
        if (mask[i][j]) activeEdges.push([i, j]);
      }
    }
  };
  rebuildEdgeList();

  for (let ep = 1; ep <= episodes; ep += 1) {
    const progress = ep / episodes;
    const curLr = lr * (1 - 0.55 * progress);
    const curSigma = sigma * (1 - 0.25 * progress);
    const trial = generateTrial(rng);
    const out = runTrial(w, b, mask, trial, rng, curSigma);

    const delta = out.reward - rewardBaseline;
    rewardBaseline = 0.98 * rewardBaseline + 0.02 * out.reward;

    const scale = (curLr * delta) / (curSigma * curSigma + 1e-6);
    for (let k = 0; k < activeEdges.length; k += 1) {
      const [i, j] = activeEdges[k];
      let dw = scale * out.eligW[i][j];
      if (w[i][j] > 0) dw -= l1;
      else if (w[i][j] < 0) dw += l1;
      w[i][j] = clamp(w[i][j] + clamp(dw, -0.05, 0.05), -2.8, 2.8);
    }
    for (const j of PLASTIC_TARGETS) {
      b[j] = clamp(b[j] + clamp(scale * out.eligB[j], -0.04, 0.04), -2.8, 2.8);
    }

    if (ep >= 4000 && ep <= episodes - 2000 && ep % 1000 === 0) {
      let prunedAny = false;
      for (let k = 0; k < activeEdges.length; k += 1) {
        const [i, j] = activeEdges[k];
        if (Math.abs(w[i][j]) < pruneThreshold) {
          mask[i][j] = 0;
          w[i][j] = 0;
          prunedAny = true;
        }
      }
      if (prunedAny) rebuildEdgeList();
    }

    winReward += out.reward;
    if (out.correct) winCorrect += 1;
    if (trial.target === 0 && (trial.F1 === 1 || trial.F2 === 1)) {
      winTrapCnt += 1;
      if (out.pred === 1) winTrapFp += 1;
    }
    winSteps += 1;

    if (ep % 1000 === 0) {
      trainLog.push({
        topology,
        episode: ep,
        meanReward: Number((winReward / winSteps).toFixed(4)),
        accuracy: Number((winCorrect / winSteps).toFixed(4)),
        falseTrapRate: winTrapCnt > 0 ? Number((winTrapFp / winTrapCnt).toFixed(4)) : 0,
        survivingEdges: activeEdges.length,
        initialEdges,
      });
      winReward = 0;
      winCorrect = 0;
      winTrapFp = 0;
      winTrapCnt = 0;
      winSteps = 0;
    }
  }

  return { topology, w, b, mask, initialEdges, trainLog };
}

export function runExp16() {
  console.log('=== Experiment 16: Blackboard-Free Modular 28-Neuron Circuit (Three-Factor Local RL) ===');
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const testSet = buildTestSet(400, 168000);
  const topologies = [
    'disconnected_modules',
    'all_to_all_dense',
    'sparse_bridge_axons',
    'thalamic_relay_hub',
  ];

  const allTrain = [];
  const results = {};

  for (let idx = 0; idx < topologies.length; idx += 1) {
    const topo = topologies[idx];
    const init = initWeights(topo, 1600 + idx);
    const untrained = evaluate(init.w, init.b, init.mask, init.initialEdges, testSet);
    const trained = trainModularNeurons({
      topology: topo,
      episodes: 18000,
      seed: 202616 + idx * 17,
      initSeed: 1600 + idx,
    });
    const ev = evaluate(trained.w, trained.b, trained.mask, trained.initialEdges, testSet);
    results[topo] = { untrained, trained: ev };
    allTrain.push(...trained.trainLog);
    console.log(
      `  [${topo.padEnd(20)}] Untrained=${(untrained.accuracy * 100).toFixed(1)}% -> Trained=${(ev.accuracy * 100).toFixed(1)}% (Recall=${(ev.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(ev.falseTrapRate * 100).toFixed(1)}%, Synapses=${ev.survivingEdges}/${ev.initialEdges}, Acc/100Syn=${ev.accuracyPer100Synapses})`,
    );
  }

  const trainPath = path.join(LOGS_DIR, 'exp16_modular_neurons_train.jsonl');
  fs.writeFileSync(trainPath, allTrain.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const evalPath = path.join(LOGS_DIR, 'exp16_modular_neurons_eval.json');
  fs.writeFileSync(
    evalPath,
    JSON.stringify(
      {
        neurons: N_TOTAL,
        timesteps: TIMESTEPS,
        episodes: 18000,
        testCount: testSet.length,
        testSeed: 168000,
        results,
      },
      null,
      2,
    ),
    'utf8',
  );

  return { trainPath, evalPath, results };
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const t0 = Date.now();
  runExp16();
  console.log(`\nCompleted Exp 16 in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
}
