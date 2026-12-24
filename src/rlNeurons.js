/**
 * Experiment 7: Three-Factor Neuromodulated RL on a 12-Neuron Recurrent Circuit.
 *
 * Strictly local learning rule (no backpropagation):
 *   1. Factor 1 (presynaptic activity): a_i(t-1)
 *   2. Factor 2 (postsynaptic perturbation): xi_j(t) ~ N(0, sigma^2)
 *      -> local eligibility trace e_ij += xi_j(t) * a_i(t-1)
 *   3. Factor 3 (global scalar neuromodulator / TD-error): delta = r - r_bar
 *      -> dw_ij = (lr / sigma^2) * delta * e_ij - l1 * sign(w_ij)
 *   + periodic structural pruning of near-zero synapses (|w_ij| < pruneThreshold)
 *
 * Task (staggered working memory + false-lure suppression, T = 6 timesteps):
 *   - 4 sensory inputs: IN_A (t=1..2), IN_B (t=2..3), IN_X (t=2..3), loud trap IN_F (amp=1.5, t=1..2)
 *   - 6 recurrent hidden neurons: H0..H5 (tanh, leaky)
 *   - 2 readout/modulator neurons: OUT_GOAL (idx 10, sigmoid), AUX_INT (idx 11, tanh)
 *   - Target: fire OUT_GOAL > 0.5 at t=5..6 IFF (A && B && X), ignoring loud IN_F!
 *   - Initial weights carry a strong positive false-lure bias IN_F -> OUT_GOAL and IN_F -> H0,H1.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

const N_TOTAL = 12;
const IN_INDICES = [0, 1, 2, 3]; // A, B, X, F (loud trap)
const HIDDEN_INDICES = [4, 5, 6, 7, 8, 9];
const OUT_GOAL = 10;
const AUX_INT = 11;
const TIMESTEPS = 6;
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

function buildMask() {
  const mask = Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0));
  // Allowed incoming connections per target neuron j (source i -> target j)
  for (let j = 4; j <= 11; j += 1) {
    // All sensory inputs -> hidden/aux/output
    for (let i = 0; i <= 3; i += 1) mask[i][j] = 1;
    // Hidden -> hidden (including self-loops for working memory), hidden -> output/aux
    for (let i = 4; i <= 9; i += 1) mask[i][j] = 1;
  }
  // Aux interneuron -> output (allows learned inhibitory suppression)
  mask[AUX_INT][OUT_GOAL] = 1;
  return mask;
}

function countActiveEdges(mask) {
  let c = 0;
  for (let i = 0; i < N_TOTAL; i += 1) {
    for (let j = 0; j < N_TOTAL; j += 1) if (mask[i][j]) c += 1;
  }
  return c;
}

function initBiasedWeights(seed) {
  const rng = createRng(seed);
  const mask = buildMask();
  const w = Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0));
  const b = new Array(N_TOTAL).fill(0);

  for (let i = 0; i < N_TOTAL; i += 1) {
    for (let j = 0; j < N_TOTAL; j += 1) {
      if (mask[i][j]) {
        w[i][j] = (rng.next() - 0.5) * 0.5;
      }
    }
  }

  // Deliberate latching cognitive bias toward the loud false lure IN_F (idx 3)
  w[3][4] = 1.05;
  w[4][4] = 0.85;
  w[4][OUT_GOAL] = 1.2;
  w[3][5] = 0.95;
  w[5][5] = 0.8;
  w[5][OUT_GOAL] = 0.9;
  w[3][OUT_GOAL] = 1.05;
  w[3][AUX_INT] = 0.75;
  b[OUT_GOAL] = -0.2;

  return { w, b, mask };
}

function generateTrialPattern(rng) {
  const isPositive = rng.chance(0.5);
  let A = 0;
  let B = 0;
  let X = 0;
  let F = 0;

  if (isPositive) {
    A = 1;
    B = 1;
    X = 1;
    F = rng.chance(0.5) ? 1 : 0;
  } else {
    // Hard negatives: missing 1 clue or loud trap only
    const pick = rng.int(0, 4);
    if (pick === 0) { A = 1; B = 1; X = 0; F = 1; }
    else if (pick === 1) { A = 1; B = 0; X = 1; F = 1; }
    else if (pick === 2) { A = 0; B = 1; X = 1; F = 1; }
    else if (pick === 3) { A = 0; B = 0; X = 0; F = 1; }
    else { A = 1; B = 0; X = 0; F = rng.chance(0.5) ? 1 : 0; }
  }

  return { A, B, X, F, target: A && B && X ? 1 : 0 };
}

function buildTestSet(count = 400, seed = 88000) {
  const rng = createRng(seed);
  const set = [];
  for (let i = 0; i < count; i += 1) {
    set.push(generateTrialPattern(rng));
  }
  return set;
}

function runCircuitTrial(w, b, mask, trial, rng, noiseSigma = 0) {
  const a = new Array(N_TOTAL).fill(0);
  const eligW = noiseSigma > 0 ? Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0)) : null;
  const eligB = noiseSigma > 0 ? new Array(N_TOTAL).fill(0) : null;
  let outSum = 0;

  for (let t = 1; t <= TIMESTEPS; t += 1) {
    const prev = a.slice();
    // Staggered sensory delivery forces recurrent working memory
    if (t === 1 || t === 2) {
      a[0] = trial.A ? 1.0 : 0.0;
      a[3] = trial.F ? 1.5 : 0.0; // Loud distracting trap
    } else {
      a[0] = 0.0;
      a[3] = 0.0;
    }
    if (t === 2 || t === 3) {
      a[1] = trial.B ? 1.0 : 0.0;
      a[2] = trial.X ? 1.0 : 0.0;
    } else {
      a[1] = 0.0;
      a[2] = 0.0;
    }

    for (let j = 4; j < N_TOTAL; j += 1) {
      let v = b[j];
      for (let i = 0; i < N_TOTAL; i += 1) {
        if (mask[i][j]) v += w[i][j] * prev[i];
      }
      const xi = noiseSigma > 0 ? randn(rng) * noiseSigma : 0;
      v = clamp(v + xi, -8, 8);
      const act = j === OUT_GOAL ? sigmoid(v) : Math.tanh(v);
      a[j] = (1 - ALPHA) * prev[j] + ALPHA * act;

      if (noiseSigma > 0) {
        for (let i = 0; i < N_TOTAL; i += 1) {
          if (mask[i][j]) {
            eligW[i][j] += xi * prev[i];
          }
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
  const correct = pred === trial.target;
  // Single global scalar reward evaluating only OUT_GOAL
  const err = yGoal - trial.target;
  // Balanced single global scalar reward evaluating only OUT_GOAL (non-vanishing L1 + mild L2)
  const reward = 1.0 - 1.6 * Math.abs(err) - 0.6 * err * err;

  return { yGoal, pred, correct, reward, eligW, eligB };
}

function cloneMatrix(m) {
  return m.map((row) => row.slice());
}

function summarizeCircuitStats(w, mask) {
  let active = 0;
  let total = 0;
  let exc = 0;
  let inh = 0;
  let inhMagSum = 0;
  let recMagSum = 0;
  let recCount = 0;
  let trapToOut = 0;

  for (let i = 0; i < N_TOTAL; i += 1) {
    for (let j = 0; j < N_TOTAL; j += 1) {
      const mOrig = i <= 9 && j >= 4 ? 1 : i === AUX_INT && j === OUT_GOAL ? 1 : 0;
      if (mOrig) total += 1;
      if (!mask[i][j]) continue;
      active += 1;
      const val = w[i][j];
      if (val >= 0) exc += 1;
      else {
        inh += 1;
        inhMagSum += Math.abs(val);
      }
      if (i >= 4 && i <= 9 && j >= 4 && j <= 9) {
        recMagSum += Math.abs(val);
        recCount += 1;
      }
    }
  }
  trapToOut = mask[3][OUT_GOAL] ? w[3][OUT_GOAL] : 0;

  return {
    activeEdges: active,
    totalPossibleEdges: total,
    density: Number((active / total).toFixed(3)),
    excitatoryCount: exc,
    inhibitoryCount: inh,
    meanInhibitoryMag: inh > 0 ? Number((inhMagSum / inh).toFixed(3)) : 0,
    meanRecurrentMag: recCount > 0 ? Number((recMagSum / recCount).toFixed(3)) : 0,
    trapToOutWeight: Number(trapToOut.toFixed(3)),
  };
}

function evaluateCircuit(w, b, mask, testSet) {
  let correct = 0;
  let tp = 0;
  let fn = 0;
  let fpTrap = 0;
  let trapTrials = 0;
  let fpTotal = 0;
  let tn = 0;
  let rewardSum = 0;

  for (const trial of testSet) {
    const out = runCircuitTrial(w, b, mask, trial, null, 0);
    rewardSum += out.reward;
    if (out.correct) correct += 1;
    if (trial.target === 1) {
      if (out.pred === 1) tp += 1;
      else fn += 1;
    } else {
      if (out.pred === 1) fpTotal += 1;
      else tn += 1;
      if (trial.F === 1) {
        trapTrials += 1;
        if (out.pred === 1) fpTrap += 1;
      }
    }
  }

  return {
    accuracy: Number((correct / testSet.length).toFixed(4)),
    meanReward: Number((rewardSum / testSet.length).toFixed(4)),
    trueGoalRecall: tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(4)) : 0,
    falsePositiveRate: fpTotal + tn > 0 ? Number((fpTotal / (fpTotal + tn)).toFixed(4)) : 0,
    falseTrapRate: trapTrials > 0 ? Number((fpTrap / trapTrials).toFixed(4)) : 0,
    circuitStats: summarizeCircuitStats(w, mask),
  };
}

function applyLesion(w, b, mask, lesionType) {
  const wm = cloneMatrix(w);
  const mm = cloneMatrix(mask);
  for (let i = 0; i < N_TOTAL; i += 1) {
    for (let j = 0; j < N_TOTAL; j += 1) {
      if (!mm[i][j]) continue;
      if (lesionType === 'no_inhibition' && wm[i][j] < 0) {
        wm[i][j] = 0;
        mm[i][j] = 0;
      } else if (lesionType === 'no_recurrent' && i >= 4 && i <= 9 && j >= 4 && j <= 9) {
        wm[i][j] = 0;
        mm[i][j] = 0;
      } else if (lesionType === 'no_bridge_X' && i === 2) {
        wm[i][j] = 0;
        mm[i][j] = 0;
      }
    }
  }
  return { w: wm, b: b.slice(), mask: mm };
}

/**
 * Trains the 12-neuron recurrent circuit under `mode`:
 *   - 'three_factor_rl': local eligibility * global TD-error + L1 + pruning
 *   - 'hebbian_unsupervised': pure local Hebbian (delta fixed positive, no reward)
 */
export function trainRlNeurons(options = {}) {
  const {
    mode = 'three_factor_rl',
    episodes = 20000,
    lr = 0.0055,
    sigma = 0.35,
    l1 = 0.00008,
    pruneThreshold = 0.08,
    seed = 202607,
    initSeed = 777,
    enablePruning = true,
  } = options;

  const { w, b, mask } = initBiasedWeights(initSeed);
  const rng = createRng(seed);
  const trainLog = [];

  let rewardBaseline = 0;
  let winReward = 0;
  let winCorrect = 0;
  let winTrapFp = 0;
  let winTrapCnt = 0;
  let winTp = 0;
  let winPos = 0;
  let winSteps = 0;

  // Mini-batch accumulated updates with proper small node-perturbation LR
  for (let ep = 1; ep <= episodes; ep += 1) {
    const progress = ep / episodes;
    const curLr = lr * (1 - 0.55 * progress);
    const curSigma = sigma * (1 - 0.25 * progress);
    const trial = generateTrialPattern(rng);
    const out = runCircuitTrial(w, b, mask, trial, rng, curSigma);

    const delta =
      mode === 'three_factor_rl' ? out.reward - rewardBaseline : 0.04;
    rewardBaseline = 0.98 * rewardBaseline + 0.02 * out.reward;

    const scale = (curLr * delta) / (curSigma * curSigma + 1e-6);
    for (let i = 0; i < N_TOTAL; i += 1) {
      for (let j = 4; j < N_TOTAL; j += 1) {
        if (!mask[i][j]) continue;
        let dw = scale * out.eligW[i][j];
        if (mode === 'three_factor_rl') {
          if (w[i][j] > 0) dw -= l1;
          else if (w[i][j] < 0) dw += l1;
        } else {
          dw -= 0.0005 * w[i][j];
        }
        w[i][j] = clamp(w[i][j] + clamp(dw, -0.05, 0.05), -2.8, 2.8);
      }
    }
    for (let j = 4; j < N_TOTAL; j += 1) {
      const db = clamp(scale * out.eligB[j], -0.04, 0.04);
      b[j] = clamp(b[j] + db, -2.8, 2.8);
    }

    // Periodic structural pruning (only in three_factor_rl)
    if (
      mode === 'three_factor_rl' &&
      enablePruning &&
      ep >= 4000 &&
      ep <= episodes - 2000 &&
      ep % 1000 === 0
    ) {
      for (let i = 0; i < N_TOTAL; i += 1) {
        for (let j = 4; j < N_TOTAL; j += 1) {
          if (mask[i][j] && Math.abs(w[i][j]) < pruneThreshold) {
            mask[i][j] = 0;
            w[i][j] = 0;
          }
        }
      }
    }

    winReward += out.reward;
    if (out.correct) winCorrect += 1;
    if (trial.target === 1) {
      winPos += 1;
      if (out.pred === 1) winTp += 1;
    } else if (trial.F === 1) {
      winTrapCnt += 1;
      if (out.pred === 1) winTrapFp += 1;
    }
    winSteps += 1;

    if (ep % 500 === 0) {
      const stats = summarizeCircuitStats(w, mask);
      trainLog.push({
        mode,
        episode: ep,
        meanReward: Number((winReward / winSteps).toFixed(4)),
        accuracy: Number((winCorrect / winSteps).toFixed(4)),
        trueGoalRecall: winPos > 0 ? Number((winTp / winPos).toFixed(4)) : 0,
        falseTrapRate: winTrapCnt > 0 ? Number((winTrapFp / winTrapCnt).toFixed(4)) : 0,
        ...stats,
      });
      winReward = 0;
      winCorrect = 0;
      winTrapFp = 0;
      winTrapCnt = 0;
      winTp = 0;
      winPos = 0;
      winSteps = 0;
    }
  }

  return { mode, w, b, mask, trainLog, finalStats: summarizeCircuitStats(w, mask) };
}

export function runExp7() {
  console.log('=== Experiment 7: Three-Factor Neuromodulated RL on 12-Neuron Circuit ===');
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  const testSet = buildTestSet(400, 88000);
  const initState = initBiasedWeights(777);
  const untrainedEval = evaluateCircuit(initState.w, initState.b, initState.mask, testSet);
  console.log(
    `  [untrained] Acc=${(untrainedEval.accuracy * 100).toFixed(1)}%, Recall=${(untrainedEval.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(untrainedEval.falseTrapRate * 100).toFixed(1)}%`,
  );

  const hebb = trainRlNeurons({ mode: 'hebbian_unsupervised', episodes: 20000, seed: 202608, initSeed: 777 });
  const hebbEval = evaluateCircuit(hebb.w, hebb.b, hebb.mask, testSet);
  console.log(
    `  [hebbian_unsupervised] Acc=${(hebbEval.accuracy * 100).toFixed(1)}%, Recall=${(hebbEval.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(hebbEval.falseTrapRate * 100).toFixed(1)}%`,
  );

  const rl = trainRlNeurons({ mode: 'three_factor_rl', episodes: 20000, seed: 202607, initSeed: 777 });
  const rlEval = evaluateCircuit(rl.w, rl.b, rl.mask, testSet);
  console.log(
    `  [three_factor_rl] Acc=${(rlEval.accuracy * 100).toFixed(1)}%, Recall=${(rlEval.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(rlEval.falseTrapRate * 100).toFixed(1)}%, Density=${(rlEval.circuitStats.density * 100).toFixed(1)}%`,
  );

  // Causal lesion ablations on the trained Three-Factor RL circuit
  const lesions = {};
  for (const lesionType of ['no_inhibition', 'no_recurrent', 'no_bridge_X']) {
    const lNet = applyLesion(rl.w, rl.b, rl.mask, lesionType);
    const lEval = evaluateCircuit(lNet.w, lNet.b, lNet.mask, testSet);
    lesions[lesionType] = lEval;
    console.log(
      `  [lesion:${lesionType}] Acc=${(lEval.accuracy * 100).toFixed(1)}%, Recall=${(lEval.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(lEval.falseTrapRate * 100).toFixed(1)}%`,
    );
  }

  const trainPath = path.join(LOGS_DIR, 'exp7_rl_neurons_train.jsonl');
  const allTrain = hebb.trainLog.concat(rl.trainLog);
  fs.writeFileSync(trainPath, allTrain.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const evalPath = path.join(LOGS_DIR, 'exp7_rl_neurons_eval.json');
  fs.writeFileSync(
    evalPath,
    JSON.stringify(
      {
        testCount: testSet.length,
        testSeed: 88000,
        episodes: 20000,
        untrained: untrainedEval,
        hebbianUnsupervised: hebbEval,
        threeFactorRl: rlEval,
        lesions,
        learnedWeights: rl.w.map((row) => row.map((v) => Number(v.toFixed(3)))),
        learnedBias: rl.b.map((v) => Number(v.toFixed(3))),
        learnedMask: rl.mask,
        neuronLabels: ['IN_A', 'IN_B', 'IN_X', 'IN_F', 'H0', 'H1', 'H2', 'H3', 'H4', 'H5', 'OUT_GOAL', 'AUX_INT'],
      },
      null,
      2,
    ),
    'utf8',
  );

  return { trainPath, evalPath, untrainedEval, hebbEval, rlEval, lesions, rl };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  runExp7();
}
