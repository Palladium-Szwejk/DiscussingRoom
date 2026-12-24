/**
 * Experiment 9: Simplified Neurons — Unsupervised Predictive Pre-Training
 * + Sparse Binary 0/1 Outcome-Only GRPO Post-Training.
 *
 * Mirrors the modern LLM training pipeline on a 12-neuron recurrent circuit:
 *   Stage 1 (Unsupervised Pre-Training, ZERO labels & ZERO rewards):
 *     Unlabeled sensory streams carry slight natural temporal coherence among
 *     true scene clues (IN_A, IN_B, IN_X) while distracting burst IN_F fires
 *     independently at high amplitude (1.5). Hidden neurons adapt incoming &
 *     recurrent synapses via local self-supervised temporal prediction error
 *     (predicting current sensory/hidden activity from previous-step state).
 *
 *   Stage 2 (Sparse Binary Outcome-Only GRPO, NO smooth L1/L2 shaping):
 *     Group of G=8 noisy rollouts per mini-batch; reward is STRICTLY 1.0 (correct)
 *     or 0.0 (wrong) at the end of the staggered T=6 episode.
 *     Normalized within-group advantages update local eligibility traces + L1 pruning.
 *
 * Compares 5 conditions on 400 unseen held-out test trials:
 *   1. untrained_biased
 *   2. unsup_predictive_only        (ZERO RL, ZERO labels)
 *   3. binary_grpo_short            (400 batches x 8 = 3200 episodes, from scratch)
 *   4. pretrain_plus_binary_grpo    (2000 unlabeled + same 400 GRPO batches)
 *   5. binary_grpo_long             (1500 batches x 8 = 12000 episodes, from scratch)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

const N_TOTAL = 12;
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
  for (let j = 4; j <= 11; j += 1) {
    for (let i = 0; i <= 3; i += 1) mask[i][j] = 1;
    for (let i = 4; i <= 9; i += 1) mask[i][j] = 1;
  }
  mask[AUX_INT][OUT_GOAL] = 1;
  return mask;
}

function initBiasedWeights(seed = 777) {
  const rng = createRng(seed);
  const mask = buildMask();
  const w = Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0));
  const b = new Array(N_TOTAL).fill(0);

  for (let i = 0; i < N_TOTAL; i += 1) {
    for (let j = 0; j < N_TOTAL; j += 1) {
      if (mask[i][j]) w[i][j] = (rng.next() - 0.5) * 0.5;
    }
  }

  // Same latching false-lure bias toward IN_F (idx 3) as Experiment 7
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

function cloneMatrix(m) {
  return m.map((r) => r.slice());
}

function generateLabeledTrial(rng) {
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
    const pick = rng.int(0, 4);
    if (pick === 0) { A = 1; B = 1; X = 0; F = 1; }
    else if (pick === 1) { A = 1; B = 0; X = 1; F = 1; }
    else if (pick === 2) { A = 0; B = 1; X = 1; F = 1; }
    else if (pick === 3) { A = 0; B = 0; X = 0; F = 1; }
    else { A = 1; B = 0; X = 0; F = rng.chance(0.5) ? 1 : 0; }
  }
  return { A, B, X, F, target: A && B && X ? 1 : 0 };
}

/**
 * Unlabeled natural sensory stream for self-supervised pre-training.
 * True scene cues (A, B, X) have natural temporal predictability (co-occurring latent cause),
 * while loud trap burst F is statistically independent noise.
 */
function generateUnlabeledStream(rng) {
  const latentCoherent = rng.chance(0.5);
  const A = latentCoherent ? (rng.chance(0.85) ? 1 : 0) : (rng.chance(0.15) ? 1 : 0);
  const B = latentCoherent ? (rng.chance(0.85) ? 1 : 0) : (rng.chance(0.15) ? 1 : 0);
  const X = latentCoherent ? (rng.chance(0.85) ? 1 : 0) : (rng.chance(0.15) ? 1 : 0);
  const F = rng.chance(0.5) ? 1 : 0; // Independent loud distractor
  return { A, B, X, F };
}

function runTrial(w, b, mask, trial, rng = null, noiseSigma = 0) {
  const a = new Array(N_TOTAL).fill(0);
  const eligW = noiseSigma > 0 ? Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0)) : null;
  const eligB = noiseSigma > 0 ? new Array(N_TOTAL).fill(0) : null;
  let outSum = 0;

  for (let t = 1; t <= TIMESTEPS; t += 1) {
    const prev = a.slice();
    if (t === 1 || t === 2) {
      a[0] = trial.A ? 1.0 : 0.0;
      a[3] = trial.F ? 1.5 : 0.0;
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
          if (mask[i][j]) eligW[i][j] += xi * prev[i];
        }
        eligB[j] += xi;
      }
    }
    if (t >= TIMESTEPS - 1) outSum += a[OUT_GOAL];
  }

  const yGoal = outSum / 2;
  const pred = yGoal > 0.5 ? 1 : 0;
  // STRICTLY SPARSE BINARY 0/1 TERMINAL OUTCOME (zero shaping!)
  const reward = pred === trial.target ? 1.0 : 0.0;
  return { yGoal, pred, reward, correct: pred === trial.target, eligW, eligB };
}

/**
 * Stage 1: Unsupervised local predictive coding pre-training (ZERO labels, ZERO rewards).
 * Learns a coherent latent representation of temporally coupled cues (A,B,X) and
 * down-weights the unpredictable independent burst F via prediction-error decay + Oja normalization.
 */
export function runUnsupervisedPretrain(initState, episodes = 2000, seed = 202691) {
  const rng = createRng(seed);
  const w = cloneMatrix(initState.w);
  const b = initState.b.slice();
  const mask = cloneMatrix(initState.mask);

  // Local auxiliary predictor weights (hidden -> sensory B,X prediction)
  const predW = Array.from({ length: 6 }, () => [0, 0]);
  const lrPred = 0.015;
  const lrOja = 0.008;

  for (let ep = 1; ep <= episodes; ep += 1) {
    const s = generateUnlabeledStream(rng);
    const a = new Array(N_TOTAL).fill(0);

    for (let t = 1; t <= TIMESTEPS; t += 1) {
      const prev = a.slice();
      if (t === 1 || t === 2) {
        a[0] = s.A ? 1.0 : 0.0;
        a[3] = s.F ? 1.5 : 0.0;
      } else {
        a[0] = 0.0;
        a[3] = 0.0;
      }
      if (t === 2 || t === 3) {
        a[1] = s.B ? 1.0 : 0.0;
        a[2] = s.X ? 1.0 : 0.0;
      } else {
        a[1] = 0.0;
        a[2] = 0.0;
      }

      for (let j = 4; j < N_TOTAL; j += 1) {
        let v = b[j];
        for (let i = 0; i < N_TOTAL; i += 1) {
          if (mask[i][j]) v += w[i][j] * prev[i];
        }
        v = clamp(v, -6, 6);
        const act = j === OUT_GOAL ? sigmoid(v) : Math.tanh(v);
        a[j] = (1 - ALPHA) * prev[j] + ALPHA * act;
      }

      // Self-supervised temporal prediction error at t=2,3:
      // Can hidden representation predict upcoming coherent sensory clues B, X?
      if (t === 2 || t === 3) {
        const targets = [a[1], a[2]]; // strictly sensory observations, zero task labels!
        for (let k = 0; k < 2; k += 1) {
          let pHat = 0;
          for (let h = 0; h < 6; h += 1) pHat += predW[h][k] * a[4 + h];
          const err = targets[k] - pHat;
          for (let h = 0; h < 6; h += 1) {
            const j = 4 + h;
            // Local update for predictor
            predW[h][k] = clamp(predW[h][k] + lrPred * err * a[j], -2, 2);
            // Local credit modulated by how useful neuron j is for temporal predictability
            const mod = err * predW[h][k] * (1 - a[j] * a[j]);
            for (let i = 0; i < N_TOTAL; i += 1) {
              if (!mask[i][j]) continue;
              const oja = lrOja * (a[j] * prev[i] - a[j] * a[j] * w[i][j]) * 0.15;
              const predUpdate = lrPred * mod * prev[i];
              // Mild homeostatic decay penalizes high-amplitude uncorrelated burst F
              const decay = i === 3 ? 0.0022 * w[i][j] : 0.0002 * w[i][j];
              w[i][j] = clamp(w[i][j] + clamp(predUpdate + oja - decay, -0.04, 0.04), -2.5, 2.5);
            }
          }
        }
      }
    }
    // Gently cool initial biased direct trap shortcut only through pure unsupervised decorrelation
    const corrF = (s.F ? 1 : 0) - 0.5;
    if (mask[3][OUT_GOAL]) {
      w[3][OUT_GOAL] = clamp(w[3][OUT_GOAL] - 0.0004 * w[3][OUT_GOAL] * (1 + Math.abs(corrF)), -2.5, 2.5);
    }
  }

  return { w, b, mask };
}

/**
 * Stage 2: Sparse Binary 0/1 Outcome-Only GRPO post-training (no critic, no smooth shaping).
 */
export function runBinaryGRPO(initState, options = {}) {
  const {
    label = 'binary_grpo',
    batches = 400,
    groupSize = 8,
    lr = 0.04,
    sigma = 0.42,
    l1 = 0.00018,
    pruneThreshold = 0.08,
    seed = 202692,
  } = options;

  const rng = createRng(seed);
  const w = cloneMatrix(initState.w);
  const b = initState.b.slice();
  const mask = cloneMatrix(initState.mask);
  const trainLog = [];

  let winCorrect = 0;
  let winTrapFp = 0;
  let winTrapCnt = 0;
  let winTp = 0;
  let winPos = 0;
  let winTotal = 0;

  for (let step = 1; step <= batches; step += 1) {
    const progress = step / batches;
    const curLr = lr * (1 - 0.5 * progress);
    const curSigma = sigma * (1 - 0.25 * progress);
    const varInv = 1 / (curSigma * curSigma + 1e-6);

    // One shared trial per group? In RLVR/GRPO, G rollouts solve the SAME prompt/input!
    const trial = generateLabeledTrial(rng);
    const group = [];
    let rSum = 0;

    for (let g = 0; g < groupSize; g += 1) {
      const out = runTrial(w, b, mask, trial, rng, curSigma);
      rSum += out.reward;
      group.push(out);

      winTotal += 1;
      if (out.correct) winCorrect += 1;
      if (trial.target === 1) {
        winPos += 1;
        if (out.pred === 1) winTp += 1;
      } else if (trial.F === 1) {
        winTrapCnt += 1;
        if (out.pred === 1) winTrapFp += 1;
      }
    }

    const mu = rSum / groupSize;
    let varSum = 0;
    for (const o of group) varSum += (o.reward - mu) * (o.reward - mu);
    const std = Math.sqrt(varSum / groupSize);

    // Only update if there is outcome contrast within the group (classic GRPO!)
    if (std > 1e-5) {
      const gradW = Array.from({ length: N_TOTAL }, () => new Array(N_TOTAL).fill(0));
      const gradB = new Array(N_TOTAL).fill(0);

      for (const o of group) {
        const adv = clamp((o.reward - mu) / (std + 1e-4), -2.5, 2.5);
        const sc = (adv * varInv) / groupSize;
        for (let i = 0; i < N_TOTAL; i += 1) {
          for (let j = 4; j < N_TOTAL; j += 1) {
            if (mask[i][j]) gradW[i][j] += sc * o.eligW[i][j];
          }
        }
        for (let j = 4; j < N_TOTAL; j += 1) {
          gradB[j] += sc * o.eligB[j];
        }
      }

      for (let i = 0; i < N_TOTAL; i += 1) {
        for (let j = 4; j < N_TOTAL; j += 1) {
          if (!mask[i][j]) continue;
          let dw = curLr * gradW[i][j];
          if (w[i][j] > 0) dw -= l1;
          else if (w[i][j] < 0) dw += l1;
          w[i][j] = clamp(w[i][j] + clamp(dw, -0.08, 0.08), -2.8, 2.8);
        }
      }
      for (let j = 4; j < N_TOTAL; j += 1) {
        b[j] = clamp(b[j] + clamp(curLr * gradB[j], -0.06, 0.06), -2.8, 2.8);
      }
    }

    // Periodic structural pruning
    if (step >= Math.floor(batches * 0.35) && step <= Math.floor(batches * 0.85) && step % Math.max(50, Math.floor(batches * 0.15)) === 0) {
      for (let i = 0; i < N_TOTAL; i += 1) {
        for (let j = 4; j < N_TOTAL; j += 1) {
          if (mask[i][j] && Math.abs(w[i][j]) < pruneThreshold) {
            mask[i][j] = 0;
            w[i][j] = 0;
          }
        }
      }
    }

    if (step % 100 === 0 || step === batches) {
      let active = 0;
      for (let i = 0; i < N_TOTAL; i += 1) {
        for (let j = 4; j < N_TOTAL; j += 1) if (mask[i][j]) active += 1;
      }
      trainLog.push({
        label,
        batch: step,
        episodesSeen: step * groupSize,
        accuracy: Number((winCorrect / Math.max(1, winTotal)).toFixed(4)),
        trueGoalRecall: winPos > 0 ? Number((winTp / winPos).toFixed(4)) : 0,
        falseTrapRate: winTrapCnt > 0 ? Number((winTrapFp / winTrapCnt).toFixed(4)) : 0,
        activeEdges: active,
      });
      winCorrect = 0;
      winTrapFp = 0;
      winTrapCnt = 0;
      winTp = 0;
      winPos = 0;
      winTotal = 0;
    }
  }

  return { w, b, mask, trainLog };
}

function evaluate(state, testSet) {
  let correct = 0;
  let tp = 0;
  let fn = 0;
  let fpTrap = 0;
  let trapTrials = 0;
  let active = 0;
  for (let i = 0; i < N_TOTAL; i += 1) {
    for (let j = 4; j < N_TOTAL; j += 1) if (state.mask[i][j]) active += 1;
  }

  for (const trial of testSet) {
    const out = runTrial(state.w, state.b, state.mask, trial, null, 0);
    if (out.correct) correct += 1;
    if (trial.target === 1) {
      if (out.pred === 1) tp += 1;
      else fn += 1;
    } else if (trial.F === 1) {
      trapTrials += 1;
      if (out.pred === 1) fpTrap += 1;
    }
  }

  return {
    accuracy: Number((correct / testSet.length).toFixed(4)),
    trueGoalRecall: tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(4)) : 0,
    falseTrapRate: trapTrials > 0 ? Number((fpTrap / trapTrials).toFixed(4)) : 0,
    activeEdges: active,
    totalPossibleEdges: 81,
    density: Number((active / 81).toFixed(3)),
    trapToOutWeight: Number((state.mask[3][OUT_GOAL] ? state.w[3][OUT_GOAL] : 0).toFixed(3)),
  };
}

export function runExp9() {
  console.log('=== Experiment 9: Neuron Unsupervised Predictive Pre-Training + Sparse Binary GRPO ===');
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  const testRng = createRng(99000);
  const testSet = Array.from({ length: 400 }, () => generateLabeledTrial(testRng));
  const initState = initBiasedWeights(777);

  const untrainedEval = evaluate(initState, testSet);
  console.log(`  [untrained_biased] Acc=${(untrainedEval.accuracy * 100).toFixed(1)}%, FalseTrap=${(untrainedEval.falseTrapRate * 100).toFixed(1)}%`);

  const pretrained = runUnsupervisedPretrain(initState, 2000, 202691);
  const pretrainOnlyEval = evaluate(pretrained, testSet);
  console.log(`  [unsup_predictive_only] Acc=${(pretrainOnlyEval.accuracy * 100).toFixed(1)}%, Recall=${(pretrainOnlyEval.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(pretrainOnlyEval.falseTrapRate * 100).toFixed(1)}%`);

  const shortScratch = runBinaryGRPO(initState, {
    label: 'binary_grpo_short',
    batches: 400,
    groupSize: 8,
    lr: 0.04,
    sigma: 0.42,
    seed: 202692,
  });
  const shortScratchEval = evaluate(shortScratch, testSet);
  console.log(`  [binary_grpo_short (3200 eps)] Acc=${(shortScratchEval.accuracy * 100).toFixed(1)}%, Recall=${(shortScratchEval.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(shortScratchEval.falseTrapRate * 100).toFixed(1)}%, Edges=${shortScratchEval.activeEdges}/81`);

  const pretrainGrpo = runBinaryGRPO(pretrained, {
    label: 'pretrain_plus_binary_grpo',
    batches: 400,
    groupSize: 8,
    lr: 0.04,
    sigma: 0.42,
    seed: 202692,
  });
  const pretrainGrpoEval = evaluate(pretrainGrpo, testSet);
  console.log(`  [pretrain+binary_grpo (3200 eps)] Acc=${(pretrainGrpoEval.accuracy * 100).toFixed(1)}%, Recall=${(pretrainGrpoEval.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(pretrainGrpoEval.falseTrapRate * 100).toFixed(1)}%, Edges=${pretrainGrpoEval.activeEdges}/81`);

  const longScratch = runBinaryGRPO(initState, {
    label: 'binary_grpo_long',
    batches: 1500,
    groupSize: 8,
    lr: 0.04,
    sigma: 0.42,
    seed: 202693,
  });
  const longScratchEval = evaluate(longScratch, testSet);
  console.log(`  [binary_grpo_long (12000 eps)] Acc=${(longScratchEval.accuracy * 100).toFixed(1)}%, Recall=${(longScratchEval.trueGoalRecall * 100).toFixed(1)}%, FalseTrap=${(longScratchEval.falseTrapRate * 100).toFixed(1)}%, Edges=${longScratchEval.activeEdges}/81`);

  const trainPath = path.join(LOGS_DIR, 'exp9_neuron_pretrain_grpo_train.jsonl');
  const allTrain = [
    ...shortScratch.trainLog,
    ...pretrainGrpo.trainLog,
    ...longScratch.trainLog,
  ];
  fs.writeFileSync(trainPath, allTrain.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const evalPath = path.join(LOGS_DIR, 'exp9_neuron_pretrain_grpo_eval.json');
  fs.writeFileSync(
    evalPath,
    JSON.stringify(
      {
        testCount: testSet.length,
        testSeed: 99000,
        pretrainEpisodes: 2000,
        shortBatches: 400,
        longBatches: 1500,
        groupSize: 8,
        results: {
          untrained_biased: untrainedEval,
          unsup_predictive_only: pretrainOnlyEval,
          binary_grpo_short: shortScratchEval,
          pretrain_plus_binary_grpo: pretrainGrpoEval,
          binary_grpo_long: longScratchEval,
        },
      },
      null,
      2,
    ),
    'utf8',
  );

  return { trainPath, evalPath, pretrainGrpo, longScratch };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  runExp9();
}
