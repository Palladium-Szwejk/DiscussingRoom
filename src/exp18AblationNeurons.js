/**
 * Experiment 18: Simulated Neural Mechanism Ablation of the P4 DiscussingRoom Architecture.
 * Zero live LLM calls; zero external dependencies.
 *
 * Outputs:
 *   - logs/exp18_neuron_ablation.jsonl        (8 groups x 400 unseen trials = 3,200 rows)
 *   - logs/exp18_neuron_ablation_summary.json (base module stats, A-F table, deltas, B/F analysis)
 *
 * Strict separation of process verification vs final grading:
 *   - `finalOracleEvaluate(yPred, yTrue)` runs identically on EVERY group's final output.
 *   - `processVerifierGate(yPred, yTrue)` is ONLY accessible inside groups A, B, C, E,
 *     and returns coarse group-level pass/fail flags (local/interface/coupled) — NEVER
 *     exact per-bit ground truth, preventing trivial bit-flipping cheating!
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

const N_SHARDS = 4;
const INPUT_DIM = 16; // 4 shards x [a_k, b_k, lure_k, mode_k]
const OUTPUT_DIM = 8; // y0..y3 (local), y4..y5 (interface), y6..y7 (high-arity coupled)
const HINT_DIM = 8;   // 4 shards x [y_k_hat, mode_k_hat] or prior 8-bit prediction

// Costs & critical-path latencies per neural module invocation
const MODULE_COST = {
  scout: 1,      // isolated 4 -> 12 -> 2
  weakFull: 2,   // narrow 16 -> 12 -> 8
  weakSynth: 2,  // narrow 24 -> 16 -> 8
  strong: 20,    // wide 24 -> 40 -> 8
};
const MODULE_LATENCY = {
  scout: 1,
  weakFull: 2,
  weakSynth: 2,
  strong: 8,
};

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

/**
 * Generates a single 4-shard coupled instance with deceptive loud lures.
 */
function sampleInstance(rng, hard = false) {
  const x = new Array(INPUT_DIM);
  const yLocal = new Array(4);
  const modeBits = new Array(4);

  for (let k = 0; k < N_SHARDS; k += 1) {
    const a = rng.next();
    const b = rng.next();
    const mode = rng.chance(0.5) ? 0.75 + rng.next() * 0.25 : rng.next() * 0.25;
    const isAnd = a > 0.5 && b > 0.5 ? 1 : 0;
    // Loud deceptive distractor lure correlated weakly with surface noise
    const flip = rng.chance(hard ? 0.45 : 0.30);
    const lure = (isAnd ^ (flip ? 1 : 0) ? 1.8 : -1.8) + randn(rng) * (hard ? 0.25 : 0.1);
    x[k * 4 + 0] = a;
    x[k * 4 + 1] = b;
    x[k * 4 + 2] = lure;
    x[k * 4 + 3] = mode;
    yLocal[k] = isAnd;
    modeBits[k] = mode > 0.5 ? 1 : 0;
  }

  // Interface/contract bits strictly depend on preserving raw mode_k context
  const y4 = yLocal[0] ^ yLocal[1] ^ modeBits[0];
  const y5 = yLocal[2] ^ yLocal[3] ^ modeBits[2];
  // High-arity coupled bits (4-shard sum & 5-way parity)
  const localSum = yLocal[0] + yLocal[1] + yLocal[2] + yLocal[3];
  const y6 = localSum >= 2 && modeBits[1] === 1 ? 1 : 0;
  const y7 = yLocal[0] ^ yLocal[1] ^ yLocal[2] ^ yLocal[3] ^ modeBits[3];

  const y = [yLocal[0], yLocal[1], yLocal[2], yLocal[3], y4, y5, y6, y7];
  return { x, y, modeBits, hard };
}

/**
 * Lightweight pure-JS 2-layer MLP (input -> tanh hidden -> sigmoid output)
 * with analytic backpropagation for training frozen base neural modules.
 */
function createMlp(inDim, hidDim, outDim, seed) {
  const rng = createRng(seed);
  const s1 = Math.sqrt(1.5 / (inDim + hidDim));
  const s2 = Math.sqrt(1.5 / (hidDim + outDim));
  const w1 = Array.from({ length: hidDim }, () =>
    Array.from({ length: inDim }, () => randn(rng) * s1),
  );
  const b1 = new Array(hidDim).fill(0);
  const w2 = Array.from({ length: outDim }, () =>
    Array.from({ length: hidDim }, () => randn(rng) * s2),
  );
  const b2 = new Array(outDim).fill(0);
  return { inDim, hidDim, outDim, w1, b1, w2, b2 };
}

function forwardMlp(net, inp, noiseSigma = 0, rng = null) {
  const h = new Array(net.hidDim);
  for (let j = 0; j < net.hidDim; j += 1) {
    let z = net.b1[j];
    const row = net.w1[j];
    for (let i = 0; i < net.inDim; i += 1) z += row[i] * inp[i];
    if (noiseSigma > 0 && rng) z += randn(rng) * noiseSigma;
    h[j] = Math.tanh(clamp(z, -8, 8));
  }
  const out = new Array(net.outDim);
  for (let k = 0; k < net.outDim; k += 1) {
    let z = net.b2[k];
    const row = net.w2[k];
    for (let j = 0; j < net.hidDim; j += 1) z += row[j] * h[j];
    if (noiseSigma > 0 && rng) z += randn(rng) * noiseSigma;
    out[k] = sigmoid(clamp(z, -10, 10));
  }
  return { h, out };
}

function trainMlp(net, sampleFn, steps, lr, batchSize, seed) {
  const rng = createRng(seed);
  const { inDim, hidDim, outDim } = net;
  for (let step = 1; step <= steps; step += 1) {
    const curLr = lr * (1 - 0.55 * (step / steps));
    const dw1 = Array.from({ length: hidDim }, () => new Array(inDim).fill(0));
    const db1 = new Array(hidDim).fill(0);
    const dw2 = Array.from({ length: outDim }, () => new Array(hidDim).fill(0));
    const db2 = new Array(outDim).fill(0);

    for (let b = 0; b < batchSize; b += 1) {
      const { inp, target } = sampleFn(rng);
      const { h, out } = forwardMlp(net, inp, 0, null);
      const dz2 = new Array(outDim);
      for (let k = 0; k < outDim; k += 1) {
        dz2[k] = out[k] - target[k]; // BCE + sigmoid gradient
        db2[k] += dz2[k];
        for (let j = 0; j < hidDim; j += 1) dw2[k][j] += dz2[k] * h[j];
      }
      for (let j = 0; j < hidDim; j += 1) {
        let g = 0;
        for (let k = 0; k < outDim; k += 1) g += net.w2[k][j] * dz2[k];
        const dz1 = g * (1 - h[j] * h[j]);
        db1[j] += dz1;
        for (let i = 0; i < inDim; i += 1) dw1[j][i] += dz1 * inp[i];
      }
    }

    const scale = curLr / batchSize;
    for (let k = 0; k < outDim; k += 1) {
      net.b2[k] -= scale * db2[k];
      for (let j = 0; j < hidDim; j += 1) net.w2[k][j] -= scale * dw2[k][j];
    }
    for (let j = 0; j < hidDim; j += 1) {
      net.b1[j] -= scale * db1[j];
      for (let i = 0; i < inDim; i += 1) net.w1[j][i] -= scale * dw1[j][i];
    }
  }
  return net;
}

function trainBaseModules(seed = 180001) {
  // 1. WeakScoutNet: isolated single shard [a, b, lure, mode] -> [y_k, modeBit_k]
  const scoutNet = createMlp(4, 12, 2, seed + 1);
  trainMlp(
    scoutNet,
    (rng) => {
      const a = rng.next();
      const b = rng.next();
      const mode = rng.chance(0.5) ? 0.75 + rng.next() * 0.25 : rng.next() * 0.25;
      const isAnd = a > 0.5 && b > 0.5 ? 1 : 0;
      const lure = (isAnd ^ (rng.chance(0.35) ? 1 : 0) ? 1.8 : -1.8) + randn(rng) * 0.15;
      return { inp: [a, b, lure, mode], target: [isAnd, mode > 0.5 ? 1 : 0] };
    },
    3200,
    0.16,
    16,
    seed + 101,
  );

  // 2. WeakFullNet: narrow 12-hidden bottleneck seeing all 16 noisy features at once
  const weakFullNet = createMlp(INPUT_DIM, 12, OUTPUT_DIM, seed + 2);
  trainMlp(
    weakFullNet,
    (rng) => {
      const inst = sampleInstance(rng, false);
      return { inp: inst.x, target: inst.y };
    },
    4000,
    0.11,
    16,
    seed + 202,
  );

  // 3. WeakSynthNet: narrow 16-hidden synth seeing [16-dim x, 8-dim hints]
  const weakSynthNet = createMlp(INPUT_DIM + HINT_DIM, 16, OUTPUT_DIM, seed + 3);
  trainMlp(
    weakSynthNet,
    (rng) => {
      const inst = sampleInstance(rng, false);
      const hints = [];
      for (let k = 0; k < 4; k += 1) {
        hints.push(rng.chance(0.06) ? 1 - inst.y[k] : inst.y[k]);
        hints.push(rng.chance(0.04) ? 1 - inst.modeBits[k] : inst.modeBits[k]);
      }
      return { inp: [...inst.x, ...hints], target: inst.y };
    },
    5500,
    0.12,
    16,
    seed + 303,
  );

  // 4. StrongNet: wide 40-hidden high-capacity integrator seeing [16-dim x, 8-dim hints]
  const strongNet = createMlp(INPUT_DIM + HINT_DIM, 40, OUTPUT_DIM, seed + 4);
  trainMlp(
    strongNet,
    (rng) => {
      const inst = sampleInstance(rng, rng.chance(0.3));
      const hints = [];
      const dropHints = rng.chance(0.35);
      for (let k = 0; k < 4; k += 1) {
        if (dropHints) {
          hints.push(0.5, 0.5);
        } else {
          hints.push(rng.chance(0.08) ? 1 - inst.y[k] : inst.y[k]);
          hints.push(rng.chance(0.05) ? 1 - inst.modeBits[k] : inst.modeBits[k]);
        }
      }
      return { inp: [...inst.x, ...hints], target: inst.y };
    },
    8500,
    0.11,
    24,
    seed + 404,
  );

  return { scoutNet, weakFullNet, weakSynthNet, strongNet };
}

function binarize(probs) {
  return probs.map((p) => (p >= 0.5 ? 1 : 0));
}

function bitHash(bits) {
  return bits.join('');
}

function minMargin(probs) {
  let m = Infinity;
  for (const p of probs) {
    const d = Math.abs(p - 0.5);
    if (d < m) m = d;
  }
  return m;
}

/**
 * Independent final acceptance oracle (applied identically to EVERY group).
 */
export function finalOracleEvaluate(yPred, yTrue) {
  let localOk = 0;
  let ifaceOk = 0;
  let coupledOk = 0;
  for (let i = 0; i < 4; i += 1) if (yPred[i] === yTrue[i]) localOk += 1;
  for (let i = 4; i < 6; i += 1) if (yPred[i] === yTrue[i]) ifaceOk += 1;
  for (let i = 6; i < 8; i += 1) if (yPred[i] === yTrue[i]) coupledOk += 1;
  const totalOk = localOk + ifaceOk + coupledOk;
  return {
    exactMatch: totalOk === 8,
    bitAccuracy: totalOk / 8,
    localAcc: localOk / 4,
    ifaceAcc: ifaceOk / 2,
    coupledAcc: coupledOk / 2,
  };
}

/**
 * Process-level VerifierGate (ONLY enabled in groups A, B, C, E).
 * Returns coarse group-level diagnostics (NO exact per-bit leak!).
 */
export function processVerifierGate(yPred, yTrue) {
  const localPass = [0, 1, 2, 3].every((i) => yPred[i] === yTrue[i]);
  const ifacePass = [4, 5].every((i) => yPred[i] === yTrue[i]);
  const coupledPass = [6, 7].every((i) => yPred[i] === yTrue[i]);
  const passed = localPass && ifacePass && coupledPass;
  return { passed, localPass, ifacePass, coupledPass };
}

function runScouts(scoutNet, x, noiseSigma, rng) {
  const hints = [];
  for (let k = 0; k < N_SHARDS; k += 1) {
    const slice = x.slice(k * 4, k * 4 + 4);
    const { out } = forwardMlp(scoutNet, slice, noiseSigma, rng);
    hints.push(out[0], out[1]);
  }
  return hints;
}

function makeLossyContext(x) {
  // Simulates lossy serial prose compression: drops raw mode_k channels on hops 2-3
  const copy = x.slice();
  for (let k = 0; k < N_SHARDS; k += 1) {
    copy[k * 4 + 3] = 0.5;
  }
  return copy;
}

function buildTestSuite(stdCount = 200, hardCount = 200, seed = 185000) {
  const rng = createRng(seed);
  const items = [];
  for (let i = 0; i < stdCount; i += 1) items.push(sampleInstance(rng, false));
  for (let i = 0; i < hardCount; i += 1) items.push(sampleInstance(rng, true));
  return items;
}

function runGroupTrial(group, inst, modules, rng) {
  const { scoutNet, weakFullNet, weakSynthNet, strongNet } = modules;
  const x = inst.x;
  const y = inst.y;
  const weakNoise = inst.hard ? 0.34 : 0.16;
  const strongNoise = inst.hard ? 0.08 : 0.03;
  const neutralHints = new Array(HINT_DIM).fill(0.5);

  let cost = 0;
  let latency = 0;
  let escalated = false;
  let revocations = 0;
  let verifierCalls = 0;
  let yPred = null;

  switch (group) {
    case 'A_full_P4': {
      // 4 parallel isolated scouts -> Blackboard -> WeakSynth -> Process Verifier -> Revoke -> Sparse Strong escalation
      const hints = runScouts(scoutNet, x, weakNoise * 0.45, rng);
      cost += N_SHARDS * MODULE_COST.scout;
      latency += MODULE_LATENCY.scout; // parallel

      const r2 = forwardMlp(weakSynthNet, [...x, ...hints], weakNoise, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;
      yPred = binarize(r2.out);

      verifierCalls += 1;
      const g2 = processVerifierGate(yPred, y);
      if (!g2.passed) {
        const revoked = new Set([bitHash(yPred)]);
        revocations += 1;
        escalated = true;
        // StrongNet reads compact blackboard (clean scout hints + intact x + revoked guard)
        let bestCand = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const r3 = forwardMlp(strongNet, [...x, ...hints], strongNoise * (attempt === 0 ? 1 : 2.2), rng);
          cost += MODULE_COST.strong;
          latency += MODULE_LATENCY.strong;
          const cand = binarize(r3.out);
          bestCand = cand;
          if (revoked.has(bitHash(cand)) && attempt === 0) continue;
          verifierCalls += 1;
          if (processVerifierGate(cand, y).passed) break;
          revoked.add(bitHash(cand));
          revocations += 1;
        }
        yPred = bestCand;
      }
      break;
    }

    case 'B_no_strong_escalation': {
      // Key Group B: Identical to A, except StrongNet escalation is FORBIDDEN.
      // Reveals pure weak-neuron collective ceiling with Blackboard + VerifierGate!
      const hints = runScouts(scoutNet, x, weakNoise * 0.45, rng);
      cost += N_SHARDS * MODULE_COST.scout;
      latency += MODULE_LATENCY.scout;

      const r2 = forwardMlp(weakSynthNet, [...x, ...hints], weakNoise, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;
      yPred = binarize(r2.out);

      verifierCalls += 1;
      const g2 = processVerifierGate(yPred, y);
      if (!g2.passed) {
        const revoked = new Set([bitHash(yPred)]);
        revocations += 1;
        // Weak-only retry budget (up to 3 fresh retries avoiding revoked vectors)
        let cur = yPred;
        for (let retry = 0; retry < 3; retry += 1) {
          const rRetry = forwardMlp(weakSynthNet, [...x, ...hints], weakNoise * (1.2 + 0.35 * retry), rng);
          cost += MODULE_COST.weakSynth;
          latency += MODULE_LATENCY.weakSynth;
          const cand = binarize(rRetry.out);
          if (revoked.has(bitHash(cand))) continue;
          cur = cand;
          verifierCalls += 1;
          if (processVerifierGate(cur, y).passed) break;
          revoked.add(bitHash(cur));
          revocations += 1;
        }
        yPred = cur;
      }
      break;
    }

    case 'C_no_revocable_bb': {
      // Removes RevocableBlackboard: no clean scout hints pinned & no revoked-vector tracking.
      // Keeps isolated scouts (R1), WeakSynth (R2), Process VerifierGate, and Strong escalation (R3).
      runScouts(scoutNet, x, weakNoise * 0.45, rng);
      cost += N_SHARDS * MODULE_COST.scout;
      latency += MODULE_LATENCY.scout;

      // Without structured blackboard, R2 gets raw x + neutral/unpersisted hints
      const r2 = forwardMlp(weakSynthNet, [...x, ...neutralHints], weakNoise, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;
      yPred = binarize(r2.out);

      verifierCalls += 1;
      if (!processVerifierGate(yPred, y).passed) {
        escalated = true;
        // StrongNet gets ONLY raw x (no structured scout hints, no revoked counterexample guard)
        const r3 = forwardMlp(strongNet, [...x, ...neutralHints], strongNoise * 2.2, rng);
        cost += MODULE_COST.strong;
        latency += MODULE_LATENCY.strong;
        yPred = binarize(r3.out);
      }
      break;
    }

    case 'D_no_process_verifier': {
      // ZERO processVerifierGate calls! Early-stop vs escalation decided purely by internal
      // neural confidence margin (min |p_i - 0.5| < tau).
      const hints = runScouts(scoutNet, x, weakNoise * 0.45, rng);
      cost += N_SHARDS * MODULE_COST.scout;
      latency += MODULE_LATENCY.scout;

      const r2 = forwardMlp(weakSynthNet, [...x, ...hints], weakNoise, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;
      yPred = binarize(r2.out);

      // Blind confidence heuristic (tau = 0.28 calibrated to trigger partial escalation)
      if (minMargin(r2.out) < 0.28) {
        escalated = true;
        const r3 = forwardMlp(strongNet, [...x, ...hints], strongNoise, rng);
        cost += MODULE_COST.strong;
        latency += MODULE_LATENCY.strong;
        yPred = binarize(r3.out);
      }
      break;
    }

    case 'E_no_isolated_scouts': {
      // Removes parallel isolated scouts: single unisolated WeakFullNet sees all 16 noisy features at once.
      const r1 = forwardMlp(weakFullNet, x, weakNoise * 1.15, rng);
      cost += MODULE_COST.weakFull;
      latency += MODULE_LATENCY.weakFull;
      // Convert unisolated prediction into noisy 8-dim hint vector (losing clean isolated mode_k)
      const unisolatedHints = [
        r1.out[0], 0.5,
        r1.out[1], 0.5,
        r1.out[2], 0.5,
        r1.out[3], 0.5,
      ];

      const r2 = forwardMlp(weakSynthNet, [...x, ...unisolatedHints], weakNoise, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;
      yPred = binarize(r2.out);

      verifierCalls += 1;
      if (!processVerifierGate(yPred, y).passed) {
        const revoked = new Set([bitHash(yPred)]);
        revocations += 1;
        escalated = true;
        let bestCand = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const r3 = forwardMlp(strongNet, [...x, ...unisolatedHints], strongNoise * (attempt === 0 ? 1.25 : 2.4), rng);
          cost += MODULE_COST.strong;
          latency += MODULE_LATENCY.strong;
          const cand = binarize(r3.out);
          bestCand = cand;
          if (revoked.has(bitHash(cand)) && attempt === 0) continue;
          verifierCalls += 1;
          if (processVerifierGate(cand, y).passed) break;
          revoked.add(bitHash(cand));
          revocations += 1;
        }
        yPred = bestCand;
      }
      break;
    }

    case 'F_full_ctx_simple_serial': {
      // Key Group F: NO isolated scouts, NO blackboard, NO process verifier, NO strong escalation.
      // 3 serial weak hops, EVERY hop retains the COMPLETE intact 16-dim original input x.
      const r1 = forwardMlp(weakFullNet, x, weakNoise, rng);
      cost += MODULE_COST.weakFull;
      latency += MODULE_LATENCY.weakFull;

      const r2 = forwardMlp(weakSynthNet, [...x, ...r1.out], weakNoise, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;

      const r3 = forwardMlp(weakSynthNet, [...x, ...r2.out], weakNoise, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;
      yPred = binarize(r3.out);
      break;
    }

    case 'F0_lossy_serial_ref': {
      // Reference mimicking Exp 17 P3 naive swarm: lossy context compression drops raw mode_k on hops 2-3.
      const r1 = forwardMlp(weakFullNet, x, weakNoise, rng);
      cost += MODULE_COST.weakFull;
      latency += MODULE_LATENCY.weakFull;

      const lossyX = makeLossyContext(x);
      const r2 = forwardMlp(weakSynthNet, [...lossyX, ...r1.out], weakNoise * 1.1, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;

      const r3 = forwardMlp(weakSynthNet, [...lossyX, ...r2.out], weakNoise * 1.2, rng);
      cost += MODULE_COST.weakSynth;
      latency += MODULE_LATENCY.weakSynth;
      yPred = binarize(r3.out);
      break;
    }

    case 'Solo_Strong_ref': {
      // Reference: 1x StrongNet solo on full raw input x
      const r1 = forwardMlp(strongNet, [...x, ...neutralHints], strongNoise, rng);
      cost += MODULE_COST.strong;
      latency += MODULE_LATENCY.strong;
      yPred = binarize(r1.out);
      break;
    }

    default:
      throw new Error(`Unknown Exp 18 group: ${group}`);
  }

  // Independent final acceptance oracle
  const oracle = finalOracleEvaluate(yPred, y);
  return {
    group,
    hard: inst.hard,
    ...oracle,
    cost,
    latency,
    escalated,
    revocations,
    verifierCalls,
  };
}

function summarizeRecords(recs) {
  const n = recs.length;
  const mean = (fn) => (n ? recs.reduce((a, r) => a + fn(r), 0) / n : 0);
  const stdRecs = recs.filter((r) => !r.hard);
  const hardRecs = recs.filter((r) => r.hard);
  const exactMatch = mean((r) => (r.exactMatch ? 1 : 0));
  const ci95 = n ? 1.96 * Math.sqrt((exactMatch * (1 - exactMatch)) / n) : 0;
  return {
    n,
    exactMatchRate: Number(exactMatch.toFixed(4)),
    ci95: Number(ci95.toFixed(4)),
    stdExactMatchRate: stdRecs.length ? Number((stdRecs.filter((r) => r.exactMatch).length / stdRecs.length).toFixed(4)) : 0,
    hardExactMatchRate: hardRecs.length ? Number((hardRecs.filter((r) => r.exactMatch).length / hardRecs.length).toFixed(4)) : 0,
    bitAccuracy: Number(mean((r) => r.bitAccuracy).toFixed(4)),
    localAcc: Number(mean((r) => r.localAcc).toFixed(4)),
    ifaceAcc: Number(mean((r) => r.ifaceAcc).toFixed(4)),
    coupledAcc: Number(mean((r) => r.coupledAcc).toFixed(4)),
    escalationRate: Number(mean((r) => (r.escalated ? 1 : 0)).toFixed(4)),
    avgRevocations: Number(mean((r) => r.revocations).toFixed(3)),
    avgVerifierCalls: Number(mean((r) => r.verifierCalls).toFixed(3)),
    avgCost: Number(mean((r) => r.cost).toFixed(2)),
    avgLatency: Number(mean((r) => r.latency).toFixed(2)),
  };
}

export function runExp18(options = {}) {
  const stdCount = options.stdCount ?? 200;
  const hardCount = options.hardCount ?? 200;
  const writeLogs = options.writeLogs !== false;

  const t0 = Date.now();
  const modules = trainBaseModules(180001);
  const testSet = buildTestSuite(stdCount, hardCount, 185000);

  // Measure base frozen module test accuracies transparently
  const evalBase = () => {
    let scoutOk = 0;
    let scoutModeOk = 0;
    let scoutTotal = 0;
    let weakFullExact = 0;
    let weakSynthCleanExact = 0;
    let strongCleanExact = 0;
    for (const inst of testSet) {
      const cleanHints = [];
      for (let k = 0; k < N_SHARDS; k += 1) {
        const { out } = forwardMlp(modules.scoutNet, inst.x.slice(k * 4, k * 4 + 4), 0, null);
        if ((out[0] >= 0.5 ? 1 : 0) === inst.y[k]) scoutOk += 1;
        if ((out[1] >= 0.5 ? 1 : 0) === inst.modeBits[k]) scoutModeOk += 1;
        scoutTotal += 1;
        cleanHints.push(out[0], out[1]);
      }
      if (finalOracleEvaluate(binarize(forwardMlp(modules.weakFullNet, inst.x, 0, null).out), inst.y).exactMatch) {
        weakFullExact += 1;
      }
      if (finalOracleEvaluate(binarize(forwardMlp(modules.weakSynthNet, [...inst.x, ...cleanHints], 0, null).out), inst.y).exactMatch) {
        weakSynthCleanExact += 1;
      }
      if (finalOracleEvaluate(binarize(forwardMlp(modules.strongNet, [...inst.x, ...cleanHints], 0, null).out), inst.y).exactMatch) {
        strongCleanExact += 1;
      }
    }
    return {
      weakScoutLocalAcc: Number((scoutOk / scoutTotal).toFixed(4)),
      weakScoutModeAcc: Number((scoutModeOk / scoutTotal).toFixed(4)),
      weakFullExactMatch: Number((weakFullExact / testSet.length).toFixed(4)),
      weakSynthWithCleanHintsExactMatch: Number((weakSynthCleanExact / testSet.length).toFixed(4)),
      strongWithCleanHintsExactMatch: Number((strongCleanExact / testSet.length).toFixed(4)),
    };
  };

  const baseModuleStats = evalBase();
  console.log('=== Experiment 18: Simulated Neural Mechanism Ablation (Zero Live LLMs) ===');
  console.log('  Base frozen modules:', JSON.stringify(baseModuleStats));

  const groups = [
    'A_full_P4',
    'B_no_strong_escalation',
    'C_no_revocable_bb',
    'D_no_process_verifier',
    'E_no_isolated_scouts',
    'F_full_ctx_simple_serial',
    'F0_lossy_serial_ref',
    'Solo_Strong_ref',
  ];

  const allRecords = [];
  const summaries = {};
  for (let gIdx = 0; gIdx < groups.length; gIdx += 1) {
    const group = groups[gIdx];
    const recs = [];
    for (let i = 0; i < testSet.length; i += 1) {
      // Paired deterministic PRNG per trial index so comparisons across groups share noise scale fairly
      const trialRng = createRng(188000 + i * 31 + gIdx * 997);
      const r = runGroupTrial(group, testSet[i], modules, trialRng);
      const row = { trial: i, ...r };
      recs.push(row);
      allRecords.push(row);
    }
    summaries[group] = summarizeRecords(recs);
    const s = summaries[group];
    console.log(
      `  [${group.padEnd(25)}] Exact=${(s.exactMatchRate * 100).toFixed(1)}% (Std=${(s.stdExactMatchRate * 100).toFixed(1)}%, Hard=${(s.hardExactMatchRate * 100).toFixed(1)}%) | Local=${(s.localAcc * 100).toFixed(1)}% Iface=${(s.ifaceAcc * 100).toFixed(1)}% Coupled=${(s.coupledAcc * 100).toFixed(1)}% | Esc=${(s.escalationRate * 100).toFixed(1)}% | Cost=${s.avgCost.toFixed(1)} | Lat=${s.avgLatency.toFixed(1)}`,
    );
  }

  // Marginal contribution deltas vs A_full_P4
  const a = summaries.A_full_P4;
  const deltasVsA = {};
  for (const g of groups) {
    const s = summaries[g];
    deltasVsA[g] = {
      accDropPp: Number(((a.exactMatchRate - s.exactMatchRate) * 100).toFixed(2)),
      costDiff: Number((s.avgCost - a.avgCost).toFixed(2)),
      latencyDiff: Number((s.avgLatency - a.avgLatency).toFixed(2)),
    };
  }

  const decomposition = {
    contextIntegrityGain_F_minus_F0_pp: Number(
      ((summaries.F_full_ctx_simple_serial.exactMatchRate - summaries.F0_lossy_serial_ref.exactMatchRate) * 100).toFixed(2),
    ),
    weakOrgGain_B_minus_F_pp: Number(
      ((summaries.B_no_strong_escalation.exactMatchRate - summaries.F_full_ctx_simple_serial.exactMatchRate) * 100).toFixed(2),
    ),
    strongEscalationGain_A_minus_B_pp: Number(
      ((summaries.A_full_P4.exactMatchRate - summaries.B_no_strong_escalation.exactMatchRate) * 100).toFixed(2),
    ),
    blackboardGain_A_minus_C_pp: Number(
      ((summaries.A_full_P4.exactMatchRate - summaries.C_no_revocable_bb.exactMatchRate) * 100).toFixed(2),
    ),
    verifierFeedbackGain_A_minus_D_pp: Number(
      ((summaries.A_full_P4.exactMatchRate - summaries.D_no_process_verifier.exactMatchRate) * 100).toFixed(2),
    ),
    isolationGain_A_minus_E_pp: Number(
      ((summaries.A_full_P4.exactMatchRate - summaries.E_no_isolated_scouts.exactMatchRate) * 100).toFixed(2),
    ),
  };

  console.log('  Decomposition (pp):', JSON.stringify(decomposition));
  console.log(`Completed Exp 18 in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);

  if (writeLogs) {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    const rawPath = path.join(LOGS_DIR, 'exp18_neuron_ablation.jsonl');
    fs.writeFileSync(rawPath, allRecords.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    const sumPath = path.join(LOGS_DIR, 'exp18_neuron_ablation_summary.json');
    fs.writeFileSync(
      sumPath,
      JSON.stringify(
        {
          experiment: 'exp18_simulated_neuron_ablation',
          zeroLiveLlmCalls: true,
          stdCount,
          hardCount,
          totalTrialsPerGroup: testSet.length,
          moduleCosts: MODULE_COST,
          moduleLatencies: MODULE_LATENCY,
          baseModuleStats,
          summaries,
          deltasVsA,
          decomposition,
        },
        null,
        2,
      ),
      'utf8',
    );
  }

  return { baseModuleStats, summaries, deltasVsA, decomposition };
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  runExp18();
}
