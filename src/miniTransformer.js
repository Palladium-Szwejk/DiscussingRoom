/**
 * Zero-dependency miniature Decoder-Only Transformer with exact analytical
 * backpropagation, AdamW, incremental layer-wise KV-cache inference, and
 * training-free LatentMAS closed-form alignment operator:
 *
 *   W_a = (W_out^T W_out + lambda * I)^{-1} W_out^T W_in
 *
 * Browser- and Node-compatible (no `node:*` built-ins).
 */

import { createRng } from './rng.js';

const LN_EPS = 1e-5;

function gaussian(rng) {
  const u1 = Math.max(1e-12, rng.next());
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function zeros(n) {
  return new Float64Array(n);
}

function ones(n) {
  const arr = new Float64Array(n);
  arr.fill(1);
  return arr;
}

function randMat(rng, rows, cols, std) {
  const arr = new Float64Array(rows * cols);
  for (let i = 0; i < arr.length; i += 1) arr[i] = gaussian(rng) * std;
  return arr;
}

/** Generate a deterministic random orthogonal d x d matrix via Gram-Schmidt. */
function randomOrthogonal(rng, d) {
  const cols = [];
  for (let c = 0; c < d; c += 1) {
    const v = new Float64Array(d);
    for (let r = 0; r < d; r += 1) v[r] = gaussian(rng);
    for (let prev = 0; prev < cols.length; prev += 1) {
      const p = cols[prev];
      let dot = 0;
      for (let r = 0; r < d; r += 1) dot += v[r] * p[r];
      for (let r = 0; r < d; r += 1) v[r] -= dot * p[r];
    }
    let normSq = 0;
    for (let r = 0; r < d; r += 1) normSq += v[r] * v[r];
    const inv = 1 / Math.max(1e-12, Math.sqrt(normSq));
    for (let r = 0; r < d; r += 1) v[r] *= inv;
    cols.push(v);
  }
  const R = new Float64Array(d * d);
  for (let r = 0; r < d; r += 1) {
    for (let c = 0; c < d; c += 1) R[r * d + c] = cols[c][r];
  }
  return R;
}

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function vecNorm(v) {
  let s = 0;
  for (let i = 0; i < v.length; i += 1) s += v[i] * v[i];
  return Math.sqrt(s);
}

function cosineSim(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na * nb);
  return denom > 1e-12 ? dot / denom : 0;
}

function layerNormForward(x, g, b, d) {
  let mean = 0;
  for (let i = 0; i < d; i += 1) mean += x[i];
  mean /= d;
  let variance = 0;
  for (let i = 0; i < d; i += 1) {
    const diff = x[i] - mean;
    variance += diff * diff;
  }
  variance /= d;
  const invStd = 1 / Math.sqrt(variance + LN_EPS);
  const xhat = new Float64Array(d);
  const y = new Float64Array(d);
  for (let i = 0; i < d; i += 1) {
    const h = (x[i] - mean) * invStd;
    xhat[i] = h;
    y[i] = g[i] * h + b[i];
  }
  return { y, xhat, invStd };
}

function layerNormBackward(dy, xhat, invStd, g, dg, db, dx, d) {
  let meanDxhat = 0;
  let meanDxhatXhat = 0;
  for (let i = 0; i < d; i += 1) {
    db[i] += dy[i];
    dg[i] += dy[i] * xhat[i];
    const dxh = dy[i] * g[i];
    meanDxhat += dxh;
    meanDxhatXhat += dxh * xhat[i];
  }
  meanDxhat /= d;
  meanDxhatXhat /= d;
  for (let i = 0; i < d; i += 1) {
    const dxh = dy[i] * g[i];
    dx[i] += invStd * (dxh - meanDxhat - xhat[i] * meanDxhatXhat);
  }
}

/** y = W @ x where W has shape [outDim, inDim]. */
function matVec(W, x, outDim, inDim) {
  const y = new Float64Array(outDim);
  for (let o = 0; o < outDim; o += 1) {
    const row = o * inDim;
    let sum = 0;
    for (let i = 0; i < inDim; i += 1) sum += W[row + i] * x[i];
    y[o] = sum;
  }
  return y;
}

/** y = W @ x + b where W has shape [outDim, inDim]. */
function matVecBias(W, b, x, outDim, inDim) {
  const y = new Float64Array(outDim);
  for (let o = 0; o < outDim; o += 1) {
    const row = o * inDim;
    let sum = b[o];
    for (let i = 0; i < inDim; i += 1) sum += W[row + i] * x[i];
    y[o] = sum;
  }
  return y;
}

/** Accumulate dW += dy x^T and dx += W^T dy for W of shape [outDim, inDim]. */
function matVecBackward(W, x, dy, dW, dx, outDim, inDim) {
  for (let o = 0; o < outDim; o += 1) {
    const g = dy[o];
    const row = o * inDim;
    for (let i = 0; i < inDim; i += 1) {
      dW[row + i] += g * x[i];
      dx[i] += W[row + i] * g;
    }
  }
}

/** Solve A X = B where A is n x n and B is n x m via Gauss-Jordan with partial pivoting. */
function solveLinearSystem(A, B, n, m) {
  const aug = new Float64Array(n * (n + m));
  const width = n + m;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) aug[r * width + c] = A[r * n + c];
    for (let c = 0; c < m; c += 1) aug[r * width + n + c] = B[r * m + c];
  }

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col * width + col]);
    for (let r = col + 1; r < n; r += 1) {
      const v = Math.abs(aug[r * width + col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) {
      throw new Error(`Singular matrix encountered in ridge solve at col ${col}`);
    }
    if (pivotRow !== col) {
      for (let c = col; c < width; c += 1) {
        const tmp = aug[col * width + c];
        aug[col * width + c] = aug[pivotRow * width + c];
        aug[pivotRow * width + c] = tmp;
      }
    }
    const pivot = aug[col * width + col];
    const invPivot = 1 / pivot;
    for (let c = col; c < width; c += 1) aug[col * width + c] *= invPivot;

    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = aug[r * width + col];
      if (factor === 0) continue;
      for (let c = col; c < width; c += 1) {
        aug[r * width + c] -= factor * aug[col * width + c];
      }
    }
  }

  const X = new Float64Array(n * m);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < m; c += 1) X[r * m + c] = aug[r * width + n + c];
  }
  return X;
}

export function kvCacheBytes(kvLen, nLayers, dModel, bytesPerElem = 4) {
  return 2 * nLayers * kvLen * dModel * bytesPerElem;
}

export function estimateQwen3_8B_KvBytes(
  seqLen,
  { nLayers = 36, nKvHeads = 8, dHead = 128, bytesPerElem = 2 } = {},
) {
  return 2 * nLayers * seqLen * nKvHeads * dHead * bytesPerElem;
}

export class MiniLatentTransformer {
  constructor({
    vocabSize = 40,
    dModel = 24,
    nHeads = 4,
    nLayers = 2,
    dFF = 48,
    maxSeqLen = 28,
    seed = 42,
    outSpaceNoise = 0.12,
  } = {}) {
    if (dModel % nHeads !== 0) {
      throw new Error(`dModel (${dModel}) must be divisible by nHeads (${nHeads})`);
    }
    this.vocabSize = vocabSize;
    this.dModel = dModel;
    this.nHeads = nHeads;
    this.dHead = dModel / nHeads;
    this.nLayers = nLayers;
    this.dFF = dFF;
    this.maxSeqLen = maxSeqLen;
    this.attnScale = 1 / Math.sqrt(this.dHead);

    const rng = createRng(seed);
    const embStd = 1 / Math.sqrt(dModel);
    const wStd = 1 / Math.sqrt(dModel);
    const ffOutStd = 1 / Math.sqrt(dFF);

    this.W_in = randMat(rng, vocabSize, dModel, embStd);
    this.posEmb = randMat(rng, maxSeqLen, dModel, embStd * 0.5);

    this.layers = [];
    for (let l = 0; l < nLayers; l += 1) {
      this.layers.push({
        ln1g: ones(dModel),
        ln1b: zeros(dModel),
        Wq: randMat(rng, dModel, dModel, wStd),
        Wk: randMat(rng, dModel, dModel, wStd),
        Wv: randMat(rng, dModel, dModel, wStd),
        Wo: randMat(rng, dModel, dModel, wStd * 0.7),
        ln2g: ones(dModel),
        ln2b: zeros(dModel),
        W1: randMat(rng, dFF, dModel, wStd),
        b1: zeros(dFF),
        W2: randMat(rng, dModel, dFF, ffOutStd * 0.7),
        b2: zeros(dModel),
      });
    }

    this.lnFg = ones(dModel);
    this.lnFb = zeros(dModel);

    // Initialize untied W_out = W_in @ R + noise (orthogonal rotation between
    // input embedding space and output lm_head space, mirroring real LLMs).
    const R = randomOrthogonal(rng, dModel);
    this.W_out = new Float64Array(vocabSize * dModel);
    for (let v = 0; v < vocabSize; v += 1) {
      for (let j = 0; j < dModel; j += 1) {
        let sum = 0;
        for (let i = 0; i < dModel; i += 1) {
          sum += this.W_in[v * dModel + i] * R[i * dModel + j];
        }
        this.W_out[v * dModel + j] = sum + gaussian(rng) * outSpaceNoise * embStd;
      }
    }

    this.adamStep = 0;
    this.adamM = this.createZeroParams();
    this.adamV = this.createZeroParams();
  }

  createZeroParams() {
    const d = this.dModel;
    const f = this.dFF;
    const V = this.vocabSize;
    return {
      W_in: zeros(V * d),
      posEmb: zeros(this.maxSeqLen * d),
      layers: this.layers.map(() => ({
        ln1g: zeros(d),
        ln1b: zeros(d),
        Wq: zeros(d * d),
        Wk: zeros(d * d),
        Wv: zeros(d * d),
        Wo: zeros(d * d),
        ln2g: zeros(d),
        ln2b: zeros(d),
        W1: zeros(f * d),
        b1: zeros(f),
        W2: zeros(d * f),
        b2: zeros(d),
      })),
      lnFg: zeros(d),
      lnFb: zeros(d),
      W_out: zeros(V * d),
    };
  }

  forEachParamPair(a, b, fn) {
    fn(a.W_in, b.W_in, false);
    fn(a.posEmb, b.posEmb, false);
    for (let l = 0; l < this.nLayers; l += 1) {
      const la = a.layers[l];
      const lb = b.layers[l];
      fn(la.ln1g, lb.ln1g, false);
      fn(la.ln1b, lb.ln1b, false);
      fn(la.Wq, lb.Wq, true);
      fn(la.Wk, lb.Wk, true);
      fn(la.Wv, lb.Wv, true);
      fn(la.Wo, lb.Wo, true);
      fn(la.ln2g, lb.ln2g, false);
      fn(la.ln2b, lb.ln2b, false);
      fn(la.W1, lb.W1, true);
      fn(la.b1, lb.b1, false);
      fn(la.W2, lb.W2, true);
      fn(la.b2, lb.b2, false);
    }
    fn(a.lnFg, b.lnFg, false);
    fn(a.lnFb, b.lnFb, false);
    fn(a.W_out, b.W_out, true);
  }

  modelParamCount() {
    let total = 0;
    this.forEachParamPair(this, this, (arr) => {
      total += arr.length;
    });
    return total;
  }

  modelParamBytes(bytesPerElem = 4) {
    return this.modelParamCount() * bytesPerElem;
  }

  getTokenEmbedding(tokenId) {
    const d = this.dModel;
    const out = new Float64Array(d);
    const off = tokenId * d;
    for (let i = 0; i < d; i += 1) out[i] = this.W_in[off + i];
    return out;
  }

  createEmptyKvCache() {
    return {
      len: 0,
      layers: Array.from({ length: this.nLayers }, () => ({ K: [], V: [] })),
    };
  }

  cloneKvCache(kv) {
    return {
      len: kv.len,
      layers: kv.layers.map((layer) => ({
        K: layer.K.map((vec) => new Float64Array(vec)),
        V: layer.V.map((vec) => new Float64Array(vec)),
      })),
    };
  }

  /**
   * Exact causal incremental forward step with KV cache (`past_key_values`).
   * Appends the new (K, V) vectors at `pos` into `kvCache` in-place.
   * When `skipLmHead` is true (LatentMAS latent thought steps), skips `W_out`.
   */
  forwardStep(inputEmbed, pos, kvCache, { skipLmHead = false } = {}) {
    if (pos >= this.maxSeqLen) {
      throw new Error(`Position ${pos} exceeds maxSeqLen ${this.maxSeqLen}`);
    }
    const d = this.dModel;
    const f = this.dFF;
    const H = this.nHeads;
    const dh = this.dHead;
    const scale = this.attnScale;
    const seqLenSoFar = kvCache.len + 1;
    let flops = 0;

    let x = new Float64Array(d);
    const pOff = pos * d;
    for (let i = 0; i < d; i += 1) x[i] = inputEmbed[i] + this.posEmb[pOff + i];

    for (let l = 0; l < this.nLayers; l += 1) {
      const layer = this.layers[l];
      const kv = kvCache.layers[l];

      const ln1 = layerNormForward(x, layer.ln1g, layer.ln1b, d);
      const q = matVec(layer.Wq, ln1.y, d, d);
      const k = matVec(layer.Wk, ln1.y, d, d);
      const v = matVec(layer.Wv, ln1.y, d, d);
      flops += 3 * 2 * d * d;

      kv.K.push(k);
      kv.V.push(v);

      const ctx = new Float64Array(d);
      const probs = new Float64Array(seqLenSoFar);
      for (let h = 0; h < H; h += 1) {
        const hs = h * dh;
        let maxS = -Infinity;
        for (let j = 0; j < seqLenSoFar; j += 1) {
          const kj = kv.K[j];
          let s = 0;
          for (let i = 0; i < dh; i += 1) s += q[hs + i] * kj[hs + i];
          s *= scale;
          probs[j] = s;
          if (s > maxS) maxS = s;
        }
        let sumExp = 0;
        for (let j = 0; j < seqLenSoFar; j += 1) {
          const e = Math.exp(probs[j] - maxS);
          probs[j] = e;
          sumExp += e;
        }
        const invSum = 1 / sumExp;
        for (let j = 0; j < seqLenSoFar; j += 1) probs[j] *= invSum;

        for (let j = 0; j < seqLenSoFar; j += 1) {
          const vj = kv.V[j];
          const p = probs[j];
          for (let i = 0; i < dh; i += 1) ctx[hs + i] += p * vj[hs + i];
        }
      }
      // Attention score dot products + weighted value sums: 2 * (seqLen * d) * 2
      flops += 4 * seqLenSoFar * d;

      const attnOut = matVec(layer.Wo, ctx, d, d);
      flops += 2 * d * d;
      for (let i = 0; i < d; i += 1) x[i] += attnOut[i];

      const ln2 = layerNormForward(x, layer.ln2g, layer.ln2b, d);
      const ffPre = matVecBias(layer.W1, layer.b1, ln2.y, f, d);
      const ffAct = new Float64Array(f);
      for (let i = 0; i < f; i += 1) ffAct[i] = ffPre[i] * sigmoid(ffPre[i]);
      const ffOut = matVecBias(layer.W2, layer.b2, ffAct, d, f);
      flops += 4 * d * f;
      for (let i = 0; i < d; i += 1) x[i] += ffOut[i];
    }

    kvCache.len = seqLenSoFar;
    const lnF = layerNormForward(x, this.lnFg, this.lnFb, d);
    const hidden = lnF.y;
    let logits = null;
    if (!skipLmHead) {
      logits = matVec(this.W_out, hidden, this.vocabSize, d);
      flops += 2 * this.vocabSize * d;
    }
    return { hidden, logits, flops };
  }

  /** Full causal forward pass returning cache for exact analytical backprop. */
  forwardSequence(tokenIds) {
    const T = tokenIds.length;
    const d = this.dModel;
    const f = this.dFF;
    const H = this.nHeads;
    const dh = this.dHead;
    const scale = this.attnScale;

    let xSeq = new Array(T);
    for (let t = 0; t < T; t += 1) {
      const xt = new Float64Array(d);
      const tOff = tokenIds[t] * d;
      const pOff = t * d;
      for (let i = 0; i < d; i += 1) xt[i] = this.W_in[tOff + i] + this.posEmb[pOff + i];
      xSeq[t] = xt;
    }

    const layerCaches = [];
    for (let l = 0; l < this.nLayers; l += 1) {
      const layer = this.layers[l];
      const ln1Xhat = new Array(T);
      const ln1Inv = new Float64Array(T);
      const ln1Y = new Array(T);
      const Q = new Array(T);
      const K = new Array(T);
      const V = new Array(T);

      for (let t = 0; t < T; t += 1) {
        const ln1 = layerNormForward(xSeq[t], layer.ln1g, layer.ln1b, d);
        ln1Xhat[t] = ln1.xhat;
        ln1Inv[t] = ln1.invStd;
        ln1Y[t] = ln1.y;
        Q[t] = matVec(layer.Wq, ln1.y, d, d);
        K[t] = matVec(layer.Wk, ln1.y, d, d);
        V[t] = matVec(layer.Wv, ln1.y, d, d);
      }

      const attnProbs = Array.from({ length: T }, () => new Array(H));
      const ctxSeq = new Array(T);
      const xMid = new Array(T);

      for (let t = 0; t < T; t += 1) {
        const qt = Q[t];
        const ctx = new Float64Array(d);
        for (let h = 0; h < H; h += 1) {
          const hs = h * dh;
          const p = new Float64Array(t + 1);
          let maxS = -Infinity;
          for (let j = 0; j <= t; j += 1) {
            const kj = K[j];
            let s = 0;
            for (let i = 0; i < dh; i += 1) s += qt[hs + i] * kj[hs + i];
            s *= scale;
            p[j] = s;
            if (s > maxS) maxS = s;
          }
          let sumExp = 0;
          for (let j = 0; j <= t; j += 1) {
            const e = Math.exp(p[j] - maxS);
            p[j] = e;
            sumExp += e;
          }
          const invSum = 1 / sumExp;
          for (let j = 0; j <= t; j += 1) p[j] *= invSum;
          attnProbs[t][h] = p;
          for (let j = 0; j <= t; j += 1) {
            const vj = V[j];
            const pj = p[j];
            for (let i = 0; i < dh; i += 1) ctx[hs + i] += pj * vj[hs + i];
          }
        }
        ctxSeq[t] = ctx;
        const attnOut = matVec(layer.Wo, ctx, d, d);
        const xm = new Float64Array(d);
        for (let i = 0; i < d; i += 1) xm[i] = xSeq[t][i] + attnOut[i];
        xMid[t] = xm;
      }

      const ln2Xhat = new Array(T);
      const ln2Inv = new Float64Array(T);
      const ln2Y = new Array(T);
      const ffPre = new Array(T);
      const ffSig = new Array(T);
      const ffAct = new Array(T);
      const nextX = new Array(T);

      for (let t = 0; t < T; t += 1) {
        const ln2 = layerNormForward(xMid[t], layer.ln2g, layer.ln2b, d);
        ln2Xhat[t] = ln2.xhat;
        ln2Inv[t] = ln2.invStd;
        ln2Y[t] = ln2.y;
        const pre = matVecBias(layer.W1, layer.b1, ln2.y, f, d);
        const sig = new Float64Array(f);
        const act = new Float64Array(f);
        for (let i = 0; i < f; i += 1) {
          const s = sigmoid(pre[i]);
          sig[i] = s;
          act[i] = pre[i] * s;
        }
        ffPre[t] = pre;
        ffSig[t] = sig;
        ffAct[t] = act;
        const out = matVecBias(layer.W2, layer.b2, act, d, f);
        const nx = new Float64Array(d);
        for (let i = 0; i < d; i += 1) nx[i] = xMid[t][i] + out[i];
        nextX[t] = nx;
      }

      layerCaches.push({
        ln1Xhat,
        ln1Inv,
        ln1Y,
        Q,
        K,
        V,
        attnProbs,
        ctxSeq,
        ln2Xhat,
        ln2Inv,
        ln2Y,
        ffPre,
        ffSig,
        ffAct,
      });
      xSeq = nextX;
    }

    const lnFXhat = new Array(T);
    const lnFInv = new Float64Array(T);
    const hiddenStates = new Array(T);
    const logits = new Array(T);

    for (let t = 0; t < T; t += 1) {
      const lnF = layerNormForward(xSeq[t], this.lnFg, this.lnFb, d);
      lnFXhat[t] = lnF.xhat;
      lnFInv[t] = lnF.invStd;
      hiddenStates[t] = lnF.y;
      logits[t] = matVec(this.W_out, lnF.y, this.vocabSize, d);
    }

    return {
      logits,
      hiddenStates,
      cache: { tokenIds, T, layerCaches, lnFXhat, lnFInv, hiddenStates },
    };
  }

  /** Accumulate exact analytical gradients into `grads` (creates one if omitted). */
  backwardSequence(forwardResult, targetIds, lossMask = null, grads = null) {
    const { logits, cache } = forwardResult;
    const { tokenIds, T, layerCaches, lnFXhat, lnFInv, hiddenStates } = cache;
    const d = this.dModel;
    const f = this.dFF;
    const H = this.nHeads;
    const dh = this.dHead;
    const V = this.vocabSize;
    const scale = this.attnScale;

    if (!grads) grads = this.createZeroParams();

    let activeCount = 0;
    for (let t = 0; t < T; t += 1) {
      if (!lossMask || lossMask[t] > 0) activeCount += 1;
    }
    if (activeCount === 0) return { loss: 0, grads, activeCount: 0 };

    const invCount = 1 / activeCount;
    let totalLoss = 0;

    // Cross-entropy + final LayerNorm backward
    let dxSeq = Array.from({ length: T }, () => new Float64Array(d));
    for (let t = 0; t < T; t += 1) {
      const w = lossMask ? lossMask[t] : 1;
      if (w <= 0) continue;

      const lt = logits[t];
      let maxL = -Infinity;
      for (let v = 0; v < V; v += 1) if (lt[v] > maxL) maxL = lt[v];
      let sumExp = 0;
      const p = new Float64Array(V);
      for (let v = 0; v < V; v += 1) {
        const e = Math.exp(lt[v] - maxL);
        p[v] = e;
        sumExp += e;
      }
      const invSum = 1 / sumExp;
      for (let v = 0; v < V; v += 1) p[v] *= invSum;

      const tgt = targetIds[t];
      totalLoss -= Math.log(Math.max(1e-12, p[tgt])) * w;

      const dLogit = p;
      dLogit[tgt] -= 1;
      const coeff = w * invCount;
      for (let v = 0; v < V; v += 1) dLogit[v] *= coeff;

      const dHidden = new Float64Array(d);
      matVecBackward(this.W_out, hiddenStates[t], dLogit, grads.W_out, dHidden, V, d);
      layerNormBackward(dHidden, lnFXhat[t], lnFInv[t], this.lnFg, grads.lnFg, grads.lnFb, dxSeq[t], d);
    }

    // Backprop through transformer layers in reverse
    for (let l = this.nLayers - 1; l >= 0; l -= 1) {
      const layer = this.layers[l];
      const gl = grads.layers[l];
      const lc = layerCaches[l];

      // FFN + residual + LN2
      const dxMid = new Array(T);
      for (let t = 0; t < T; t += 1) {
        const dy = dxSeq[t];
        const xm = new Float64Array(dy); // residual path
        for (let i = 0; i < d; i += 1) gl.b2[i] += dy[i];
        const dFfAct = new Float64Array(f);
        matVecBackward(layer.W2, lc.ffAct[t], dy, gl.W2, dFfAct, d, f);

        const dFfPre = new Float64Array(f);
        for (let i = 0; i < f; i += 1) {
          const s = lc.ffSig[t][i];
          const z = lc.ffPre[t][i];
          dFfPre[i] = dFfAct[i] * s * (1 + z * (1 - s));
          gl.b1[i] += dFfPre[i];
        }
        const dLn2Y = new Float64Array(d);
        matVecBackward(layer.W1, lc.ln2Y[t], dFfPre, gl.W1, dLn2Y, f, d);
        layerNormBackward(dLn2Y, lc.ln2Xhat[t], lc.ln2Inv[t], layer.ln2g, gl.ln2g, gl.ln2b, xm, d);
        dxMid[t] = xm;
      }

      // Attention + residual + LN1
      const dQ = Array.from({ length: T }, () => new Float64Array(d));
      const dK = Array.from({ length: T }, () => new Float64Array(d));
      const dV = Array.from({ length: T }, () => new Float64Array(d));
      const dxPrev = new Array(T);

      for (let t = 0; t < T; t += 1) {
        const dCtx = new Float64Array(d);
        matVecBackward(layer.Wo, lc.ctxSeq[t], dxMid[t], gl.Wo, dCtx, d, d);

        const qt = lc.Q[t];
        for (let h = 0; h < H; h += 1) {
          const hs = h * dh;
          const p = lc.attnProbs[t][h];
          const dp = new Float64Array(t + 1);
          let dot = 0;
          for (let j = 0; j <= t; j += 1) {
            const vj = lc.V[j];
            const pj = p[j];
            let s = 0;
            for (let i = 0; i < dh; i += 1) {
              s += dCtx[hs + i] * vj[hs + i];
              dV[j][hs + i] += pj * dCtx[hs + i];
            }
            dp[j] = s;
            dot += pj * s;
          }
          for (let j = 0; j <= t; j += 1) {
            const kj = lc.K[j];
            const dScore = p[j] * (dp[j] - dot) * scale;
            for (let i = 0; i < dh; i += 1) {
              dQ[t][hs + i] += dScore * kj[hs + i];
              dK[j][hs + i] += dScore * qt[hs + i];
            }
          }
        }
      }

      for (let t = 0; t < T; t += 1) {
        const xp = new Float64Array(dxMid[t]); // residual path
        const dLn1Y = new Float64Array(d);
        matVecBackward(layer.Wq, lc.ln1Y[t], dQ[t], gl.Wq, dLn1Y, d, d);
        matVecBackward(layer.Wk, lc.ln1Y[t], dK[t], gl.Wk, dLn1Y, d, d);
        matVecBackward(layer.Wv, lc.ln1Y[t], dV[t], gl.Wv, dLn1Y, d, d);
        layerNormBackward(dLn1Y, lc.ln1Xhat[t], lc.ln1Inv[t], layer.ln1g, gl.ln1g, gl.ln1b, xp, d);
        dxPrev[t] = xp;
      }
      dxSeq = dxPrev;
    }

    // Input & positional embeddings
    for (let t = 0; t < T; t += 1) {
      const tOff = tokenIds[t] * d;
      const pOff = t * d;
      const dx = dxSeq[t];
      for (let i = 0; i < d; i += 1) {
        grads.W_in[tOff + i] += dx[i];
        grads.posEmb[pOff + i] += dx[i];
      }
    }

    return { loss: totalLoss * invCount, grads, activeCount };
  }

  /** AdamW step with global L2 gradient norm clipping. */
  adamWStep(
    grads,
    { lr = 3e-3, beta1 = 0.9, beta2 = 0.999, eps = 1e-8, weightDecay = 1e-3, clipNorm = 2.0 } = {},
  ) {
    let normSq = 0;
    this.forEachParamPair(grads, grads, (g) => {
      for (let i = 0; i < g.length; i += 1) normSq += g[i] * g[i];
    });
    const norm = Math.sqrt(normSq);
    const clipScale = clipNorm > 0 && norm > clipNorm ? clipNorm / norm : 1;

    this.adamStep += 1;
    const bc1 = 1 - Math.pow(beta1, this.adamStep);
    const bc2 = 1 - Math.pow(beta2, this.adamStep);

    const updateOne = (p, g, m, v, applyWd) => {
      for (let i = 0; i < p.length; i += 1) {
        const gi = g[i] * clipScale;
        const mi = beta1 * m[i] + (1 - beta1) * gi;
        const vi = beta2 * v[i] + (1 - beta2) * gi * gi;
        m[i] = mi;
        v[i] = vi;
        const mHat = mi / bc1;
        const vHat = vi / bc2;
        if (applyWd) p[i] *= 1 - lr * weightDecay;
        p[i] -= (lr * mHat) / (Math.sqrt(vHat) + eps);
      }
    };

    updateOne(this.W_in, grads.W_in, this.adamM.W_in, this.adamV.W_in, false);
    updateOne(this.posEmb, grads.posEmb, this.adamM.posEmb, this.adamV.posEmb, false);
    for (let l = 0; l < this.nLayers; l += 1) {
      const lp = this.layers[l];
      const lg = grads.layers[l];
      const lm = this.adamM.layers[l];
      const lv = this.adamV.layers[l];
      updateOne(lp.ln1g, lg.ln1g, lm.ln1g, lv.ln1g, false);
      updateOne(lp.ln1b, lg.ln1b, lm.ln1b, lv.ln1b, false);
      updateOne(lp.Wq, lg.Wq, lm.Wq, lv.Wq, true);
      updateOne(lp.Wk, lg.Wk, lm.Wk, lv.Wk, true);
      updateOne(lp.Wv, lg.Wv, lm.Wv, lv.Wv, true);
      updateOne(lp.Wo, lg.Wo, lm.Wo, lv.Wo, true);
      updateOne(lp.ln2g, lg.ln2g, lm.ln2g, lv.ln2g, false);
      updateOne(lp.ln2b, lg.ln2b, lm.ln2b, lv.ln2b, false);
      updateOne(lp.W1, lg.W1, lm.W1, lv.W1, true);
      updateOne(lp.b1, lg.b1, lm.b1, lv.b1, false);
      updateOne(lp.W2, lg.W2, lm.W2, lv.W2, true);
      updateOne(lp.b2, lg.b2, lm.b2, lv.b2, false);
    }
    updateOne(this.lnFg, grads.lnFg, this.adamM.lnFg, this.adamV.lnFg, false);
    updateOne(this.lnFb, grads.lnFb, this.adamM.lnFb, this.adamV.lnFb, false);
    updateOne(this.W_out, grads.W_out, this.adamM.W_out, this.adamV.W_out, false);
    return { gradNorm: norm };
  }

  /**
   * Training-free LatentMAS closed-form ridge regression alignment:
   *   W_a = (W_out^T W_out + lambda * I)^{-1} W_out^T W_in
   * Maps last-layer output hidden space (aligned with W_out rows) back into
   * input embedding space (aligned with W_in rows).
   */
  computeAlignmentMatrix(lambda = 1e-2) {
    const V = this.vocabSize;
    const d = this.dModel;

    // A = W_out^T W_out + lambda I  [d, d]
    const A = new Float64Array(d * d);
    // B = W_out^T W_in  [d, d]
    const B = new Float64Array(d * d);
    for (let i = 0; i < d; i += 1) {
      for (let j = 0; j < d; j += 1) {
        let sa = i === j ? lambda : 0;
        let sb = 0;
        for (let v = 0; v < V; v += 1) {
          const wov = this.W_out[v * d + i];
          sa += wov * this.W_out[v * d + j];
          sb += wov * this.W_in[v * d + j];
        }
        A[i * d + j] = sa;
        B[i * d + j] = sb;
      }
    }

    const Wa = solveLinearSystem(A, B, d, d);

    let sumNorm = 0;
    let sumAlignedCos = 0;
    let sumRawCos = 0;
    for (let v = 0; v < V; v += 1) {
      const wInRow = this.W_in.subarray(v * d, (v + 1) * d);
      const wOutRow = this.W_out.subarray(v * d, (v + 1) * d);
      sumNorm += vecNorm(wInRow);
      sumRawCos += cosineSim(wOutRow, wInRow);

      const proj = new Float64Array(d);
      for (let j = 0; j < d; j += 1) {
        let s = 0;
        for (let i = 0; i < d; i += 1) s += wOutRow[i] * Wa[i * d + j];
        proj[j] = s;
      }
      sumAlignedCos += cosineSim(proj, wInRow);
    }

    return {
      Wa,
      lambda,
      meanInNorm: sumNorm / V,
      meanCosineSim: sumAlignedCos / V,
      rawHiddenCosineSim: sumRawCos / V,
    };
  }

  /**
   * Project last-layer hidden state back to input embedding space via W_a,
   * rescaled to mean input embedding norm (as in LatentMAS).
   */
  projectHiddenToLatent(hidden, alignment, { useAlignment = true } = {}) {
    const d = this.dModel;
    const out = new Float64Array(d);
    if (useAlignment) {
      const Wa = alignment.Wa;
      for (let j = 0; j < d; j += 1) {
        let s = 0;
        for (let i = 0; i < d; i += 1) s += hidden[i] * Wa[i * d + j];
        out[j] = s;
      }
    } else {
      out.set(hidden);
    }
    const norm = vecNorm(out);
    if (norm > 1e-12) {
      const scale = alignment.meanInNorm / norm;
      for (let i = 0; i < d; i += 1) out[i] *= scale;
    }
    return out;
  }
}

/**
 * Finite-difference numerical gradient check helper for unit tests.
 * Verifies analytical backprop against central differences on a sample of weights.
 */
export function checkNumericalGradients(model, tokenIds, targetIds, lossMask = null, eps = 1e-5) {
  const fwd = model.forwardSequence(tokenIds);
  const { grads } = model.backwardSequence(fwd, targetIds, lossMask);

  const evalLoss = () => {
    const r = model.forwardSequence(tokenIds);
    const V = model.vocabSize;
    let total = 0;
    let count = 0;
    for (let t = 0; t < tokenIds.length; t += 1) {
      const w = lossMask ? lossMask[t] : 1;
      if (w <= 0) continue;
      count += 1;
      const lt = r.logits[t];
      let maxL = -Infinity;
      for (let v = 0; v < V; v += 1) if (lt[v] > maxL) maxL = lt[v];
      let sumE = 0;
      for (let v = 0; v < V; v += 1) sumE += Math.exp(lt[v] - maxL);
      total -= (lt[targetIds[t]] - maxL - Math.log(sumE)) * w;
    }
    return count > 0 ? total / count : 0;
  };

  const checks = [
    ['W_in', model.W_in, grads.W_in, 0],
    ['posEmb', model.posEmb, grads.posEmb, 3],
    ['L0.ln1g', model.layers[0].ln1g, grads.layers[0].ln1g, 1],
    ['L0.ln1b', model.layers[0].ln1b, grads.layers[0].ln1b, 2],
    ['L0.Wq', model.layers[0].Wq, grads.layers[0].Wq, 5],
    ['L0.Wk', model.layers[0].Wk, grads.layers[0].Wk, 7],
    ['L0.Wv', model.layers[0].Wv, grads.layers[0].Wv, 4],
    ['L0.Wo', model.layers[0].Wo, grads.layers[0].Wo, 6],
    ['L0.W1', model.layers[0].W1, grads.layers[0].W1, 11],
    ['L0.b1', model.layers[0].b1, grads.layers[0].b1, 2],
    ['L0.W2', model.layers[0].W2, grads.layers[0].W2, 9],
    ['L0.b2', model.layers[0].b2, grads.layers[0].b2, 1],
    ['lnFg', model.lnFg, grads.lnFg, 0],
    ['W_out', model.W_out, grads.W_out, 13],
  ];
  if (model.nLayers > 1) {
    checks.push(['L1.Wq', model.layers[1].Wq, grads.layers[1].Wq, 2]);
    checks.push(['L1.W2', model.layers[1].W2, grads.layers[1].W2, 5]);
  }

  let maxAbsErr = 0;
  const details = [];
  for (const [name, param, grad, rawIdx] of checks) {
    const idx = rawIdx % param.length;
    const orig = param[idx];
    param[idx] = orig + eps;
    const lp = evalLoss();
    param[idx] = orig - eps;
    const lm = evalLoss();
    param[idx] = orig;
    const num = (lp - lm) / (2 * eps);
    const ana = grad[idx];
    const absErr = Math.abs(num - ana);
    if (absErr > maxAbsErr) maxAbsErr = absErr;
    details.push({ name, idx, analytic: ana, numeric: num, absErr });
  }
  return { maxAbsErr, details };
}
