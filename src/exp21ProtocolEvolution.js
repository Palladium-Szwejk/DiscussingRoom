/**
 * Experiment 21: Self-Evolving Communication Protocol Above Frozen Cognitive Units
 *
 * Strictly freezes 3 independently unsupervised-pretrained base cognitive units
 * (autoencoders U1, U2, U3) and trains ONLY the neural organizational tissue above
 * them via GRPO reinforcement learning + co-evolving adapters:
 *   - Learned compression adapters (Enc_sym_k: 8->2 discrete STE, Enc_lat_k: 8->4 continuous)
 *   - Shared 2D control descriptors (ctrl_k = tanh(Enc_sym_k_pre))
 *   - GRPO protocol controller π_θ choosing among 5 actions with ZERO human regime labels:
 *       0: A0_ISOLATE     ( 0 B) — local U1 only
 *       1: A1_GREEN_SYM   ( 6 B) — 2-bit discrete symbols from all 3 units
 *       2: A2_ROUTE_U2    (16 B) — directed 4D continuous code from U2
 *       3: A3_ROUTE_U3    (16 B) — directed 4D continuous code from U3
 *       4: A4_FULL_LATENT (32 B) — full 4D continuous codes from U2 & U3
 *
 * 4-class multi-regime task (chance = 25.0%, cheat-proof for 1-bit Round-2 verifier):
 *   - R1_isolate_local       : local U1 bits only             (optimal: A0, 0 B)
 *   - R2_symbolic_blackboard : 3-unit coarse bit majority     (optimal: A1, 6 B)
 *   - R3_directed_latent     : b10 selects U2 vs U3 fine rule (optimal: A2/A3, 16 B)
 *   - R4_feedback_rewire     : 50% easy (R1-solvable by A1) / 50% hard (needs R2 rewire to A4)
 *
 * Usage:
 *   node src/exp21ProtocolEvolution.js
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(ROOT, 'logs');

const STREAM_DIM = 6;
const HIDDEN_DIM = 8;
const SYM_DIM = 2;
const LAT_DIM = 4;
const NUM_REGIMES = 4;
const NUM_CLASSES = 4;
const NUM_ACTIONS = 5;

export const ACTION_NAMES = [
  'A0_ISOLATE',
  'A1_GREEN_SYM',
  'A2_ROUTE_U2',
  'A3_ROUTE_U3',
  'A4_FULL_LATENT',
];

export const ACTION_BYTES = [0, 6, 16, 16, 32];

export const REGIME_NAMES = [
  'R1_isolate_local',
  'R2_symbolic_blackboard',
  'R3_directed_latent',
  'R4_feedback_rewire',
];

function gaussian(rng) {
  const u1 = Math.max(1e-12, rng.next());
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function hrMs(startNs) {
  return Number(process.hrtime.bigint() - startNs) / 1e6;
}

function softmax(logits) {
  let mx = -Infinity;
  for (let i = 0; i < logits.length; i += 1) if (logits[i] > mx) mx = logits[i];
  const out = new Float64Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i += 1) {
    const e = Math.exp(logits[i] - mx);
    out[i] = e;
    sum += e;
  }
  const inv = 1 / sum;
  for (let i = 0; i < logits.length; i += 1) out[i] *= inv;
  return out;
}

function argmax(arr) {
  let bi = 0;
  let bv = arr[0];
  for (let i = 1; i < arr.length; i += 1) {
    if (arr[i] > bv) {
      bv = arr[i];
      bi = i;
    }
  }
  return bi;
}

function sampleCategorical(probs, rng) {
  const r = rng.next();
  let acc = 0;
  for (let i = 0; i < probs.length; i += 1) {
    acc += probs[i];
    if (r <= acc) return i;
  }
  return probs.length - 1;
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
      out[o] = act === 'tanh' ? Math.tanh(s) : s;
    }
    return out;
  }

  backward(x, y, dy, act = 'linear') {
    const { W, gW, gb, inDim, outDim } = this;
    const dx = new Float64Array(inDim);
    for (let o = 0; o < outDim; o += 1) {
      const dz = act === 'tanh' ? dy[o] * (1 - y[o] * y[o]) : dy[o];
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

function makeOptimizer(layers) {
  let step = 0;
  return {
    layers,
    zeroGrad: () => layers.forEach((l) => l.zeroGrad()),
    adamStep({ lr = 5e-3, invBatch = 1, beta1 = 0.9, beta2 = 0.999, eps = 1e-8, wd = 1e-4, clip = 5.0 } = {}) {
      let ns = 0;
      for (const l of layers) {
        if (l.frozen) continue;
        for (let i = 0; i < l.gW.length; i += 1) ns += (l.gW[i] * invBatch) ** 2;
        for (let i = 0; i < l.gb.length; i += 1) ns += (l.gb[i] * invBatch) ** 2;
      }
      const norm = Math.sqrt(ns);
      const mult = invBatch * (clip > 0 && norm > clip ? clip / norm : 1);
      step += 1;
      const bc1 = 1 - Math.pow(beta1, step);
      const bc2 = 1 - Math.pow(beta2, step);
      for (const l of layers) {
        if (l.frozen) continue;
        for (let i = 0; i < l.W.length; i += 1) {
          const g = l.gW[i] * mult;
          l.mW[i] = beta1 * l.mW[i] + (1 - beta1) * g;
          l.vW[i] = beta2 * l.vW[i] + (1 - beta2) * g * g;
          l.W[i] *= 1 - lr * wd;
          l.W[i] -= (lr * (l.mW[i] / bc1)) / (Math.sqrt(l.vW[i] / bc2) + eps);
        }
        for (let i = 0; i < l.b.length; i += 1) {
          const g = l.gb[i] * mult;
          l.mB[i] = beta1 * l.mB[i] + (1 - beta1) * g;
          l.vB[i] = beta2 * l.vB[i] + (1 - beta2) * g * g;
          l.b[i] -= (lr * (l.mB[i] / bc1)) / (Math.sqrt(l.vB[i] / bc2) + eps);
        }
      }
    },
  };
}

function checksumLayers(layers) {
  let hash = 0;
  for (const l of layers) {
    for (let i = 0; i < l.W.length; i += 1) hash += l.W[i] * (i + 1.37);
    for (let i = 0; i < l.b.length; i += 1) hash += l.b[i] * (i + 0.71);
  }
  return hash.toFixed(10);
}

function makeEpisode(regimeIdx, rng, mixers) {
  const b0 = [];
  const b1 = [];
  const r = [];
  const streams = [];
  for (let k = 0; k < 3; k += 1) {
    const k0 = rng.chance(0.5) ? 1 : -1;
    const k1 = rng.chance(0.5) ? 1 : -1;
    const rk = rng.next() * 2 - 1;
    b0.push(k0);
    b1.push(k1);
    r.push(rk);

    const latent = new Float64Array(STREAM_DIM);
    latent[0] = k0 * 1.1;
    latent[1] = k1 * 1.1;
    latent[2] = rk * 1.1;
    for (let j = 3; j < STREAM_DIM; j += 1) latent[j] = gaussian(rng) * 0.2;

    const xk = new Float64Array(STREAM_DIM);
    const Q = mixers[k];
    for (let i = 0; i < STREAM_DIM; i += 1) {
      let s = 0;
      for (let j = 0; j < STREAM_DIM; j += 1) s += Q[i * STREAM_DIM + j] * latent[j];
      xk[i] = s;
    }
    streams.push(xk);
  }

  let y = 0;
  let isHardR4 = false;
  let targetPartner = -1; // for R3: 1 -> U2, 2 -> U3

  if (regimeIdx === 0) {
    // R1_isolate_local
    y = ((b1[0] > 0 ? 1 : 0) << 1) | (b0[0] > 0 ? 1 : 0);
  } else if (regimeIdx === 1) {
    // R2_symbolic_blackboard
    const bit0 = b0[0] + b0[1] + b0[2] > 0 ? 1 : 0;
    const bit1 = b1[0] + b1[1] + b1[2] > 0 ? 1 : 0;
    y = (bit1 << 1) | bit0;
  } else if (regimeIdx === 2) {
    // R3_directed_latent: b0[0] selects U2 vs U3
    targetPartner = b0[0] > 0 ? 1 : 2;
    const p = targetPartner;
    const bit0 = r[0] + r[p] > 0 ? 1 : 0;
    const bit1 = r[0] - r[p] > 0 ? 1 : 0;
    y = (bit1 << 1) | bit0;
  } else {
    // R4_feedback_rewire: unified continuous-override rule observable via r_k
    // (energy > 1.5 ~50% of uniform r_k in [-1, 1]), invisible to 2-bit ctrl_k in Round 1
    const energy = Math.abs(r[0]) + Math.abs(r[1]) + Math.abs(r[2]);
    isHardR4 = energy > 1.5;
    if (!isHardR4) {
      const bit0 = b0[0] + b0[1] + b0[2] > 0 ? 1 : 0;
      const bit1 = b1[0] + b1[1] + b1[2] > 0 ? 1 : 0;
      y = (bit1 << 1) | bit0;
    } else {
      const bit0 = r[0] + r[1] + r[2] > 0 ? 1 : 0;
      const bit1 = r[0] - r[1] + r[2] > 0 ? 1 : 0;
      y = (bit1 << 1) | bit0;
    }
  }

  const c = new Float64Array(NUM_REGIMES);
  c[regimeIdx] = 1;
  return { regimeIdx, regimeName: REGIME_NAMES[regimeIdx], streams, c, b0, b1, r, y, isHardR4, targetPartner };
}

/** Phase 0: Pretrain 3 independent local autoencoders and permanently freeze them. */
function pretrainAndFreezeBaseUnits({ mixers, pretrainCount = 600, epochs = 20, seed = 202621 }) {
  const rng = createRng(seed + 10);
  const units = [];
  const mseSummary = [];

  for (let k = 0; k < 3; k += 1) {
    const uRng = createRng(seed + 100 + k * 17);
    const enc1 = new Dense(STREAM_DIM, 16, uRng);
    const enc2 = new Dense(16, HIDDEN_DIM, uRng);
    const dec = new Dense(HIDDEN_DIM, STREAM_DIM, uRng);
    const opt = makeOptimizer([enc1, enc2, dec]);

    // Unlabeled local stream samples
    const data = [];
    for (let i = 0; i < pretrainCount; i += 1) {
      const ep = makeEpisode(i % NUM_REGIMES, rng, mixers);
      data.push(ep.streams[k]);
    }

    let lastMse = 0;
    for (let e = 0; e < epochs; e += 1) {
      const order = uRng.shuffle(data.map((_, i) => i));
      let mseSum = 0;
      const bs = 20;
      for (let s = 0; s < order.length; s += bs) {
        const end = Math.min(order.length, s + bs);
        opt.zeroGrad();
        for (let i = s; i < end; i += 1) {
          const x = data[order[i]];
          const h1 = enc1.forward(x, 'tanh');
          const h2 = enc2.forward(h1, 'tanh');
          const xHat = dec.forward(h2, 'linear');
          const dy = new Float64Array(STREAM_DIM);
          for (let j = 0; j < STREAM_DIM; j += 1) {
            const diff = xHat[j] - x[j];
            mseSum += diff * diff;
            dy[j] = (2 * diff) / STREAM_DIM;
          }
          const dh2 = dec.backward(h2, xHat, dy, 'linear');
          const dh1 = enc2.backward(h1, h2, dh2, 'tanh');
          enc1.backward(x, h1, dh1, 'tanh');
        }
        opt.adamStep({ lr: 1e-2, invBatch: 1 / (end - s), wd: 1e-5 });
      }
      lastMse = mseSum / (data.length * STREAM_DIM);
    }

    // Strictly freeze base unit encoder
    enc1.frozen = true;
    enc2.frozen = true;
    units.push({
      enc1,
      enc2,
      encode(x) {
        return enc2.forward(enc1.forward(x, 'tanh'), 'tanh');
      },
    });
    mseSummary.push(Number(lastMse.toFixed(5)));
  }

  const frozenLayers = units.flatMap((u) => [u.enc1, u.enc2]);
  return { units, frozenLayers, mseSummary, checksum: checksumLayers(frozenLayers) };
}

function createOrgTissue(seed) {
  const rng = createRng(seed);
  const encSym = [
    new Dense(HIDDEN_DIM, SYM_DIM, rng),
    new Dense(HIDDEN_DIM, SYM_DIM, rng),
    new Dense(HIDDEN_DIM, SYM_DIM, rng),
  ];
  const encLat = [
    new Dense(HIDDEN_DIM, LAT_DIM, rng),
    new Dense(HIDDEN_DIM, LAT_DIM, rng),
    new Dense(HIDDEN_DIM, LAT_DIM, rng),
  ];
  // 2-layer Solver head: 28 -> 56 (tanh) -> 32 (tanh) -> 4 (softmax)
  const sol1 = new Dense(28, 56, rng);
  const sol2 = new Dense(56, 32, rng);
  const sol3 = new Dense(32, NUM_CLASSES, rng);
  const adapterOpt = makeOptimizer([...encSym, ...encLat, sol1, sol2, sol3]);

  // GRPO policy input: c(4), ctrl1(2), ctrl2(2), ctrl3(2), prev_action_oh(5), fb(1), round(1) = 17
  const pol1 = new Dense(17, 24, rng);
  const pol2 = new Dense(24, NUM_ACTIONS, rng);
  const policyOpt = makeOptimizer([pol1, pol2]);

  function computeUnitStates(units, ep, hardSym = true) {
    const h = [];
    const symPre = [];
    const sym = [];
    const lat = [];
    for (let k = 0; k < 3; k += 1) {
      const hk = units[k].encode(ep.streams[k]);
      const sp = encSym[k].forward(hk, 'tanh');
      const sk = new Float64Array(SYM_DIM);
      for (let i = 0; i < SYM_DIM; i += 1) sk[i] = hardSym ? (sp[i] >= 0 ? 1 : -1) : sp[i];
      const lk = encLat[k].forward(hk, 'tanh');
      h.push(hk);
      symPre.push(sp);
      sym.push(sk);
      lat.push(lk);
    }
    return { h, symPre, sym, lat };
  }

  function buildSolverInput(uState, ep, action, round) {
    const inp = new Float64Array(28);
    // Strict physical masking matching action bytes!
    const mSym23 = action === 1 ? 1 : 0; // only A1_GREEN_SYM passes U2/U3 2-bit symbols
    const mLat2 = action === 2 || action === 4 ? 1 : 0; // A2_ROUTE_U2 or A4_FULL_LATENT
    const mLat3 = action === 3 || action === 4 ? 1 : 0; // A3_ROUTE_U3 or A4_FULL_LATENT

    inp.set(uState.sym[0], 0);
    if (mSym23) {
      inp.set(uState.sym[1], 2);
      inp.set(uState.sym[2], 4);
    }
    inp.set(uState.lat[0], 6);
    if (mLat2) inp.set(uState.lat[1], 10);
    if (mLat3) inp.set(uState.lat[2], 14);
    inp[18 + action] = 1;
    inp.set(ep.c, 23);
    inp[27] = round;
    return { inp, mSym23, mLat2, mLat3 };
  }

  function forwardSolver(uState, ep, action, round) {
    const { inp, mSym23, mLat2, mLat3 } = buildSolverInput(uState, ep, action, round);
    const sh1 = sol1.forward(inp, 'tanh');
    const sh2 = sol2.forward(sh1, 'tanh');
    const logits = sol3.forward(sh2, 'linear');
    const probs = softmax(logits);
    return { probs, pred: argmax(probs), cache: { inp, sh1, sh2, mSym23, mLat2, mLat3 } };
  }

  function backwardSolver(uState, solOut, yTarget, scale = 1.0) {
    const dLogit = new Float64Array(NUM_CLASSES);
    for (let i = 0; i < NUM_CLASSES; i += 1) {
      dLogit[i] = (solOut.probs[i] - (i === yTarget ? 1 : 0)) * scale;
    }
    const dSh2 = sol3.backward(solOut.cache.sh2, null, dLogit, 'linear');
    const dSh1 = sol2.backward(solOut.cache.sh1, solOut.cache.sh2, dSh2, 'tanh');
    const dInp = sol1.backward(solOut.cache.inp, solOut.cache.sh1, dSh1, 'tanh');

    // Backprop through learned adapters (frozen base units NEVER touched!)
    encSym[0].backward(uState.h[0], uState.symPre[0], dInp.subarray(0, 2), 'tanh');
    if (solOut.cache.mSym23) {
      encSym[1].backward(uState.h[1], uState.symPre[1], dInp.subarray(2, 4), 'tanh');
      encSym[2].backward(uState.h[2], uState.symPre[2], dInp.subarray(4, 6), 'tanh');
    }
    encLat[0].backward(uState.h[0], uState.lat[0], dInp.subarray(6, 10), 'tanh');
    if (solOut.cache.mLat2) {
      encLat[1].backward(uState.h[1], uState.lat[1], dInp.subarray(10, 14), 'tanh');
    }
    if (solOut.cache.mLat3) {
      encLat[2].backward(uState.h[2], uState.lat[2], dInp.subarray(14, 18), 'tanh');
    }
    return -Math.log(Math.max(1e-12, solOut.probs[yTarget]));
  }

  function buildPolicyInput(ep, uState, prevAction, fb, round) {
    const s = new Float64Array(17);
    s.set(ep.c, 0);
    // Shared compact 2D control descriptors (zero label leakage; exposed via Enc_sym_k)
    s.set(uState.symPre[0], 4);
    s.set(uState.symPre[1], 6);
    s.set(uState.symPre[2], 8);
    if (prevAction >= 0) s[10 + prevAction] = 1;
    s[15] = fb;
    s[16] = round;
    return s;
  }

  function forwardPolicy(s) {
    const ph = pol1.forward(s, 'tanh');
    const logits = pol2.forward(ph, 'linear');
    const probs = softmax(logits);
    return { probs, cache: { s, ph } };
  }

  function backwardPolicy(polOut, action, adv, betaEnt = 0.015) {
    const { probs, cache } = polOut;
    let entropy = 0;
    for (let i = 0; i < NUM_ACTIONS; i += 1) {
      if (probs[i] > 1e-12) entropy -= probs[i] * Math.log(probs[i]);
    }
    // We minimize -adv * log pi(a|s) - betaEnt * H(pi)
    const dLogit = new Float64Array(NUM_ACTIONS);
    for (let i = 0; i < NUM_ACTIONS; i += 1) {
      const gradNll = probs[i] - (i === action ? 1 : 0);
      const logP = Math.log(Math.max(1e-12, probs[i]));
      const gradNegEnt = probs[i] * (logP + entropy); // d(-H)/dLogit_i
      dLogit[i] = adv * gradNll + betaEnt * gradNegEnt;
    }
    const dPh = pol2.backward(cache.ph, null, dLogit, 'linear');
    pol1.backward(cache.s, cache.ph, dPh, 'tanh');
  }

  return {
    encSym,
    encLat,
    sol1,
    sol2,
    sol3,
    pol1,
    pol2,
    adapterOpt,
    policyOpt,
    computeUnitStates,
    forwardSolver,
    backwardSolver,
    buildPolicyInput,
    forwardPolicy,
    backwardPolicy,
  };
}

/** Closed-form ridge regression probe (mirrors Exp 20). */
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
    const pv = aug[col * w + col];
    if (Math.abs(pv) < 1e-12) continue;
    const inv = 1 / pv;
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

function fitProbe(Xtr, ytr, Xte, lambda = 1e-2) {
  const d = Xtr[0].length + 1;
  const A = new Float64Array(d * d);
  const B = new Float64Array(d);
  for (let i = 0; i < d; i += 1) A[i * d + i] = i === d - 1 ? 1e-6 : lambda;
  for (let idx = 0; idx < Xtr.length; idx += 1) {
    const x = Xtr[idx];
    const y = ytr[idx];
    for (let i = 0; i < d; i += 1) {
      const xi = i < d - 1 ? x[i] : 1;
      B[i] += xi * y;
      for (let j = 0; j < d; j += 1) A[i * d + j] += xi * (j < d - 1 ? x[j] : 1);
    }
  }
  const w = solveLinear(A, B, d);
  return Xte.map((x) => {
    let s = w[d - 1];
    for (let i = 0; i < d - 1; i += 1) s += w[i] * x[i];
    return s;
  });
}

function calcR2(yTrue, yPred) {
  const mu = mean(yTrue);
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < yTrue.length; i += 1) {
    ssRes += (yTrue[i] - yPred[i]) ** 2;
    ssTot += (yTrue[i] - mu) ** 2;
  }
  return 1 - ssRes / Math.max(1e-12, ssTot);
}

function evaluateProtocol({ name, units, tissue, testByRegime, mode, fixedAction = -1, lambdaBw = 0.26, lambdaR2 = 0.05 }) {
  const perRegime = {};
  let allCorrect = 0;
  let allBytes = 0;
  let allReward = 0;
  let allCount = 0;

  let r3DirectedHits = 0;
  let r3Total = 0;
  let r4EasyTotal = 0;
  let r4EasyR1Stop = 0;
  let r4HardTotal = 0;
  let r4HardR2Rewire = 0;
  let r4HardR2LatentRewire = 0;
  let r4HardR2Count = 0;
  let r4HardR1Correct = 0;
  let r4HardFinalCorrect = 0;
  const r4Round2Counts = new Array(NUM_ACTIONS).fill(0);

  const actionDistByRegime = {};

  for (const rName of REGIME_NAMES) {
    const eps = testByRegime[rName];
    let ok = 0;
    let bytesSum = 0;
    let rewSum = 0;
    let r2Sum = 0;
    const actCounts = new Array(NUM_ACTIONS).fill(0);

    for (const ep of eps) {
      const uState = tissue.computeUnitStates(units, ep, true);
      let a1 = 0;
      let usedR2 = false;
      let totalBytes = 0;
      let finalPred = 0;

      if (mode === 'fixed') {
        a1 = fixedAction;
        actCounts[a1] += 1;
        totalBytes = ACTION_BYTES[a1];
        finalPred = tissue.forwardSolver(uState, ep, a1, 0).pred;
      } else {
        const s1 = tissue.buildPolicyInput(ep, uState, -1, 0, 0);
        a1 = argmax(tissue.forwardPolicy(s1).probs);
        actCounts[a1] += 1;
        const sol1 = tissue.forwardSolver(uState, ep, a1, 0);
        totalBytes = ACTION_BYTES[a1];
        finalPred = sol1.pred;

        if (ep.regimeIdx === 2) {
          r3Total += 1;
          if ((ep.targetPartner === 1 && a1 === 2) || (ep.targetPartner === 2 && a1 === 3)) {
            r3DirectedHits += 1;
          }
        }

        if (ep.regimeIdx === 3) {
          const ok1 = sol1.pred === ep.y;
          if (!ep.isHardR4) {
            r4EasyTotal += 1;
            if (ok1) r4EasyR1Stop += 1;
          } else {
            r4HardTotal += 1;
            if (ok1) r4HardR1Correct += 1;
          }
          if (!ok1) {
            usedR2 = true;
            const s2 = tissue.buildPolicyInput(ep, uState, a1, 1, 1);
            const a2 = argmax(tissue.forwardPolicy(s2).probs);
            r4Round2Counts[a2] += 1;
            totalBytes += ACTION_BYTES[a2];
            const sol2 = tissue.forwardSolver(uState, ep, a2, 1);
            finalPred = sol2.pred;
            if (ep.isHardR4) {
              r4HardR2Count += 1;
              if (a2 === 4) r4HardR2Rewire += 1;
              if (a2 >= 2) r4HardR2LatentRewire += 1;
            }
          }
          if (ep.isHardR4 && finalPred === ep.y) r4HardFinalCorrect += 1;
        }
      }

      const correct = finalPred === ep.y ? 1 : 0;
      const rew = correct - lambdaBw * (totalBytes / 32) - lambdaR2 * (usedR2 ? 1 : 0);
      ok += correct;
      bytesSum += totalBytes;
      rewSum += rew;
      r2Sum += usedR2 ? 1 : 0;
    }

    const n = eps.length;
    perRegime[rName] = {
      n,
      accuracy: Number((ok / n).toFixed(4)),
      avgBytes: Number((bytesSum / n).toFixed(2)),
      avgReward: Number((rewSum / n).toFixed(4)),
      round2Rate: Number((r2Sum / n).toFixed(4)),
    };
    actionDistByRegime[rName] = actCounts.map((c) => Number((c / n).toFixed(3)));
    allCorrect += ok;
    allBytes += bytesSum;
    allReward += rewSum;
    allCount += n;
  }

  return {
    name,
    overallAccuracy: Number((allCorrect / allCount).toFixed(4)),
    overallAvgBytes: Number((allBytes / allCount).toFixed(2)),
    overallAvgReward: Number((allReward / allCount).toFixed(4)),
    perRegime,
    actionDistByRegime,
    emergentMetrics:
      mode === 'rl'
        ? {
            r1IsolateRate: actionDistByRegime.R1_isolate_local[0],
            r2GreenSymRate: actionDistByRegime.R2_symbolic_blackboard[1],
            r3DirectedRoutingAcc: Number((r3DirectedHits / Math.max(1, r3Total)).toFixed(4)),
            r4EasyEarlyStopRate: Number((r4EasyR1Stop / Math.max(1, r4EasyTotal)).toFixed(4)),
            r4HardR2LatentRewireRate: Number((r4HardR2LatentRewire / Math.max(1, r4HardR2Count)).toFixed(4)),
            r4HardR2FullRewireRate: Number((r4HardR2Rewire / Math.max(1, r4HardR2Count)).toFixed(4)),
            r4Round2ActionDist: (() => {
              const tot = r4Round2Counts.reduce((a, b) => a + b, 0);
              return r4Round2Counts.map((c) => Number((c / Math.max(1, tot)).toFixed(3)));
            })(),
            r4HardR1Acc: Number((r4HardR1Correct / Math.max(1, r4HardTotal)).toFixed(4)),
            r4HardFinalAcc: Number((r4HardFinalCorrect / Math.max(1, r4HardTotal)).toFixed(4)),
            r4HardRescueGain_pp: Number(
              (((r4HardFinalCorrect - r4HardR1Correct) / Math.max(1, r4HardTotal)) * 100).toFixed(1),
            ),
          }
        : null,
  };
}

export function runExp21({
  pretrainCount = 600,
  pretrainEpochs = 22,
  warmupSteps = 2200,
  grpoUpdates = 1400,
  episodesPerUpdate = 8,
  groupSize = 4,
  testPerRegime = 300,
  lambdaBw = 0.26,
  lambdaR2 = 0.05,
  seed = 202621,
  writeLogs = true,
} = {}) {
  const t0 = process.hrtime.bigint();
  const mixers = [
    randomOrthogonal(createRng(seed + 1), STREAM_DIM),
    randomOrthogonal(createRng(seed + 2), STREAM_DIM),
    randomOrthogonal(createRng(seed + 3), STREAM_DIM),
  ];

  // Phase 0: Unsupervised pretraining & permanent freeze
  const base = pretrainAndFreezeBaseUnits({ mixers, pretrainCount, epochs: pretrainEpochs, seed });
  const baseChecksumBefore = base.checksum;

  // Build disjoint test set & probe train set
  const evalRng = createRng(seed + 5000);
  const testByRegime = {};
  for (let r = 0; r < NUM_REGIMES; r += 1) {
    testByRegime[REGIME_NAMES[r]] = Array.from({ length: testPerRegime }, () =>
      makeEpisode(r, evalRng, mixers),
    );
  }
  const probeTrain = Array.from({ length: 240 }, (_, i) =>
    makeEpisode(i % NUM_REGIMES, evalRng, mixers),
  );

  // Untrained random organizational tissue baseline (B0)
  const rawTissue = createOrgTissue(seed + 900);

  // Main GRPO-evolving tissue
  const tissue = createOrgTissue(seed + 200);
  const trRng = createRng(seed + 300);

  // Stage A: Adapter & Solver Warmup (uniform random protocol actions -> prevents premature silence;
  // use exact hardSym=true in forward + STE in backward so test-time discrete symbols match!)
  for (let step = 0; step < warmupSteps; step += 1) {
    tissue.adapterOpt.zeroGrad();
    const bs = 16;
    for (let i = 0; i < bs; i += 1) {
      const reg = trRng.int(0, NUM_REGIMES - 1);
      const ep = makeEpisode(reg, trRng, mixers);
      const uState = tissue.computeUnitStates(base.units, ep, true);
      const action = trRng.int(0, NUM_ACTIONS - 1);
      const round =
        reg === 3
          ? trRng.chance(0.5)
            ? ep.isHardR4
              ? 1
              : 0
            : trRng.chance(0.5)
              ? 1
              : 0
          : 0;
      const sol = tissue.forwardSolver(uState, ep, action, round);
      tissue.backwardSolver(uState, sol, ep.y, 1);
    }
    const frac = step / Math.max(1, warmupSteps);
    const wLr = 1e-2 * (0.3 + 0.7 * (1 - frac));
    tissue.adapterOpt.adamStep({ lr: wLr, invBatch: 1 / bs, wd: 1e-4 });
  }

  // Stage B: GRPO Protocol Evolution + anti-dead-arm adapter co-adaptation
  const trainLog = [];
  for (let upd = 1; upd <= grpoUpdates; upd += 1) {
    tissue.policyOpt.zeroGrad();
    tissue.adapterOpt.zeroGrad();

    // Linearly anneal bandwidth penalty so policy learns accuracy on all paths before pruning cost
    const anneal = Math.min(1, upd / Math.max(1, Math.round(grpoUpdates * 0.3)));
    const curLambdaBw = lambdaBw * (0.08 + 0.92 * anneal);
    const curBetaEnt = 0.04 * (1 - anneal) + 0.008 * anneal;

    let batchRewardSum = 0;
    let batchAccSum = 0;
    let batchBytesSum = 0;
    let batchRollouts = 0;
    let activeGroups = 0;
    let solverUpdates = 0;

    for (let eIdx = 0; eIdx < episodesPerUpdate; eIdx += 1) {
      const reg = trRng.int(0, NUM_REGIMES - 1);
      const ep = makeEpisode(reg, trRng, mixers);
      const uState = tissue.computeUnitStates(base.units, ep, true);

      const rollouts = [];
      for (let g = 0; g < groupSize; g += 1) {
        const s1 = tissue.buildPolicyInput(ep, uState, -1, 0, 0);
        const pol1 = tissue.forwardPolicy(s1);
        const a1 = sampleCategorical(pol1.probs, trRng);
        const sol1 = tissue.forwardSolver(uState, ep, a1, 0);
        let totalBytes = ACTION_BYTES[a1];
        let finalPred = sol1.pred;
        let usedR2 = false;
        let pol2 = null;
        let a2 = -1;

        if (ep.regimeIdx === 3 && sol1.pred !== ep.y) {
          usedR2 = true;
          const s2 = tissue.buildPolicyInput(ep, uState, a1, 1, 1);
          pol2 = tissue.forwardPolicy(s2);
          a2 = sampleCategorical(pol2.probs, trRng);
          totalBytes += ACTION_BYTES[a2];
          finalPred = tissue.forwardSolver(uState, ep, a2, 1).pred;
        }

        const correct = finalPred === ep.y ? 1 : 0;
        const reward = correct - curLambdaBw * (totalBytes / 32) - lambdaR2 * (usedR2 ? 1 : 0);
        rollouts.push({ pol1, a1, pol2, a2, reward, correct, totalBytes });

        batchRewardSum += reward;
        batchAccSum += correct;
        batchBytesSum += totalBytes;
        batchRollouts += 1;
      }

      const rMean = mean(rollouts.map((x) => x.reward));
      const rVar = mean(rollouts.map((x) => (x.reward - rMean) ** 2));
      const rStd = Math.sqrt(rVar);
      if (rStd > 1e-4) {
        activeGroups += 1;
        // Dr.GRPO floored advantage prevents tiny bandwidth tiebreakers from
        // blowing up into ±1.5 collapse gradients when accuracy is tied.
        const denom = Math.max(0.25, rStd);
        for (const ro of rollouts) {
          const adv = (ro.reward - rMean) / denom;
          tissue.backwardPolicy(ro.pol1, ro.a1, adv, curBetaEnt);
          if (ro.pol2) tissue.backwardPolicy(ro.pol2, ro.a2, adv, curBetaEnt);
        }
      }

      // Co-adapt adapters & solver lightly (keep 30% random arm refresh to prevent dead-arm collapse)
      const best = rollouts.reduce((p, c) => (c.reward > p.reward ? c : p), rollouts[0]);
      const uMatch = tissue.computeUnitStates(base.units, ep, true);
      const refreshRandom = trRng.chance(0.3);
      const coAct = refreshRandom ? trRng.int(0, NUM_ACTIONS - 1) : best.a2 >= 0 ? best.a2 : best.a1;
      const coRound = refreshRandom ? (ep.regimeIdx === 3 && trRng.chance(0.5) ? 1 : 0) : best.a2 >= 0 ? 1 : 0;
      const sBest = tissue.forwardSolver(uMatch, ep, coAct, coRound);
      tissue.backwardSolver(uMatch, sBest, ep.y, 1);
      solverUpdates += 1;
    }

    if (activeGroups > 0) {
      const frac = upd / Math.max(1, grpoUpdates);
      const polLr = 5e-3 * (0.3 + 0.7 * (1 - frac));
      tissue.policyOpt.adamStep({ lr: polLr, invBatch: 1 / (activeGroups * groupSize), wd: 1e-4, clip: 3.0 });
    }
    if (solverUpdates > 0) {
      tissue.adapterOpt.adamStep({ lr: 2.5e-3, invBatch: 1 / solverUpdates, wd: 1e-4, clip: 4.0 });
    }

    if (upd % 50 === 0 || upd === 1 || upd === grpoUpdates) {
      trainLog.push({
        update: upd,
        lambdaBw: Number(curLambdaBw.toFixed(4)),
        avgReward: Number((batchRewardSum / batchRollouts).toFixed(4)),
        avgAccuracy: Number((batchAccSum / batchRollouts).toFixed(4)),
        avgBytes: Number((batchBytesSum / batchRollouts).toFixed(2)),
      });
    }
  }

  // Verify base cognitive unit weights are BIT-EXACT UNCHANGED
  const baseChecksumAfter = checksumLayers(base.frozenLayers);
  const baseWeightsUnchanged = baseChecksumBefore === baseChecksumAfter;

  // Evaluate 5 controlled protocols
  const protocols = {
    B0_unadapted_raw_freeze: evaluateProtocol({
      name: 'B0_unadapted_raw_freeze',
      units: base.units,
      tissue: rawTissue,
      testByRegime,
      mode: 'fixed',
      fixedAction: 4,
      lambdaBw,
      lambdaR2,
    }),
    B1_fixed_isolate: evaluateProtocol({
      name: 'B1_fixed_isolate',
      units: base.units,
      tissue,
      testByRegime,
      mode: 'fixed',
      fixedAction: 0,
      lambdaBw,
      lambdaR2,
    }),
    B2_fixed_green_sym: evaluateProtocol({
      name: 'B2_fixed_green_sym',
      units: base.units,
      tissue,
      testByRegime,
      mode: 'fixed',
      fixedAction: 1,
      lambdaBw,
      lambdaR2,
    }),
    B3_fixed_full_latent: evaluateProtocol({
      name: 'B3_fixed_full_latent',
      units: base.units,
      tissue,
      testByRegime,
      mode: 'fixed',
      fixedAction: 4,
      lambdaBw,
      lambdaR2,
    }),
    E1_rl_evolved_protocol: evaluateProtocol({
      name: 'E1_rl_evolved_protocol',
      units: base.units,
      tissue,
      testByRegime,
      mode: 'rl',
      lambdaBw,
      lambdaR2,
    }),
  };

  // Linear probes on learned compressed codes (Enc_sym_k vs Enc_lat_k)
  const probeTest = testByRegime.R3_directed_latent;
  const trStates = probeTrain.map((ep) => tissue.computeUnitStates(base.units, ep, true));
  const teStates = probeTest.map((ep) => tissue.computeUnitStates(base.units, ep, true));
  const symCoarseAccs = [];
  const symFineR2s = [];
  const latFineR2s = [];
  for (let k = 0; k < 3; k += 1) {
    const XsTr = trStates.map((st) => st.symPre[k]);
    const XsTe = teStates.map((st) => st.symPre[k]);
    const XlTr = trStates.map((st) => st.lat[k]);
    const XlTe = teStates.map((st) => st.lat[k]);

    const b0Tr = probeTrain.map((ep) => ep.b0[k]);
    const b0Te = probeTest.map((ep) => ep.b0[k]);
    const b1Tr = probeTrain.map((ep) => ep.b1[k]);
    const b1Te = probeTest.map((ep) => ep.b1[k]);
    const rTr = probeTrain.map((ep) => ep.r[k]);
    const rTe = probeTest.map((ep) => ep.r[k]);

    const p0 = fitProbe(XsTr, b0Tr, XsTe);
    const p1 = fitProbe(XsTr, b1Tr, XsTe);
    let ok0 = 0;
    let ok1 = 0;
    for (let i = 0; i < b0Te.length; i += 1) {
      if ((p0[i] >= 0 ? 1 : -1) === b0Te[i]) ok0 += 1;
      if ((p1[i] >= 0 ? 1 : -1) === b1Te[i]) ok1 += 1;
    }
    symCoarseAccs.push((ok0 + ok1) / (2 * b0Te.length));
    symFineR2s.push(calcR2(rTe, fitProbe(XsTr, rTr, XsTe)));
    latFineR2s.push(calcR2(rTe, fitProbe(XlTr, rTr, XlTe)));
  }

  const compressionProbes = {
    symCodeCoarseBitAcc: Number(mean(symCoarseAccs).toFixed(4)),
    symCodeContinuousR2: Number(mean(symFineR2s).toFixed(4)),
    latCodeContinuousR2: Number(mean(latFineR2s).toFixed(4)),
  };

  const e1 = protocols.E1_rl_evolved_protocol;
  const b3 = protocols.B3_fixed_full_latent;
  const bandwidthSavingVsB3Pct = Number(
    ((1 - e1.overallAvgBytes / Math.max(1e-6, b3.overallAvgBytes)) * 100).toFixed(1),
  );

  const summary = {
    experiment: 'exp21_protocol_evolution',
    timestamp: new Date().toISOString(),
    runtime: `Node.js ${process.version}`,
    zeroLiveLlmCalls: true,
    baseUnitsPretrainMse: base.mseSummary,
    baseChecksumBefore,
    baseChecksumAfter,
    baseWeightsUnchanged,
    config: {
      pretrainCount,
      pretrainEpochs,
      warmupSteps,
      grpoUpdates,
      episodesPerUpdate,
      groupSize,
      testPerRegime,
      lambdaBw,
      lambdaR2,
      chanceAccuracy: 0.25,
    },
    protocols,
    compressionProbes,
    bandwidthSavingVsB3Pct,
    totalWallMs: Number(hrMs(t0).toFixed(1)),
  };

  if (writeLogs) {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(LOGS_DIR, 'exp21_protocol_evolution_train.jsonl'),
      `${trainLog.map((r) => JSON.stringify(r)).join('\n')}\n`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(LOGS_DIR, 'exp21_protocol_evolution_summary.json'),
      JSON.stringify(summary, null, 2),
      'utf8',
    );
  }
  return summary;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const s = runExp21();
  console.log(`=== Experiment 21: Self-Evolving Protocol Above Frozen Units (${s.totalWallMs} ms) ===`);
  console.log(`Base AE MSE: ${JSON.stringify(s.baseUnitsPretrainMse)} | baseWeightsUnchanged: ${s.baseWeightsUnchanged}`);
  console.log('');
  for (const p of Object.values(s.protocols)) {
    const r = p.perRegime;
    console.log(
      `${p.name.padEnd(24)} acc=${(p.overallAccuracy * 100).toFixed(1)}% | bytes=${String(p.overallAvgBytes).padStart(5)}B | rew=${p.overallAvgReward.toFixed(4)} | R1=${(r.R1_isolate_local.accuracy * 100).toFixed(1)}% R2=${(r.R2_symbolic_blackboard.accuracy * 100).toFixed(1)}% R3=${(r.R3_directed_latent.accuracy * 100).toFixed(1)}% R4=${(r.R4_feedback_rewire.accuracy * 100).toFixed(1)}%`,
    );
  }
  console.log('');
  console.log('E1 emergent metrics:', s.protocols.E1_rl_evolved_protocol.emergentMetrics);
  console.log('E1 action distributions:', s.protocols.E1_rl_evolved_protocol.actionDistByRegime);
  console.log('Compression probes:', s.compressionProbes);
  console.log(`Bandwidth saving vs B3_fixed_full_latent: ${s.bandwidthSavingVsB3Pct}%`);
}
