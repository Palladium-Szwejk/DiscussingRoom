/**
 * Experiment 20: Exploring the Boundaries of Cognitive Units & Selective Three-Bus Communication
 *
 * 5-architecture controlled experiment comparing coupling strengths and the
 * Three-Bus architecture (Blue Latent Data Bus + Purple Metacognitive Control Bus
 * + Green Structured Symbolic Blackboard):
 *   - S0_solo_isoparam       : Monolithic single model (iso/advantage params, 0 B comm)
 *   - C1_low_coupling        : Independent encapsulated units + Green 2-bit symbolic BB (6 B)
 *   - C2_mid_coupling        : Static Blue Latent Bus (unrouted working memory, 96 B)
 *   - C3_high_coupling       : Dynamic Purple Router + gated Blue Latent Bus (108 B)
 *   - C4_selective_three_bus : Purple Router dynamically switches Green BB (18 B) vs Blue Bus (108 B)
 *
 * Evaluates 5 balanced binary tasks (chance = 50.0%):
 *   - T1_symbolic_consensus  : Coarse discrete majority (a1 + a2 + a3 > 0)
 *   - T2_latent_sum          : Continuous fine-state sum (r1 + r2 + r3 > 0)
 *   - T3_conditional_routing : Dynamic rule (a1 > 0 ? r1 + r2 > 0 : r1 - r3 > 0)
 *   - T4_transfer_novel      : Unseen rule, frozen-unit few-shot adaptation (K = 60)
 *   - T5_ood_corrupt         : Zero-shot T3 with massive σ=4.0 corruption on irrelevant stream
 *
 * Plus 4 deep capability metrics:
 *   1. Emergent intermediate concepts (ridge linear probe for a_k, r_k & effective rank)
 *   2. Emergent computational structure (unsupervised Routing Selectivity Index & bus activation)
 *   3. Cross-task structural transfer (T4 frozen-encoder accuracy)
 *   4. Operation beyond monolithic single model (T5 OOD fault isolation vs S0)
 *
 * Usage:
 *   node src/exp20CognitiveBoundary.js
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(ROOT, 'logs');

const STREAM_DIM = 6;
const CTX_DIM = 4;
const TASK_NAMES = [
  'T1_symbolic_consensus',
  'T2_latent_sum',
  'T3_conditional_routing',
  'T4_transfer_novel',
  'T5_ood_corrupt',
];

function gaussian(rng) {
  const u1 = Math.max(1e-12, rng.next());
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function ci95(p, n) {
  if (!n) return 0;
  return 1.96 * Math.sqrt((p * (1 - p)) / n);
}

function hrMs(startNs) {
  return Number(process.hrtime.bigint() - startNs) / 1e6;
}

function randomOrthogonal(rng, d) {
  const cols = [];
  for (let c = 0; c < d; c += 1) {
    const v = new Float64Array(d);
    for (let r = 0; r < d; r += 1) v[r] = gaussian(rng);
    for (let p = 0; p < cols.length; p += 1) {
      let dot = 0;
      for (let r = 0; r < d; r += 1) dot += v[r] * cols[p][r];
      for (let r = 0; r < d; r += 1) v[r] -= dot * cols[p][r];
    }
    let ns = 0;
    for (let r = 0; r < d; r += 1) ns += v[r] * v[r];
    const inv = 1 / Math.max(1e-12, Math.sqrt(ns));
    for (let r = 0; r < d; r += 1) v[r] *= inv;
    cols.push(v);
  }
  const Q = new Float64Array(d * d);
  for (let r = 0; r < d; r += 1) {
    for (let c = 0; c < d; c += 1) Q[r * d + c] = cols[c][r];
  }
  return Q;
}

function concatVecs(...vecs) {
  let len = 0;
  for (const v of vecs) len += v.length;
  const out = new Float64Array(len);
  let off = 0;
  for (const v of vecs) {
    out.set(v, off);
    off += v.length;
  }
  return out;
}

function sliceCopy(arr, start, len) {
  return arr.subarray(start, start + len);
}

/** Dense linear layer with exact analytical backprop and Adam state. */
class Dense {
  constructor(inDim, outDim, rng, scale = 1.0) {
    this.inDim = inDim;
    this.outDim = outDim;
    const std = scale / Math.sqrt(inDim);
    this.W = new Float64Array(outDim * inDim);
    this.b = new Float64Array(outDim);
    for (let i = 0; i < this.W.length; i += 1) this.W[i] = gaussian(rng) * std;

    this.gW = new Float64Array(this.W.length);
    this.gb = new Float64Array(outDim);
    this.mW = new Float64Array(this.W.length);
    this.vW = new Float64Array(this.W.length);
    this.mB = new Float64Array(outDim);
    this.vB = new Float64Array(outDim);
    this.frozen = false;
  }

  paramCount() {
    return this.W.length + this.b.length;
  }

  zeroGrad() {
    this.gW.fill(0);
    this.gb.fill(0);
  }

  forward(x, act = 'linear') {
    const out = new Float64Array(this.outDim);
    const { W, b, inDim, outDim } = this;
    for (let o = 0; o < outDim; o += 1) {
      let s = b[o];
      const off = o * inDim;
      for (let i = 0; i < inDim; i += 1) s += W[off + i] * x[i];
      if (act === 'tanh') out[o] = Math.tanh(s);
      else if (act === 'sigmoid') out[o] = sigmoid(s);
      else out[o] = s;
    }
    return out;
  }

  backward(x, y, dy, act = 'linear') {
    const { W, gW, gb, inDim, outDim } = this;
    const dx = new Float64Array(inDim);
    for (let o = 0; o < outDim; o += 1) {
      let dz = dy[o];
      if (act === 'tanh') dz *= 1 - y[o] * y[o];
      else if (act === 'sigmoid') dz *= y[o] * (1 - y[o]);
      gb[o] += dz;
      const off = o * inDim;
      for (let i = 0; i < inDim; i += 1) {
        gW[off + i] += dz * x[i];
        dx[i] += W[off + i] * dz;
      }
    }
    return dx;
  }
}

function registerLayers(layers) {
  let step = 0;
  return {
    layers,
    paramCount: () => layers.reduce((acc, l) => acc + l.paramCount(), 0),
    zeroGrad: () => layers.forEach((l) => l.zeroGrad()),
    adamStep({ lr = 4e-3, invBatch = 1, beta1 = 0.9, beta2 = 0.999, eps = 1e-8, wd = 1e-4, clip = 5.0 } = {}) {
      let normSq = 0;
      for (const l of layers) {
        if (l.frozen) continue;
        for (let i = 0; i < l.gW.length; i += 1) {
          const g = l.gW[i] * invBatch;
          normSq += g * g;
        }
        for (let i = 0; i < l.gb.length; i += 1) {
          const g = l.gb[i] * invBatch;
          normSq += g * g;
        }
      }
      const norm = Math.sqrt(normSq);
      const scale = clip > 0 && norm > clip ? clip / norm : 1;
      const mult = invBatch * scale;

      step += 1;
      const bc1 = 1 - Math.pow(beta1, step);
      const bc2 = 1 - Math.pow(beta2, step);

      for (const l of layers) {
        if (l.frozen) continue;
        for (let i = 0; i < l.W.length; i += 1) {
          const g = l.gW[i] * mult;
          l.mW[i] = beta1 * l.mW[i] + (1 - beta1) * g;
          l.vW[i] = beta2 * l.vW[i] + (1 - beta2) * g * g;
          const mH = l.mW[i] / bc1;
          const vH = l.vW[i] / bc2;
          l.W[i] *= 1 - lr * wd;
          l.W[i] -= (lr * mH) / (Math.sqrt(vH) + eps);
        }
        for (let i = 0; i < l.b.length; i += 1) {
          const g = l.gb[i] * mult;
          l.mB[i] = beta1 * l.mB[i] + (1 - beta1) * g;
          l.vB[i] = beta2 * l.vB[i] + (1 - beta2) * g * g;
          const mH = l.mB[i] / bc1;
          const vH = l.vB[i] / bc2;
          l.b[i] -= (lr * mH) / (Math.sqrt(vH) + eps);
        }
      }
    },
  };
}

/** Generate fixed orthogonal mixing matrices Q_1, Q_2, Q_3 in R^{6x6}. */
export function buildStreamMixers(seed = 202620) {
  const rng = createRng(seed);
  return [
    randomOrthogonal(rng, STREAM_DIM),
    randomOrthogonal(rng, STREAM_DIM),
    randomOrthogonal(rng, STREAM_DIM),
  ];
}

function makeSample(taskIdx, rng, mixers, { oodCorruptSigma = 0 } = {}) {
  const a = [rng.chance(0.5) ? 1 : -1, rng.chance(0.5) ? 1 : -1, rng.chance(0.5) ? 1 : -1];
  const r = [rng.next() * 2 - 1, rng.next() * 2 - 1, rng.next() * 2 - 1];

  // Determine task label and which stream is irrelevant (for T3/T5)
  let y = 0;
  let irrelevantIdx = -1;
  let ctxIdx = taskIdx;
  if (taskIdx === 0) {
    // T1_symbolic_consensus
    y = a[0] + a[1] + a[2] > 0 ? 1 : 0;
  } else if (taskIdx === 1) {
    // T2_latent_sum
    y = r[0] + r[1] + r[2] > 0 ? 1 : 0;
  } else if (taskIdx === 2 || taskIdx === 4) {
    // T3_conditional_routing (and T5_ood_corrupt uses the exact same T3 rule & context)
    ctxIdx = 2;
    if (a[0] > 0) {
      y = r[0] + r[1] > 0 ? 1 : 0;
      irrelevantIdx = 2;
    } else {
      y = r[0] - r[2] > 0 ? 1 : 0;
      irrelevantIdx = 1;
    }
  } else if (taskIdx === 3) {
    // T4_transfer_novel
    if (a[1] > 0) {
      y = r[1] + r[2] > 0 ? 1 : 0;
      irrelevantIdx = 0;
    } else {
      y = r[0] - r[1] > 0 ? 1 : 0;
      irrelevantIdx = 2;
    }
  }

  const streams = [];
  for (let k = 0; k < 3; k += 1) {
    const latent = new Float64Array(STREAM_DIM);
    const sigma = taskIdx === 4 && k === irrelevantIdx ? oodCorruptSigma : 0.22;
    latent[0] = a[k] * 1.15;
    latent[1] = r[k] * 1.15;
    for (let j = 2; j < STREAM_DIM; j += 1) latent[j] = gaussian(rng) * sigma;
    if (taskIdx === 4 && k === irrelevantIdx) {
      // Corrupt primary dims on the irrelevant stream as well (OOD fault!)
      latent[0] += gaussian(rng) * oodCorruptSigma;
      latent[1] += gaussian(rng) * oodCorruptSigma;
    }
    const xk = new Float64Array(STREAM_DIM);
    const Q = mixers[k];
    for (let i = 0; i < STREAM_DIM; i += 1) {
      let s = 0;
      for (let j = 0; j < STREAM_DIM; j += 1) s += Q[i * STREAM_DIM + j] * latent[j];
      xk[i] = s;
    }
    streams.push(xk);
  }

  const c = new Float64Array(CTX_DIM);
  c[ctxIdx] = 1;
  return { taskIdx, taskName: TASK_NAMES[taskIdx], streams, c, a, r, y, irrelevantIdx };
}

export function buildDatasets({
  trainPerTask = 900,
  testPerTask = 300,
  probeTrainCount = 240,
  transferTrainCount = 60,
  oodCorruptSigma = 4.0,
  seed = 202620,
} = {}) {
  const mixers = buildStreamMixers(seed);
  const rng = createRng(seed + 100);
  const trainBase = [];
  for (let t = 0; t < 3; t += 1) {
    for (let i = 0; i < trainPerTask; i += 1) trainBase.push(makeSample(t, rng, mixers));
  }
  const probeTrain = [];
  for (let i = 0; i < probeTrainCount; i += 1) {
    probeTrain.push(makeSample(i % 3, rng, mixers));
  }
  const transferTrain = [];
  for (let i = 0; i < transferTrainCount; i += 1) {
    transferTrain.push(makeSample(3, rng, mixers));
  }
  const tests = {};
  for (let t = 0; t < 5; t += 1) {
    const arr = [];
    for (let i = 0; i < testPerTask; i += 1) {
      arr.push(makeSample(t, rng, mixers, { oodCorruptSigma }));
    }
    tests[TASK_NAMES[t]] = arr;
  }
  return { mixers, trainBase, probeTrain, transferTrain, tests };
}

function bceLossAndGrad(logit, y) {
  const p = sigmoid(logit);
  const eps = 1e-12;
  const loss = -(y * Math.log(Math.max(eps, p)) + (1 - y) * Math.log(Math.max(eps, 1 - p)));
  const dLogit = p - y;
  return { loss, p, dLogit };
}

/** 1. Monolithic single model (strictly iso/advantage parameter count vs C3/C4). */
function createSoloModel(seed) {
  const rng = createRng(seed);
  const l1 = new Dense(22, 48, rng);
  const l2 = new Dense(48, 32, rng);
  const l3 = new Dense(32, 16, rng);
  const out = new Dense(16, 1, rng);
  const opt = registerLayers([l1, l2, l3, out]);
  return {
    name: 'S0_solo_isoparam',
    label: '单模型一体机（等参数基准）',
    opt,
    freezeForTransfer() {
      l1.frozen = true;
      l2.frozen = true;
    },
    forward(sample) {
      const inp = concatVecs(sample.streams[0], sample.streams[1], sample.streams[2], sample.c);
      const h1 = l1.forward(inp, 'tanh');
      const h2 = l2.forward(h1, 'tanh');
      const h3 = l3.forward(h2, 'tanh');
      const logit = out.forward(h3, 'linear')[0];
      return {
        logit,
        commBytesFP32: 0,
        openBlue: false,
        gates: null,
        beta: 0,
        probeVecs: [h1, h1, h1],
        cache: { inp, h1, h2, h3 },
      };
    },
    backward(sample, fwd) {
      const { loss, dLogit } = bceLossAndGrad(fwd.logit, sample.y);
      const d3 = out.backward(fwd.cache.h3, null, new Float64Array([dLogit]), 'linear');
      const d2 = l3.backward(fwd.cache.h2, fwd.cache.h3, d3, 'tanh');
      const d1 = l2.backward(fwd.cache.h1, fwd.cache.h2, d2, 'tanh');
      l1.backward(fwd.cache.inp, fwd.cache.h1, d1, 'tanh');
      return loss;
    },
    avgFlopsPerSample: 2 * (22 * 48 + 48 * 32 + 32 * 16 + 16),
  };
}

/** 2. Low coupling: independent units communicating ONLY via hard 2-bit symbols (Green BB). */
function createLowCouplingModel(seed) {
  const rng = createRng(seed);
  const enc1 = [new Dense(6, 16, rng), new Dense(6, 16, rng), new Dense(6, 16, rng)];
  const enc2 = [new Dense(16, 8, rng), new Dense(16, 8, rng), new Dense(16, 8, rng)];
  const symH = [new Dense(8, 2, rng), new Dense(8, 2, rng), new Dense(8, 2, rng)];
  const agg1 = new Dense(10, 24, rng);
  const agg2 = new Dense(24, 1, rng);
  const opt = registerLayers([...enc1, ...enc2, ...symH, agg1, agg2]);

  return {
    name: 'C1_low_coupling',
    label: '低耦合：独立单元 + 绿板符号 (6 B)',
    opt,
    freezeForTransfer() {
      for (let k = 0; k < 3; k += 1) {
        enc1[k].frozen = true;
        enc2[k].frozen = true;
        symH[k].frozen = true;
      }
    },
    forward(sample, { evalHard = true } = {}) {
      const e1 = [];
      const z = [];
      const u = [];
      const s = [];
      for (let k = 0; k < 3; k += 1) {
        const h1 = enc1[k].forward(sample.streams[k], 'tanh');
        const zk = enc2[k].forward(h1, 'tanh');
        const uk = symH[k].forward(zk, 'tanh');
        // Hard binary symbol quantization in forward (STE uses tanh derivative in backward)
        const sk = new Float64Array(2);
        for (let i = 0; i < 2; i += 1) {
          sk[i] = evalHard ? (uk[i] >= 0 ? 1 : -1) : uk[i];
        }
        e1.push(h1);
        z.push(zk);
        u.push(uk);
        s.push(sk);
      }
      const aggIn = concatVecs(s[0], s[1], s[2], sample.c);
      const ah = agg1.forward(aggIn, 'tanh');
      const logit = agg2.forward(ah, 'linear')[0];
      return {
        logit,
        commBytesFP32: 6, // 3 units × 2 quantized symbolic bytes (compact discrete card)
        openBlue: false,
        gates: null,
        beta: 0,
        probeVecs: z,
        cache: { e1, z, u, aggIn, ah },
      };
    },
    backward(sample, fwd) {
      const { loss, dLogit } = bceLossAndGrad(fwd.logit, sample.y);
      const dAh = agg2.backward(fwd.cache.ah, null, new Float64Array([dLogit]), 'linear');
      const dAggIn = agg1.backward(fwd.cache.aggIn, fwd.cache.ah, dAh, 'tanh');
      for (let k = 0; k < 3; k += 1) {
        const dUk = sliceCopy(dAggIn, k * 2, 2); // STE passes straight through sign()
        const dZk = symH[k].backward(fwd.cache.z[k], fwd.cache.u[k], dUk, 'tanh');
        const dH1 = enc2[k].backward(fwd.cache.e1[k], fwd.cache.z[k], dZk, 'tanh');
        enc1[k].backward(sample.streams[k], fwd.cache.e1[k], dH1, 'tanh');
      }
      return loss;
    },
    avgFlopsPerSample: 2 * (3 * (6 * 16 + 16 * 8 + 8 * 2) + 10 * 24 + 24),
  };
}

/** 3. Mid coupling: static unrouted Blue Latent Bus (shared working memory z_bar). */
function createMidCouplingModel(seed) {
  const rng = createRng(seed);
  const enc1 = [new Dense(6, 16, rng), new Dense(6, 16, rng), new Dense(6, 16, rng)];
  const enc2 = [new Dense(16, 8, rng), new Dense(16, 8, rng), new Dense(16, 8, rng)];
  const ref1 = [new Dense(20, 12, rng), new Dense(20, 12, rng), new Dense(20, 12, rng)];
  const ref2 = [new Dense(12, 8, rng), new Dense(12, 8, rng), new Dense(12, 8, rng)];
  const agg1 = new Dense(28, 16, rng);
  const agg2 = new Dense(16, 1, rng);
  const opt = registerLayers([...enc1, ...enc2, ...ref1, ...ref2, agg1, agg2]);

  return {
    name: 'C2_mid_coupling',
    label: '中耦合：静态蓝总线共享表征 (96 B)',
    opt,
    freezeForTransfer() {
      for (let k = 0; k < 3; k += 1) {
        enc1[k].frozen = true;
        enc2[k].frozen = true;
      }
    },
    forward(sample) {
      const e1 = [];
      const z = [];
      for (let k = 0; k < 3; k += 1) {
        const h1 = enc1[k].forward(sample.streams[k], 'tanh');
        const zk = enc2[k].forward(h1, 'tanh');
        e1.push(h1);
        z.push(zk);
      }
      const zBar = new Float64Array(8);
      for (let i = 0; i < 8; i += 1) zBar[i] = (z[0][i] + z[1][i] + z[2][i]) / 3;

      const rIn = [];
      const r1 = [];
      const h = [];
      for (let k = 0; k < 3; k += 1) {
        const inp = concatVecs(z[k], zBar, sample.c);
        const rh = ref1[k].forward(inp, 'tanh');
        const hk = ref2[k].forward(rh, 'tanh');
        rIn.push(inp);
        r1.push(rh);
        h.push(hk);
      }
      const aggIn = concatVecs(h[0], h[1], h[2], sample.c);
      const ah = agg1.forward(aggIn, 'tanh');
      const logit = agg2.forward(ah, 'linear')[0];
      return {
        logit,
        commBytesFP32: 3 * 8 * 4, // 96 B FP32 shared latent vectors
        openBlue: true,
        gates: null,
        beta: 1,
        probeVecs: z,
        cache: { e1, z, rIn, r1, h, aggIn, ah },
      };
    },
    backward(sample, fwd) {
      const { loss, dLogit } = bceLossAndGrad(fwd.logit, sample.y);
      const dAh = agg2.backward(fwd.cache.ah, null, new Float64Array([dLogit]), 'linear');
      const dAggIn = agg1.backward(fwd.cache.aggIn, fwd.cache.ah, dAh, 'tanh');
      const dZ = [new Float64Array(8), new Float64Array(8), new Float64Array(8)];
      const dZBar = new Float64Array(8);

      for (let k = 0; k < 3; k += 1) {
        const dHk = sliceCopy(dAggIn, k * 8, 8);
        const dR1 = ref2[k].backward(fwd.cache.r1[k], fwd.cache.h[k], dHk, 'tanh');
        const dRIn = ref1[k].backward(fwd.cache.rIn[k], fwd.cache.r1[k], dR1, 'tanh');
        for (let i = 0; i < 8; i += 1) {
          dZ[k][i] += dRIn[i];
          dZBar[i] += dRIn[8 + i] / 3;
        }
      }
      for (let k = 0; k < 3; k += 1) {
        for (let i = 0; i < 8; i += 1) dZ[k][i] += dZBar[i];
        const dH1 = enc2[k].backward(fwd.cache.e1[k], fwd.cache.z[k], dZ[k], 'tanh');
        enc1[k].backward(sample.streams[k], fwd.cache.e1[k], dH1, 'tanh');
      }
      return loss;
    },
    avgFlopsPerSample: 2 * (3 * (6 * 16 + 16 * 8 + 20 * 12 + 12 * 8) + 28 * 16 + 16),
  };
}

/** 4. High coupling: Unified network with Purple Metacognitive Router + gated Blue Latent Bus. */
function createHighCouplingModel(seed, { lambdaGate = 0.015 } = {}) {
  const rng = createRng(seed);
  const enc1 = [new Dense(6, 16, rng), new Dense(6, 16, rng), new Dense(6, 16, rng)];
  const enc2 = [new Dense(16, 8, rng), new Dense(16, 8, rng), new Dense(16, 8, rng)];
  const ctrl = [new Dense(8, 2, rng), new Dense(8, 2, rng), new Dense(8, 2, rng)];
  const rtr1 = new Dense(10, 16, rng);
  const rtr2 = new Dense(16, 3, rng);
  const msgP = new Dense(8, 8, rng);
  const ref1 = [new Dense(20, 12, rng), new Dense(20, 12, rng), new Dense(20, 12, rng)];
  const ref2 = [new Dense(12, 8, rng), new Dense(12, 8, rng), new Dense(12, 8, rng)];
  const agg1 = new Dense(28, 16, rng);
  const agg2 = new Dense(16, 1, rng);
  const opt = registerLayers([
    ...enc1, ...enc2, ...ctrl, rtr1, rtr2, msgP, ...ref1, ...ref2, agg1, agg2,
  ]);

  return {
    name: 'C3_high_coupling',
    label: '高耦合：紫线动态路由 + 蓝总线门控 (108 B)',
    opt,
    freezeForTransfer() {
      for (let k = 0; k < 3; k += 1) {
        enc1[k].frozen = true;
        enc2[k].frozen = true;
        ctrl[k].frozen = true;
      }
      msgP.frozen = true;
    },
    forward(sample) {
      const e1 = [];
      const z = [];
      const d = [];
      const mp = [];
      for (let k = 0; k < 3; k += 1) {
        const h1 = enc1[k].forward(sample.streams[k], 'tanh');
        const zk = enc2[k].forward(h1, 'tanh');
        const dk = ctrl[k].forward(zk, 'tanh');
        const mk = msgP.forward(zk, 'tanh');
        e1.push(h1);
        z.push(zk);
        d.push(dk);
        mp.push(mk);
      }
      const rtrIn = concatVecs(d[0], d[1], d[2], sample.c);
      const rh = rtr1.forward(rtrIn, 'tanh');
      const gates = rtr2.forward(rh, 'sigmoid');

      const rIn = [];
      const r1 = [];
      const h = [];
      for (let k = 0; k < 3; k += 1) {
        const m = new Float64Array(8);
        for (let j = 0; j < 3; j += 1) {
          if (j === k) continue;
          const gj = gates[j];
          for (let i = 0; i < 8; i += 1) m[i] += gj * mp[j][i];
        }
        const inp = concatVecs(z[k], m, sample.c);
        const hMid = ref1[k].forward(inp, 'tanh');
        const hk = ref2[k].forward(hMid, 'tanh');
        rIn.push(inp);
        r1.push(hMid);
        h.push(hk);
      }

      const gatedH = [new Float64Array(8), new Float64Array(8), new Float64Array(8)];
      for (let k = 0; k < 3; k += 1) {
        const gk = gates[k];
        for (let i = 0; i < 8; i += 1) gatedH[k][i] = gk * h[k][i];
      }
      const aggIn = concatVecs(gatedH[0], gatedH[1], gatedH[2], sample.c);
      const ah = agg1.forward(aggIn, 'tanh');
      const logit = agg2.forward(ah, 'linear')[0];

      return {
        logit,
        commBytesFP32: 12 + 96, // 12 B Purple Control + 96 B Blue Latent Bus
        openBlue: true,
        gates,
        beta: 1,
        probeVecs: z,
        cache: { e1, z, d, mp, rtrIn, rh, gates, rIn, r1, h, aggIn, ah },
      };
    },
    backward(sample, fwd) {
      const { loss, dLogit } = bceLossAndGrad(fwd.logit, sample.y);
      const { e1, z, d, mp, rtrIn, rh, gates, rIn, r1, h, aggIn, ah } = fwd.cache;
      const dAh = agg2.backward(ah, null, new Float64Array([dLogit]), 'linear');
      const dAggIn = agg1.backward(aggIn, ah, dAh, 'tanh');

      const dGates = new Float64Array(3);
      for (let k = 0; k < 3; k += 1) dGates[k] = lambdaGate; // mild sparsity encourages shutting off irrelevant unit

      const dZ = [new Float64Array(8), new Float64Array(8), new Float64Array(8)];
      const dMp = [new Float64Array(8), new Float64Array(8), new Float64Array(8)];

      for (let k = 0; k < 3; k += 1) {
        const dGated = sliceCopy(dAggIn, k * 8, 8);
        const dHk = new Float64Array(8);
        for (let i = 0; i < 8; i += 1) {
          dGates[k] += dGated[i] * h[k][i];
          dHk[i] = dGated[i] * gates[k];
        }
        const dR1 = ref2[k].backward(r1[k], h[k], dHk, 'tanh');
        const dRIn = ref1[k].backward(rIn[k], r1[k], dR1, 'tanh');
        for (let i = 0; i < 8; i += 1) dZ[k][i] += dRIn[i];
        for (let j = 0; j < 3; j += 1) {
          if (j === k) continue;
          const gj = gates[j];
          for (let i = 0; i < 8; i += 1) {
            const dm = dRIn[8 + i];
            dGates[j] += dm * mp[j][i];
            dMp[j][i] += dm * gj;
          }
        }
      }

      const dRh = rtr2.backward(rh, gates, dGates, 'sigmoid');
      const dRtrIn = rtr1.backward(rtrIn, rh, dRh, 'tanh');
      for (let k = 0; k < 3; k += 1) {
        const dDk = sliceCopy(dRtrIn, k * 2, 2);
        const dFromCtrl = ctrl[k].backward(z[k], d[k], dDk, 'tanh');
        const dFromMsg = msgP.backward(z[k], mp[k], dMp[k], 'tanh');
        for (let i = 0; i < 8; i += 1) dZ[k][i] += dFromCtrl[i] + dFromMsg[i];
        const dH1 = enc2[k].backward(e1[k], z[k], dZ[k], 'tanh');
        enc1[k].backward(sample.streams[k], e1[k], dH1, 'tanh');
      }
      return loss + lambdaGate * (gates[0] + gates[1] + gates[2]);
    },
    avgFlopsPerSample: 2 * (3 * (6 * 16 + 16 * 8 + 8 * 2 + 8 * 8 + 20 * 12 + 12 * 8) + 10 * 16 + 16 * 3 + 28 * 16 + 16),
  };
}

/** 5. Selective Three-Bus Hybrid Architecture (Purple Router chooses Green BB 18 B vs Blue Bus 108 B). */
function createSelectiveThreeBusModel(seed, { lambdaGate = 0.015, lambdaBw = 0.045 } = {}) {
  const rng = createRng(seed);
  const enc1 = [new Dense(6, 16, rng), new Dense(6, 16, rng), new Dense(6, 16, rng)];
  const enc2 = [new Dense(16, 8, rng), new Dense(16, 8, rng), new Dense(16, 8, rng)];
  const ctrl = [new Dense(8, 2, rng), new Dense(8, 2, rng), new Dense(8, 2, rng)];
  const rtr1 = new Dense(10, 16, rng);
  const rtr2 = new Dense(16, 3, rng);
  const sel1 = new Dense(10, 12, rng);
  const sel2 = new Dense(12, 1, rng);
  const msgP = new Dense(8, 8, rng);
  const ref1 = [new Dense(20, 12, rng), new Dense(20, 12, rng), new Dense(20, 12, rng)];
  const ref2 = [new Dense(12, 8, rng), new Dense(12, 8, rng), new Dense(12, 8, rng)];
  const aggGreen1 = new Dense(10, 16, rng);
  const aggGreen2 = new Dense(16, 1, rng);
  const aggBlue1 = new Dense(28, 16, rng);
  const aggBlue2 = new Dense(16, 1, rng);

  const opt = registerLayers([
    ...enc1, ...enc2, ...ctrl, rtr1, rtr2, sel1, sel2, msgP,
    ...ref1, ...ref2, aggGreen1, aggGreen2, aggBlue1, aggBlue2,
  ]);

  return {
    name: 'C4_selective_three_bus',
    label: '三总线自适应：紫线按需切绿板(18 B)/蓝总线(108 B)',
    opt,
    freezeForTransfer() {
      for (let k = 0; k < 3; k += 1) {
        enc1[k].frozen = true;
        enc2[k].frozen = true;
        ctrl[k].frozen = true;
      }
      msgP.frozen = true;
    },
    forward(sample, { evalHard = true } = {}) {
      const e1 = [];
      const z = [];
      const d = [];
      const s = [];
      const mp = [];
      for (let k = 0; k < 3; k += 1) {
        const h1 = enc1[k].forward(sample.streams[k], 'tanh');
        const zk = enc2[k].forward(h1, 'tanh');
        const dk = ctrl[k].forward(zk, 'tanh');
        const sk = new Float64Array(2);
        for (let i = 0; i < 2; i += 1) sk[i] = evalHard ? (dk[i] >= 0 ? 1 : -1) : dk[i];
        const mk = msgP.forward(zk, 'tanh');
        e1.push(h1);
        z.push(zk);
        d.push(dk);
        s.push(sk);
        mp.push(mk);
      }

      const rtrIn = concatVecs(d[0], d[1], d[2], sample.c);
      const rh = rtr1.forward(rtrIn, 'tanh');
      const gates = rtr2.forward(rh, 'sigmoid');

      const sh = sel1.forward(rtrIn, 'tanh');
      const beta = sel2.forward(sh, 'sigmoid')[0];
      const openBlue = beta > 0.5;

      // Green Symbolic Blackboard branch (only discrete 2-bit symbols + Purple gate)
      const greenIn = concatVecs(s[0], s[1], s[2], sample.c);
      const gAh = aggGreen1.forward(greenIn, 'tanh');
      const logitGreen = aggGreen2.forward(gAh, 'linear')[0];

      // Blue Latent Data Bus branch (only executed when openBlue at inference!)
      const rIn = [];
      const r1 = [];
      const h = [];
      for (let k = 0; k < 3; k += 1) {
        const m = new Float64Array(8);
        for (let j = 0; j < 3; j += 1) {
          if (j === k) continue;
          const gj = gates[j];
          for (let i = 0; i < 8; i += 1) m[i] += gj * mp[j][i];
        }
        const inp = concatVecs(z[k], m, sample.c);
        const hMid = ref1[k].forward(inp, 'tanh');
        const hk = ref2[k].forward(hMid, 'tanh');
        rIn.push(inp);
        r1.push(hMid);
        h.push(hk);
      }
      const gatedH = [new Float64Array(8), new Float64Array(8), new Float64Array(8)];
      for (let k = 0; k < 3; k += 1) {
        const gk = gates[k];
        for (let i = 0; i < 8; i += 1) gatedH[k][i] = gk * h[k][i];
      }
      const blueIn = concatVecs(gatedH[0], gatedH[1], gatedH[2], sample.c);
      const bAh = aggBlue1.forward(blueIn, 'tanh');
      const logitBlue = aggBlue2.forward(bAh, 'linear')[0];

      const logit = evalHard
        ? openBlue
          ? logitBlue
          : logitGreen
        : (1 - beta) * logitGreen + beta * logitBlue;

      const commBytesFP32 = openBlue ? 12 + 96 : 12 + 6;
      return {
        logit,
        commBytesFP32,
        openBlue,
        gates,
        beta,
        probeVecs: z,
        cache: {
          e1, z, d, mp, rtrIn, rh, gates, sh, beta,
          greenIn, gAh, logitGreen,
          rIn, r1, h, blueIn, bAh, logitBlue,
        },
      };
    },
    backward(sample, fwd) {
      const { loss, dLogit } = bceLossAndGrad(fwd.logit, sample.y);
      const c = fwd.cache;
      const dLogitGreen = dLogit * (1 - c.beta);
      const dLogitBlue = dLogit * c.beta;
      const gateSum = c.gates[0] + c.gates[1] + c.gates[2];
      const dBeta = dLogit * (c.logitBlue - c.logitGreen) + lambdaBw + lambdaGate * gateSum;

      const dGAh = aggGreen2.backward(c.gAh, null, new Float64Array([dLogitGreen]), 'linear');
      const dGreenIn = aggGreen1.backward(c.greenIn, c.gAh, dGAh, 'tanh');

      const dBAh = aggBlue2.backward(c.bAh, null, new Float64Array([dLogitBlue]), 'linear');
      const dBlueIn = aggBlue1.backward(c.blueIn, c.bAh, dBAh, 'tanh');

      const dGates = new Float64Array(3);
      for (let k = 0; k < 3; k += 1) dGates[k] = lambdaGate * c.beta; // gate sparsity active when Blue Bus used
      const dZ = [new Float64Array(8), new Float64Array(8), new Float64Array(8)];
      const dMp = [new Float64Array(8), new Float64Array(8), new Float64Array(8)];

      for (let k = 0; k < 3; k += 1) {
        const dGated = sliceCopy(dBlueIn, k * 8, 8);
        const dHk = new Float64Array(8);
        for (let i = 0; i < 8; i += 1) {
          dGates[k] += dGated[i] * c.h[k][i];
          dHk[i] = dGated[i] * c.gates[k];
        }
        const dR1 = ref2[k].backward(c.r1[k], c.h[k], dHk, 'tanh');
        const dRIn = ref1[k].backward(c.rIn[k], c.r1[k], dR1, 'tanh');
        for (let i = 0; i < 8; i += 1) dZ[k][i] += dRIn[i];
        for (let j = 0; j < 3; j += 1) {
          if (j === k) continue;
          const gj = c.gates[j];
          for (let i = 0; i < 8; i += 1) {
            const dm = dRIn[8 + i];
            dGates[j] += dm * c.mp[j][i];
            dMp[j][i] += dm * gj;
          }
        }
      }

      const dSh = sel2.backward(c.sh, new Float64Array([c.beta]), new Float64Array([dBeta]), 'sigmoid');
      const dRtrFromSel = sel1.backward(c.rtrIn, c.sh, dSh, 'tanh');
      const dRh = rtr2.backward(c.rh, c.gates, dGates, 'sigmoid');
      const dRtrFromRtr = rtr1.backward(c.rtrIn, c.rh, dRh, 'tanh');

      for (let k = 0; k < 3; k += 1) {
        const dDk = new Float64Array(2);
        for (let i = 0; i < 2; i += 1) {
          dDk[i] = dGreenIn[k * 2 + i] + dRtrFromSel[k * 2 + i] + dRtrFromRtr[k * 2 + i];
        }
        const dFromCtrl = ctrl[k].backward(c.z[k], c.d[k], dDk, 'tanh');
        const dFromMsg = msgP.backward(c.z[k], c.mp[k], dMp[k], 'tanh');
        for (let i = 0; i < 8; i += 1) dZ[k][i] += dFromCtrl[i] + dFromMsg[i];
        const dH1 = enc2[k].backward(c.e1[k], c.z[k], dZ[k], 'tanh');
        enc1[k].backward(sample.streams[k], c.e1[k], dH1, 'tanh');
      }
      return loss + lambdaBw * c.beta + lambdaGate * c.beta * (c.gates[0] + c.gates[1] + c.gates[2]);
    },
    avgFlopsPerSample: 2 * (3 * (6 * 16 + 16 * 8 + 8 * 2 + 8 * 8 + 20 * 12 + 12 * 8) + 10 * 16 + 16 * 3 + 10 * 12 + 12 + 10 * 16 + 16 + 28 * 16 + 16),
  };
}

function trainArch(model, data, { epochs = 18, batchSize = 32, lr = 8e-3, seed = 1001 } = {}) {
  const rng = createRng(seed);
  const t0 = process.hrtime.bigint();
  const epochLosses = [];
  const totalSteps = Math.ceil((epochs * data.length) / batchSize);
  let step = 0;

  for (let ep = 0; ep < epochs; ep += 1) {
    const order = rng.shuffle(data.map((_, i) => i));
    let sumLoss = 0;
    for (let s = 0; s < order.length; s += batchSize) {
      const e = Math.min(order.length, s + batchSize);
      const bSz = e - s;
      model.opt.zeroGrad();
      for (let i = s; i < e; i += 1) {
        const sample = data[order[i]];
        const fwd = model.forward(sample, { evalHard: false });
        sumLoss += model.backward(sample, fwd);
      }
      step += 1;
      const frac = Math.min(1, step / Math.max(1, totalSteps));
      const curLr = lr * (0.15 + 0.85 * 0.5 * (1 + Math.cos(Math.PI * frac)));
      model.opt.adamStep({ lr: curLr, invBatch: 1 / bSz, wd: 1e-4, clip: 5.0 });
    }
    epochLosses.push(Number((sumLoss / data.length).toFixed(4)));
  }
  return {
    trainWallMs: Number(hrMs(t0).toFixed(1)),
    initialLoss: epochLosses[0],
    finalLoss: epochLosses[epochLosses.length - 1],
    epochLosses,
  };
}

function evaluateTask(model, samples, jsonlOut = null) {
  let correct = 0;
  let commSum = 0;
  let blueOn = 0;
  let activeGateSum = 0;
  let inactiveGateSum = 0;
  let gateCount = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    const fwd = model.forward(s, { evalHard: true });
    const pred = fwd.logit >= 0 ? 1 : 0;
    const ok = pred === s.y ? 1 : 0;
    correct += ok;
    commSum += fwd.commBytesFP32;
    if (fwd.openBlue) blueOn += 1;

    if (fwd.gates && s.irrelevantIdx >= 0) {
      const irr = s.irrelevantIdx;
      let actSum = 0;
      for (let k = 0; k < 3; k += 1) {
        if (k !== irr) actSum += fwd.gates[k];
      }
      activeGateSum += actSum / 2;
      inactiveGateSum += fwd.gates[irr];
      gateCount += 1;
    }

    if (jsonlOut) {
      jsonlOut.push({
        arch: model.name,
        task: s.taskName,
        idx: i,
        correct: ok === 1,
        commBytesFP32: fwd.commBytesFP32,
        openBlue: fwd.openBlue,
        beta: Number(fwd.beta.toFixed(4)),
      });
    }
  }

  const n = samples.length;
  const accuracy = correct / n;
  return {
    n,
    accuracy: Number(accuracy.toFixed(4)),
    ci95: Number(ci95(accuracy, n).toFixed(4)),
    avgCommBytesFP32: Number((commSum / n).toFixed(1)),
    blueActivationRate: Number((blueOn / n).toFixed(4)),
    rsi: gateCount > 0 ? Number(((activeGateSum - inactiveGateSum) / gateCount).toFixed(4)) : null,
    meanActiveGate: gateCount > 0 ? Number((activeGateSum / gateCount).toFixed(4)) : null,
    meanInactiveGate: gateCount > 0 ? Number((inactiveGateSum / gateCount).toFixed(4)) : null,
  };
}

/** Closed-form ridge regression solve (A X = B) for linear concept probes. */
function solveLinear(A, B, n) {
  const aug = new Float64Array(n * (n + 1));
  const w = n + 1;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) aug[r * w + c] = A[r * n + c];
    aug[r * w + n] = B[r];
  }
  for (let col = 0; col < n; col += 1) {
    let piv = col;
    let mx = Math.abs(aug[col * w + col]);
    for (let r = col + 1; r < n; r += 1) {
      const v = Math.abs(aug[r * w + col]);
      if (v > mx) {
        mx = v;
        piv = r;
      }
    }
    if (piv !== col) {
      for (let c = col; c < w; c += 1) {
        const tmp = aug[col * w + c];
        aug[col * w + c] = aug[piv * w + c];
        aug[piv * w + c] = tmp;
      }
    }
    const pivVal = aug[col * w + col];
    if (Math.abs(pivVal) < 1e-12) continue;
    const inv = 1 / pivVal;
    for (let c = col; c < w; c += 1) aug[col * w + c] *= inv;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const f = aug[r * w + col];
      for (let c = col; c < w; c += 1) aug[r * w + c] -= f * aug[col * w + c];
    }
  }
  const x = new Float64Array(n);
  for (let r = 0; r < n; r += 1) x[r] = aug[r * w + n];
  return x;
}

/** Participation ratio effective rank of covariance matrix via Jacobi eigenvalues. */
function effectiveRank(vecs) {
  const d = vecs[0].length;
  const n = vecs.length;
  const mu = new Float64Array(d);
  for (const v of vecs) for (let i = 0; i < d; i += 1) mu[i] += v[i];
  for (let i = 0; i < d; i += 1) mu[i] /= n;

  const C = new Float64Array(d * d);
  for (const v of vecs) {
    for (let i = 0; i < d; i += 1) {
      const di = v[i] - mu[i];
      for (let j = i; j < d; j += 1) C[i * d + j] += di * (v[j] - mu[j]);
    }
  }
  for (let i = 0; i < d; i += 1) {
    for (let j = i; j < d; j += 1) {
      const val = C[i * d + j] / Math.max(1, n - 1);
      C[i * d + j] = val;
      C[j * d + i] = val;
    }
  }

  // Jacobi rotations for real symmetric covariance eigenvalues
  const maxSweeps = 40;
  for (let sweep = 0; sweep < maxSweeps; sweep += 1) {
    let maxOff = 0;
    for (let p = 0; p < d - 1; p += 1) {
      for (let q = p + 1; q < d; q += 1) {
        const apq = C[p * d + q];
        if (Math.abs(apq) <= 1e-10) continue;
        if (Math.abs(apq) > maxOff) maxOff = Math.abs(apq);
        const app = C[p * d + p];
        const aqq = C[q * d + q];
        const tau = (aqq - app) / (2 * apq);
        const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;
        C[p * d + p] = app - t * apq;
        C[q * d + q] = aqq + t * apq;
        C[p * d + q] = 0;
        C[q * d + p] = 0;
        for (let r = 0; r < d; r += 1) {
          if (r === p || r === q) continue;
          const arp = C[r * d + p];
          const arq = C[r * d + q];
          C[r * d + p] = c * arp - s * arq;
          C[p * d + r] = C[r * d + p];
          C[r * d + q] = s * arp + c * arq;
          C[q * d + r] = C[r * d + q];
        }
      }
    }
    if (maxOff < 1e-8) break;
  }

  let sumE = 0;
  let sumE2 = 0;
  for (let i = 0; i < d; i += 1) {
    const ev = Math.max(0, C[i * d + i]);
    sumE += ev;
    sumE2 += ev * ev;
  }
  return sumE2 > 1e-12 ? Number(((sumE * sumE) / sumE2).toFixed(2)) : 0;
}

function fitRidgeProbe(Xtr, ytr, Xte, yte, lambda = 1e-2) {
  const d = Xtr[0].length + 1; // + bias
  const A = new Float64Array(d * d);
  const B = new Float64Array(d);
  for (let i = 0; i < d; i += 1) A[i * d + i] = i === d - 1 ? 1e-6 : lambda;
  for (let idx = 0; idx < Xtr.length; idx += 1) {
    const x = Xtr[idx];
    const y = ytr[idx];
    for (let i = 0; i < d; i += 1) {
      const xi = i < d - 1 ? x[i] : 1;
      B[i] += xi * y;
      for (let j = 0; j < d; j += 1) {
        A[i * d + j] += xi * (j < d - 1 ? x[j] : 1);
      }
    }
  }
  const w = solveLinear(A, B, d);
  const preds = Xte.map((x) => {
    let s = w[d - 1];
    for (let i = 0; i < d - 1; i += 1) s += w[i] * x[i];
    return s;
  });
  return preds;
}

function computeConceptProbes(model, probeTrain, probeTest) {
  const trVecs = probeTrain.map((s) => model.forward(s, { evalHard: true }).probeVecs);
  const teVecs = probeTest.map((s) => model.forward(s, { evalHard: true }).probeVecs);

  const aAccs = [];
  const rR2s = [];
  const ranks = [];
  const numUnits = model.name === 'S0_solo_isoparam' ? 1 : 3;

  for (let k = 0; k < numUnits; k += 1) {
    const Xtr = trVecs.map((vs) => vs[k]);
    const Xte = teVecs.map((vs) => vs[k]);
    const aTr = probeTrain.map((s) => s.a[k]);
    const aTe = probeTest.map((s) => s.a[k]);
    const rTr = probeTrain.map((s) => s.r[k]);
    const rTe = probeTest.map((s) => s.r[k]);

    const aPred = fitRidgeProbe(Xtr, aTr, Xte, aTe, 1e-2);
    let ok = 0;
    for (let i = 0; i < aTe.length; i += 1) if ((aPred[i] >= 0 ? 1 : -1) === aTe[i]) ok += 1;
    aAccs.push(ok / aTe.length);

    const rPred = fitRidgeProbe(Xtr, rTr, Xte, rTe, 1e-2);
    const mu = mean(rTe);
    let ssRes = 0;
    let ssTot = 0;
    for (let i = 0; i < rTe.length; i += 1) {
      ssRes += (rTe[i] - rPred[i]) ** 2;
      ssTot += (rTe[i] - mu) ** 2;
    }
    rR2s.push(1 - ssRes / Math.max(1e-12, ssTot));
    ranks.push(effectiveRank(Xte));
  }

  return {
    probeDim: trVecs[0][0].length,
    coarseFactorAcc: Number(mean(aAccs).toFixed(4)),
    fineFactorR2: Number(mean(rR2s).toFixed(4)),
    effectiveRank: Number(mean(ranks).toFixed(2)),
  };
}

/** Finite-difference gradient check helper for unit tests. */
export function checkExp20Gradients(eps = 1e-5) {
  const mixers = buildStreamMixers(99);
  const rng = createRng(123);
  const sample = makeSample(2, rng, mixers);

  const models = [
    createSoloModel(1),
    createMidCouplingModel(2),
    createHighCouplingModel(3),
    createSelectiveThreeBusModel(4),
  ];

  const results = {};
  let overallMaxErr = 0;
  for (const m of models) {
    m.opt.zeroGrad();
    const fwd = m.forward(sample, { evalHard: false });
    m.backward(sample, fwd);

    // Check first parameter of first, middle, and last layer
    const idxs = [0, Math.floor(m.opt.layers.length / 2), m.opt.layers.length - 1];
    let maxErr = 0;
    for (const li of idxs) {
      const layer = m.opt.layers[li];
      const ana = layer.gW[0];
      const orig = layer.W[0];
      const evalLoss = () => {
        const f = m.forward(sample, { evalHard: false });
        const { loss } = bceLossAndGrad(f.logit, sample.y);
        if (m.name === 'C3_high_coupling') {
          return loss + 0.015 * (f.gates[0] + f.gates[1] + f.gates[2]);
        }
        if (m.name === 'C4_selective_three_bus') {
          return loss + 0.045 * f.beta + 0.015 * f.beta * (f.gates[0] + f.gates[1] + f.gates[2]);
        }
        return loss;
      };
      layer.W[0] = orig + eps;
      const lp = evalLoss();
      layer.W[0] = orig - eps;
      const lm = evalLoss();
      layer.W[0] = orig;
      const num = (lp - lm) / (2 * eps);
      const err = Math.abs(num - ana);
      if (err > maxErr) maxErr = err;
    }
    if (maxErr > overallMaxErr) overallMaxErr = maxErr;
    results[m.name] = Number(maxErr.toExponential(3));
  }
  return { maxAbsErr: overallMaxErr, perModel: results };
}

export function runExp20({
  trainPerTask = 900,
  testPerTask = 300,
  probeTrainCount = 240,
  transferTrainCount = 60,
  epochs = 22,
  transferEpochs = 40,
  batchSize = 32,
  lr = 8e-3,
  oodCorruptSigma = 4.0,
  seed = 202620,
  writeLogs = true,
} = {}) {
  const t0 = process.hrtime.bigint();
  const ds = buildDatasets({
    trainPerTask,
    testPerTask,
    probeTrainCount,
    transferTrainCount,
    oodCorruptSigma,
    seed,
  });

  const builders = [
    () => createSoloModel(seed + 1),
    () => createLowCouplingModel(seed + 2),
    () => createMidCouplingModel(seed + 3),
    () => createHighCouplingModel(seed + 4),
    () => createSelectiveThreeBusModel(seed + 5),
  ];

  const jsonlRows = [];
  const architectures = {};

  for (const build of builders) {
    const model = build();
    const trainStats = trainArch(model, ds.trainBase, {
      epochs,
      batchSize,
      lr,
      seed: seed + 50,
    });

    const probe = computeConceptProbes(
      model,
      ds.probeTrain,
      ds.tests.T3_conditional_routing,
    );

    const taskResults = {};
    for (const tName of ['T1_symbolic_consensus', 'T2_latent_sum', 'T3_conditional_routing', 'T5_ood_corrupt']) {
      taskResults[tName] = evaluateTask(model, ds.tests[tName], jsonlRows);
    }

    // T4 frozen-unit few-shot structural transfer
    model.freezeForTransfer();
    const transferStats = trainArch(model, ds.transferTrain, {
      epochs: transferEpochs,
      batchSize: 16,
      lr: lr * 1.2,
      seed: seed + 99,
    });
    taskResults.T4_transfer_novel = evaluateTask(model, ds.tests.T4_transfer_novel, jsonlRows);

    const t123Acc = mean([
      taskResults.T1_symbolic_consensus.accuracy,
      taskResults.T2_latent_sum.accuracy,
      taskResults.T3_conditional_routing.accuracy,
    ]);
    const t123Comm = mean([
      taskResults.T1_symbolic_consensus.avgCommBytesFP32,
      taskResults.T2_latent_sum.avgCommBytesFP32,
      taskResults.T3_conditional_routing.avgCommBytesFP32,
    ]);
    const oodRetention =
      taskResults.T3_conditional_routing.accuracy > 0
        ? taskResults.T5_ood_corrupt.accuracy / taskResults.T3_conditional_routing.accuracy
        : 0;

    architectures[model.name] = {
      name: model.name,
      label: model.label,
      paramCount: model.opt.paramCount(),
      avgFlopsPerSample: model.avgFlopsPerSample,
      trainStats,
      transferStats: {
        trainWallMs: transferStats.trainWallMs,
        initialLoss: transferStats.initialLoss,
        finalLoss: transferStats.finalLoss,
      },
      emergentConcepts: probe,
      tasks: taskResults,
      summary: {
        avgT123Accuracy: Number(t123Acc.toFixed(4)),
        avgT123CommBytesFP32: Number(t123Comm.toFixed(1)),
        t4TransferAccuracy: taskResults.T4_transfer_novel.accuracy,
        t5OodAccuracy: taskResults.T5_ood_corrupt.accuracy,
        oodRetentionRatio: Number(oodRetention.toFixed(4)),
        t3Rsi: taskResults.T3_conditional_routing.rsi,
      },
    };
  }

  const s0 = architectures.S0_solo_isoparam;
  const c1 = architectures.C1_low_coupling;
  const c2 = architectures.C2_mid_coupling;
  const c3 = architectures.C3_high_coupling;
  const c4 = architectures.C4_selective_three_bus;

  const commSaveVsC3Pct = Number(
    ((1 - c4.summary.avgT123CommBytesFP32 / Math.max(1, c3.summary.avgT123CommBytesFP32)) * 100).toFixed(1),
  );

  const keyVerdicts = {
    isoParamCheck: s0.paramCount >= c4.paramCount && s0.paramCount >= c3.paramCount,
    latentVsSymbolicGainOnT2_pp: Number(
      ((c3.tasks.T2_latent_sum.accuracy - c1.tasks.T2_latent_sum.accuracy) * 100).toFixed(1),
    ),
    c4BlueRateOnT1: c4.tasks.T1_symbolic_consensus.blueActivationRate,
    c4BlueRateOnT2: c4.tasks.T2_latent_sum.blueActivationRate,
    c4BlueRateOnT3: c4.tasks.T3_conditional_routing.blueActivationRate,
    c4CommSavingVsC3Pct: commSaveVsC3Pct,
    c3VsS0OnT4Transfer_pp: Number(
      ((c3.summary.t4TransferAccuracy - s0.summary.t4TransferAccuracy) * 100).toFixed(1),
    ),
    c4VsS0OnT4Transfer_pp: Number(
      ((c4.summary.t4TransferAccuracy - s0.summary.t4TransferAccuracy) * 100).toFixed(1),
    ),
    c3VsS0OnT5Ood_pp: Number(
      ((c3.summary.t5OodAccuracy - s0.summary.t5OodAccuracy) * 100).toFixed(1),
    ),
    c4VsS0OnT5Ood_pp: Number(
      ((c4.summary.t5OodAccuracy - s0.summary.t5OodAccuracy) * 100).toFixed(1),
    ),
    c3VsC2OnT5Ood_pp: Number(
      ((c3.summary.t5OodAccuracy - c2.summary.t5OodAccuracy) * 100).toFixed(1),
    ),
  };

  const summary = {
    experiment: 'exp20_cognitive_boundary',
    timestamp: new Date().toISOString(),
    runtime: `Node.js ${process.version}`,
    zeroLiveLlmCalls: true,
    dataset: {
      trainPerTask,
      testPerTask,
      probeTrainCount,
      transferTrainCount,
      oodCorruptSigma,
      chanceAccuracy: 0.5,
      seed,
    },
    architectures,
    keyVerdicts,
    totalWallMs: Number(hrMs(t0).toFixed(1)),
  };

  if (writeLogs) {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(LOGS_DIR, 'exp20_cognitive_boundary.jsonl'),
      `${jsonlRows.map((r) => JSON.stringify(r)).join('\n')}\n`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(LOGS_DIR, 'exp20_cognitive_boundary_summary.json'),
      JSON.stringify(summary, null, 2),
      'utf8',
    );
  }
  return summary;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const gc = checkExp20Gradients();
  console.log(`Gradient check maxAbsErr: ${gc.maxAbsErr.toExponential(3)}`, gc.perModel);
  const s = runExp20();
  console.log(`=== Experiment 20: Cognitive Unit Boundaries & Three-Bus (${s.totalWallMs} ms) ===`);
  for (const arch of Object.values(s.architectures)) {
    const t = arch.tasks;
    console.log(
      `${arch.name.padEnd(23)} p=${String(arch.paramCount).padStart(4)} | T1=${(t.T1_symbolic_consensus.accuracy * 100).toFixed(1)}% T2=${(t.T2_latent_sum.accuracy * 100).toFixed(1)}% T3=${(t.T3_conditional_routing.accuracy * 100).toFixed(1)}% | T4=${(t.T4_transfer_novel.accuracy * 100).toFixed(1)}% T5=${(t.T5_ood_corrupt.accuracy * 100).toFixed(1)}% | Comm=${arch.summary.avgT123CommBytesFP32}B | RSI=${t.T3_conditional_routing.rsi} | Probe(a=${(arch.emergentConcepts.coarseFactorAcc * 100).toFixed(1)}%, rR2=${arch.emergentConcepts.fineFactorR2}, rank=${arch.emergentConcepts.effectiveRank})`,
    );
  }
  console.log('');
  console.log('C4 Blue-Bus activation:', {
    T1: s.keyVerdicts.c4BlueRateOnT1,
    T2: s.keyVerdicts.c4BlueRateOnT2,
    T3: s.keyVerdicts.c4BlueRateOnT3,
    commSavingVsC3Pct: s.keyVerdicts.c4CommSavingVsC3Pct,
  });
  console.log('Key verdicts:', s.keyVerdicts);
}
