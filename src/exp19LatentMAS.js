/**
 * Experiment 19: Reproducing Latent-Space Communication (LatentMAS)
 *
 * Faithful zero-dependency reproduction of `Gen-Verse/LatentMAS`
 * ("Latent Collaboration in Multi-Agent Systems") on a miniature causal
 * Decoder-Only Transformer (`src/miniTransformer.js`) with:
 *   - Untied W_in / W_out embeddings (rotated output space)
 *   - Training-free closed-form ridge alignment W_a = (W_out^T W_out + λI)^{-1} W_out^T W_in
 *   - Autoregressive continuous latent thoughts (h_t @ W_a, norm-rescaled)
 *   - Layer-wise KV-cache (`past_key_values`) inter-agent working memory handoff
 *
 * Standalone experiment (NOT integrated into `src/engine/` yet, per ROADMAP.md).
 *
 * Usage:
 *   node src/exp19LatentMAS.js
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';
import {
  MiniLatentTransformer,
  kvCacheBytes,
  estimateQwen3_8B_KvBytes,
} from './miniTransformer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(ROOT, 'logs');

// Vocabulary layout (vocabSize = 36)
export const VOCAB = {
  X_BASE: 0, // 0..15 clue tokens: c_i = x>>2 (0..3), f_i = (x>>1)&1 (0..1), style = x&1
  NL_BASE: 16, // 16..19 four coarse NL summary tokens
  ANS_BASE: 20, // 20..27 final answer classes Y in 0..7
  BOS: 28,
  ROLE_SOLO: 29,
  ROLE_S1: 30,
  ROLE_S2: 31,
  ROLE_S3: 32,
  THINK: 33,
  MSG_SEP: 34,
  ANS: 35,
  SIZE: 36,
};

export const LATENT_MAS_FIVE_QUESTIONS = [
  {
    id: 'Q1',
    question: '模型究竟传递了什么数据？',
    answer:
      'LatentMAS 不传递离散文字词元，而是在每个智能体完成 m 步自回归“潜思考”（隐状态 h_t 经对齐矩阵 W_a 投回输入空间）后，把所有 Transformer 层的 KV 缓存（past_key_values，形状为 [nLayers, 2, nKvHeads, seqLen, dHead]）作为共享潜工作记忆直接移交。',
  },
  {
    id: 'Q2',
    question: '接收模型如何利用发送模型的内部状态？',
    answer:
      '接收模型把上游传来的各层 KV 缓存按层拼接到自己的 past_key_values 接口中，后续前向注意力（Self-Attention）直接对这些历史 Key/Value 做点积检索与加权求和，无需把上游输出重新分词编码；且每个连续潜向量先通过免训练岭回归矩阵 W_a = (W_out^T W_out + λI)^{-1} W_out^T W_in 并重缩放到输入嵌入平均范数，防止直接回灌造成分布偏移（OOD）。',
  },
  {
    id: 'Q3',
    question: '潜空间推理如何进行多轮迭代？',
    answer:
      '单智能体内部将最后一层隐状态 h_t 映射为 e_{t+1} = norm_rescale(h_t W_a) 后直接跳过 lm_head/softmax，作为下一步输入嵌入继续推进 m 步并不断追加到 KV 缓存；多智能体之间则按顺序（Sequential）或层级（Hierarchical）串联，每个智能体在继承上游 KV 缓存的基础上再写入自身角色提示与 m 步潜思考，直至最终输出层才经 lm_head 解码为自然语言答案。',
  },
  {
    id: 'Q4',
    question: '模型之间是否必须具有相同权重？',
    answer:
      '基础版（免训练）LatentMAS 要求所有智能体共享相同架构与相同权重，这样各层的 K/V 与隐空间坐标系才天然互通。若混用独立训练或不同架构的异构权重而无额外对齐适配器，跨层 KV 缓存会严重失配导致性能崩溃（见实验 19c 的 D_hetero_unaligned）；异构协作需像 Hybrid-LatentMAS 那样额外训练轻量对齐层。',
  },
  {
    id: 'Q5',
    question: '多个模型之间的计算与单模型连续计算究竟有什么区别？',
    answer:
      '在共享相同完整输入、相同权重、相同总步数 m 与相同角色提示长度的严格等预算条件下，多模型顺序 LatentMAS 的底层张量运算几乎等价于“单模型连续潜思考 + 中途插入角色提示词”。只有当各智能体拥有不同观测视角（分片私有输入）、不同专用角色/工具、或独立并行分支再合并工作记忆时，分布式多模型结构才会产生超越单模型连续计算的真实增量。',
  },
];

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

function argmax(logits, start, end) {
  let best = start;
  let bestVal = logits[start];
  for (let i = start + 1; i < end; i += 1) {
    if (logits[i] > bestVal) {
      bestVal = logits[i];
      best = i;
    }
  }
  return best;
}

/**
 * Build a 3-shard smooth multi-attribute evidence integration instance:
 *   Each clue x_i in 0..15 encodes:
 *     - coarse score c_i = x_i >> 2       (0..3)
 *     - fine nuance  f_i = (x_i >> 1) & 1 (0..1)
 *     - synonym bit  s_i = x_i & 1        (0..1, semantically neutral)
 *
 *   Coarse sum S = c1 + c2 + c3 in 0..9 -> 4 balanced buckets B:
 *     B = S <= 3 ? 0 : (S === 4 ? 1 : (S === 5 ? 2 : 3))
 *   Fine nuance majority M = (f1 + f2 + f3 >= 2) ? 1 : 0
 *   Final answer Y = (B << 1) | M in 0..7 (8 classes, chance = 12.5%).
 *
 *   Coarse NL intermediate summaries (4 words, NL_BASE+0..3) verbalize only
 *   qualitative coarse progress and intentionally drop exact score boundaries
 *   and the fine nuance bit f_i — creating a transparent lossy text bottleneck
 *   (oracle cap on C_sharded_nl is ~0.50 when f_1, f_2 are lost).
 */
export function makeInstance(xs) {
  const [x1, x2, x3] = xs;
  const c1 = x1 >> 2;
  const c2 = x2 >> 2;
  const c3 = x3 >> 2;
  const f1 = (x1 >> 1) & 1;
  const f2 = (x2 >> 1) & 1;
  const f3 = (x3 >> 1) & 1;

  const S = c1 + c2 + c3;
  const B = S <= 3 ? 0 : S === 4 ? 1 : S === 5 ? 2 : 3;
  const M = f1 + f2 + f3 >= 2 ? 1 : 0;
  const y = (B << 1) | M;

  const t1a = VOCAB.NL_BASE + (c1 >= 2 ? 1 : 0);
  const t1b = VOCAB.NL_BASE + 2 + (c1 >= 3 ? 1 : 0);
  const t2a = VOCAB.NL_BASE + (c1 + c2 >= 3 ? 1 : 0);
  const t2b = VOCAB.NL_BASE + 2 + (c1 + c2 >= 5 ? 1 : 0);
  const t3a = VOCAB.NL_BASE + (B >> 1);
  const t3b = VOCAB.NL_BASE + 2 + (B & 1);

  return {
    xs,
    key: xs.join(','),
    t1a,
    t1b,
    t2a,
    t2b,
    t3a,
    t3b,
    yToken: VOCAB.ANS_BASE + y,
    y,
    bucket: B,
    nuance: M,
  };
}

export function buildDataset({ trainCount = 450, testCount = 250, seed = 2026190 } = {}) {
  const rng = createRng(seed);
  const seen = new Set();
  const sampleUnique = (n) => {
    const out = [];
    while (out.length < n) {
      const xs = [rng.int(0, 15), rng.int(0, 15), rng.int(0, 15)];
      const key = xs.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(makeInstance(xs));
    }
    return out;
  };
  return {
    train: sampleUnique(trainCount),
    test: sampleUnique(testCount),
  };
}

/**
 * Construct exact supervised training sequences (NO latent-mode training;
 * standard causal next-token cross-entropy ONLY so LatentMAS stays training-free).
 */
function buildTrainingExamples(inst, idx = 0) {
  const { xs, t1a, t1b, t2a, t2b, t3a, t3b, yToken } = inst;
  const ex = [];

  const pushSeq = (seq, supervisedPositions) => {
    const input = seq.slice(0, -1);
    const target = seq.slice(1);
    const mask = new Float64Array(input.length);
    for (const pos of supervisedPositions) mask[pos] = 1;
    ex.push({ input, target, mask });
  };

  // 1. Solo full-context (for A_single_nl & B_single_latent, len 15)
  pushSeq(
    [
      VOCAB.BOS, ...xs, VOCAB.ROLE_SOLO,
      t1a, t1b, VOCAB.THINK, t2a, t2b, VOCAB.THINK, t3a, t3b,
      VOCAB.ANS, yToken,
    ],
    [4, 5, 7, 8, 10, 11, 13],
  );

  // 2. Multi-role full-context (for D_multi_latent, exact same len 15)
  pushSeq(
    [
      VOCAB.BOS, ...xs, VOCAB.ROLE_S1,
      t1a, t1b, VOCAB.ROLE_S2, t2a, t2b, VOCAB.ROLE_S3, t3a, t3b,
      VOCAB.ANS, yToken,
    ],
    [4, 5, 7, 8, 10, 11, 13],
  );

  // 3. Multi-role NL re-encoding formats (so C_multi_nl is 100% in-distribution)
  pushSeq(
    [VOCAB.BOS, ...xs, VOCAB.MSG_SEP, t1a, t1b, VOCAB.ROLE_S2, t2a, t2b],
    [7, 8],
  );
  pushSeq(
    [VOCAB.BOS, ...xs, VOCAB.MSG_SEP, t1a, t1b, t2a, t2b, VOCAB.ROLE_S3, t3a, t3b, VOCAB.ANS, yToken],
    [9, 10, 12],
  );

  // 4. Sharded full-KV format (for D_sharded_latent, len 15)
  pushSeq(
    [
      VOCAB.BOS,
      VOCAB.ROLE_S1, xs[0], t1a, t1b,
      VOCAB.ROLE_S2, xs[1], t2a, t2b,
      VOCAB.ROLE_S3, xs[2], t3a, t3b,
      VOCAB.ANS, yToken,
    ],
    [2, 3, 6, 7, 10, 11, 13],
  );

  // 5. Sharded NL re-encoding formats (so C_sharded_nl is 100% in-distribution)
  pushSeq(
    [VOCAB.BOS, VOCAB.ROLE_S2, VOCAB.MSG_SEP, t1a, t1b, xs[1], t2a, t2b],
    [5, 6],
  );
  pushSeq(
    [VOCAB.BOS, VOCAB.ROLE_S3, VOCAB.MSG_SEP, t1a, t1b, t2a, t2b, xs[2], t3a, t3b, VOCAB.ANS, yToken],
    [7, 8, 10],
  );

  // 6. Lightweight m=0 and m=1 diversity sequences so latentStepsSweep (m=0,1,2)
  //    remains positionally in-distribution (m=3 stays OOD extrapolation check).
  if (idx % 5 === 0) {
    pushSeq(
      [VOCAB.BOS, ...xs, VOCAB.ROLE_SOLO, VOCAB.THINK, VOCAB.THINK, VOCAB.ANS, yToken],
      [7],
    );
    pushSeq(
      [VOCAB.BOS, ...xs, VOCAB.ROLE_S1, VOCAB.ROLE_S2, VOCAB.ROLE_S3, VOCAB.ANS, yToken],
      [7],
    );
  } else if (idx % 5 === 1) {
    pushSeq(
      [VOCAB.BOS, ...xs, VOCAB.ROLE_SOLO, t1a, VOCAB.THINK, t2a, VOCAB.THINK, t3a, VOCAB.ANS, yToken],
      [4, 6, 8, 10],
    );
    pushSeq(
      [VOCAB.BOS, ...xs, VOCAB.ROLE_S1, t1a, VOCAB.ROLE_S2, t2a, VOCAB.ROLE_S3, t3a, VOCAB.ANS, yToken],
      [4, 6, 8, 10],
    );
  }

  return ex;
}

function trainModel({ trainData, seed, epochs = 14, batchSize = 16, lr = 1e-2, modelCfg = {} }) {
  const model = new MiniLatentTransformer({
    vocabSize: VOCAB.SIZE,
    dModel: 20,
    nHeads: 4,
    nLayers: 2,
    dFF: 40,
    maxSeqLen: 24,
    seed,
    outSpaceNoise: 0.08,
    ...modelCfg,
  });

  const rng = createRng(seed + 999);
  const allExamples = [];
  for (let i = 0; i < trainData.length; i += 1) {
    allExamples.push(...buildTrainingExamples(trainData[i], i));
  }

  const t0 = process.hrtime.bigint();
  const epochLosses = [];
  const totalSteps = Math.ceil((epochs * allExamples.length) / batchSize);
  let stepCount = 0;

  for (let ep = 0; ep < epochs; ep += 1) {
    const order = rng.shuffle(allExamples.map((_, i) => i));
    let lossSum = 0;
    let lossN = 0;

    for (let start = 0; start < order.length; start += batchSize) {
      const end = Math.min(order.length, start + batchSize);
      const grads = model.createZeroParams();
      const bSize = end - start;
      for (let k = start; k < end; k += 1) {
        const ex = allExamples[order[k]];
        const fwd = model.forwardSequence(ex.input);
        const { loss } = model.backwardSequence(fwd, ex.target, ex.mask, grads);
        lossSum += loss;
        lossN += 1;
      }
      const invB = 1 / bSize;
      model.forEachParamPair(grads, grads, (g) => {
        for (let i = 0; i < g.length; i += 1) g[i] *= invB;
      });
      stepCount += 1;
      const frac = Math.min(1, stepCount / Math.max(1, totalSteps));
      const curLr = lr * (0.15 + 0.85 * 0.5 * (1 + Math.cos(Math.PI * frac)));
      model.adamWStep(grads, { lr: curLr, weightDecay: 1e-3, clipNorm: 2.0 });
    }
    epochLosses.push(Number((lossSum / Math.max(1, lossN)).toFixed(4)));
  }

  const trainWallMs = hrMs(t0);
  const alignment = model.computeAlignmentMatrix(1e-2);
  return {
    model,
    alignment,
    trainStats: {
      seed,
      epochs,
      batchSize,
      numTrainInstances: trainData.length,
      numTrainSequences: allExamples.length,
      paramCount: model.modelParamCount(),
      paramBytesFP32: model.modelParamBytes(4),
      trainWallMs: Number(trainWallMs.toFixed(1)),
      initialLoss: epochLosses[0],
      finalLoss: epochLosses[epochLosses.length - 1],
      epochLosses,
      alignment: {
        lambda: alignment.lambda,
        meanInNorm: Number(alignment.meanInNorm.toFixed(4)),
        meanCosineSim: Number(alignment.meanCosineSim.toFixed(4)),
        rawHiddenCosineSim: Number(alignment.rawHiddenCosineSim.toFixed(4)),
      },
    },
  };
}

function feedToken(model, kv, tokenId, pos, opts) {
  return model.forwardStep(model.getTokenEmbedding(tokenId), pos, kv, opts);
}

function runSingleNl(model, inst) {
  const start = process.hrtime.bigint();
  const kv = model.createEmptyKvCache();
  let flops = 0;
  let forwardSteps = 0;
  let pos = 0;
  let last = null;

  for (const tok of [VOCAB.BOS, ...inst.xs, VOCAB.ROLE_SOLO]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: pos !== 5 });
    flops += last.flops;
    forwardSteps += 1;
  }
  for (let stage = 0; stage < 3; stage += 1) {
    const tok1 = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
    last = feedToken(model, kv, tok1, pos++, { skipLmHead: false });
    flops += last.flops;
    forwardSteps += 1;

    const tok2 = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
    last = feedToken(model, kv, tok2, pos++, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;

    const sep = stage < 2 ? VOCAB.THINK : VOCAB.ANS;
    last = feedToken(model, kv, sep, pos++, { skipLmHead: false });
    flops += last.flops;
    forwardSteps += 1;
  }
  const pred = argmax(last.logits, VOCAB.ANS_BASE, VOCAB.ANS_BASE + 8);
  const latencyMs = hrMs(start);
  const peakMemBytesFP32 = kvCacheBytes(kv.len, model.nLayers, model.dModel, 4);
  return {
    correct: pred === inst.yToken,
    pred: pred - VOCAB.ANS_BASE,
    latencyMs,
    flops,
    forwardSteps,
    commBytesFP32: 0,
    commBytesFP16: 0,
    peakMemBytesFP32,
    kvLenFinal: kv.len,
  };
}

function runSingleLatent(model, alignment, inst, { mSteps = 2, useAlignment = true } = {}) {
  const start = process.hrtime.bigint();
  const kv = model.createEmptyKvCache();
  let flops = 0;
  let forwardSteps = 0;
  let pos = 0;
  let last = null;
  const projFlops = useAlignment ? 2 * model.dModel * model.dModel : 0;

  for (const tok of [VOCAB.BOS, ...inst.xs, VOCAB.ROLE_SOLO]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  for (let stage = 0; stage < 3; stage += 1) {
    for (let s = 0; s < mSteps; s += 1) {
      const emb = model.projectHiddenToLatent(last.hidden, alignment, { useAlignment });
      flops += projFlops;
      last = model.forwardStep(emb, pos++, kv, { skipLmHead: true });
      flops += last.flops;
      forwardSteps += 1;
    }
    const isFinal = stage === 2;
    const sep = isFinal ? VOCAB.ANS : VOCAB.THINK;
    last = feedToken(model, kv, sep, pos++, { skipLmHead: !isFinal });
    flops += last.flops;
    forwardSteps += 1;
  }
  const pred = argmax(last.logits, VOCAB.ANS_BASE, VOCAB.ANS_BASE + 8);
  const latencyMs = hrMs(start);
  const peakMemBytesFP32 = kvCacheBytes(kv.len, model.nLayers, model.dModel, 4);
  return {
    correct: pred === inst.yToken,
    pred: pred - VOCAB.ANS_BASE,
    latencyMs,
    flops,
    forwardSteps,
    commBytesFP32: 0,
    commBytesFP16: 0,
    peakMemBytesFP32,
    kvLenFinal: kv.len,
  };
}

function runMultiNl(model, inst) {
  const start = process.hrtime.bigint();
  let flops = 0;
  let forwardSteps = 0;
  let commTokens = 0;
  let maxKvLen = 0;

  // Agent 1
  let kv = model.createEmptyKvCache();
  let pos = 0;
  let last = null;
  for (const tok of [VOCAB.BOS, ...inst.xs, VOCAB.ROLE_S1]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: pos !== 5 });
    flops += last.flops;
    forwardSteps += 1;
  }
  const t1a = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  last = feedToken(model, kv, t1a, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;
  const t1b = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  maxKvLen = Math.max(maxKvLen, kv.len);
  commTokens += 2;

  // Agent 2 (re-encodes prompt + discrete text message [t1a, t1b])
  kv = model.createEmptyKvCache();
  pos = 0;
  for (const tok of [VOCAB.BOS, ...inst.xs, VOCAB.MSG_SEP, t1a, t1b, VOCAB.ROLE_S2]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: pos !== 8 });
    flops += last.flops;
    forwardSteps += 1;
  }
  const t2a = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  last = feedToken(model, kv, t2a, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;
  const t2b = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  maxKvLen = Math.max(maxKvLen, kv.len);
  commTokens += 4;

  // Agent 3 (re-encodes prompt + discrete text message [t1a, t1b, t2a, t2b])
  kv = model.createEmptyKvCache();
  pos = 0;
  for (const tok of [VOCAB.BOS, ...inst.xs, VOCAB.MSG_SEP, t1a, t1b, t2a, t2b, VOCAB.ROLE_S3]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: pos !== 10 });
    flops += last.flops;
    forwardSteps += 1;
  }
  const t3a = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  last = feedToken(model, kv, t3a, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;
  const t3b = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  last = feedToken(model, kv, t3b, pos++, { skipLmHead: true });
  flops += last.flops;
  forwardSteps += 1;
  last = feedToken(model, kv, VOCAB.ANS, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;
  maxKvLen = Math.max(maxKvLen, kv.len);

  const pred = argmax(last.logits, VOCAB.ANS_BASE, VOCAB.ANS_BASE + 8);
  const latencyMs = hrMs(start);
  const commBytes = commTokens * 2;
  return {
    correct: pred === inst.yToken,
    pred: pred - VOCAB.ANS_BASE,
    latencyMs,
    flops,
    forwardSteps,
    commBytesFP32: commBytes,
    commBytesFP16: commBytes,
    peakMemBytesFP32: kvCacheBytes(maxKvLen, model.nLayers, model.dModel, 4),
    kvLenFinal: maxKvLen,
  };
}

function runMultiLatent(agents, inst, { mSteps = 2, useAlignment = true } = {}) {
  const start = process.hrtime.bigint();
  const [a1, a2, a3] = agents;
  let flops = 0;
  let forwardSteps = 0;
  let commBytesFP32 = 0;
  let commBytesFP16 = 0;
  const projFlops = useAlignment ? 2 * a1.model.dModel * a1.model.dModel : 0;

  // Agent 1
  let kv = a1.model.createEmptyKvCache();
  let pos = 0;
  let last = null;
  for (const tok of [VOCAB.BOS, ...inst.xs, VOCAB.ROLE_S1]) {
    last = feedToken(a1.model, kv, tok, pos++, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  for (let s = 0; s < mSteps; s += 1) {
    const emb = a1.model.projectHiddenToLatent(last.hidden, a1.alignment, { useAlignment });
    flops += projFlops;
    last = a1.model.forwardStep(emb, pos++, kv, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  commBytesFP32 += kvCacheBytes(kv.len, a1.model.nLayers, a1.model.dModel, 4);
  commBytesFP16 += kvCacheBytes(kv.len, a1.model.nLayers, a1.model.dModel, 2);
  kv = a1.model.cloneKvCache(kv);

  // Agent 2
  last = feedToken(a2.model, kv, VOCAB.ROLE_S2, pos++, { skipLmHead: true });
  flops += last.flops;
  forwardSteps += 1;
  for (let s = 0; s < mSteps; s += 1) {
    const emb = a2.model.projectHiddenToLatent(last.hidden, a2.alignment, { useAlignment });
    flops += projFlops;
    last = a2.model.forwardStep(emb, pos++, kv, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  commBytesFP32 += kvCacheBytes(kv.len, a2.model.nLayers, a2.model.dModel, 4);
  commBytesFP16 += kvCacheBytes(kv.len, a2.model.nLayers, a2.model.dModel, 2);
  kv = a2.model.cloneKvCache(kv);

  // Agent 3
  last = feedToken(a3.model, kv, VOCAB.ROLE_S3, pos++, { skipLmHead: true });
  flops += last.flops;
  forwardSteps += 1;
  for (let s = 0; s < mSteps; s += 1) {
    const emb = a3.model.projectHiddenToLatent(last.hidden, a3.alignment, { useAlignment });
    flops += projFlops;
    last = a3.model.forwardStep(emb, pos++, kv, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  last = feedToken(a3.model, kv, VOCAB.ANS, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;

  const pred = argmax(last.logits, VOCAB.ANS_BASE, VOCAB.ANS_BASE + 8);
  const latencyMs = hrMs(start);
  const peakMemBytesFP32 = kvCacheBytes(kv.len, a3.model.nLayers, a3.model.dModel, 4);
  return {
    correct: pred === inst.yToken,
    pred: pred - VOCAB.ANS_BASE,
    latencyMs,
    flops,
    forwardSteps,
    commBytesFP32,
    commBytesFP16,
    peakMemBytesFP32,
    kvLenFinal: kv.len,
  };
}

function runShardedNl(model, inst) {
  const start = process.hrtime.bigint();
  let flops = 0;
  let forwardSteps = 0;
  let commTokens = 0;
  let maxKvLen = 0;

  // Agent 1 sees ONLY shard 1: x1
  let kv = model.createEmptyKvCache();
  let pos = 0;
  let last = null;
  for (const tok of [VOCAB.BOS, VOCAB.ROLE_S1, inst.xs[0]]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: pos !== 3 });
    flops += last.flops;
    forwardSteps += 1;
  }
  const t1a = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  last = feedToken(model, kv, t1a, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;
  const t1b = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  maxKvLen = Math.max(maxKvLen, kv.len);
  commTokens += 2;

  // Agent 2 sees discrete [t1a, t1b] + ONLY shard 2: x2
  kv = model.createEmptyKvCache();
  pos = 0;
  for (const tok of [VOCAB.BOS, VOCAB.ROLE_S2, VOCAB.MSG_SEP, t1a, t1b, inst.xs[1]]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: pos !== 6 });
    flops += last.flops;
    forwardSteps += 1;
  }
  const t2a = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  last = feedToken(model, kv, t2a, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;
  const t2b = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  maxKvLen = Math.max(maxKvLen, kv.len);
  commTokens += 4;

  // Agent 3 sees discrete [t1a, t1b, t2a, t2b] + ONLY shard 3: x3
  kv = model.createEmptyKvCache();
  pos = 0;
  for (const tok of [VOCAB.BOS, VOCAB.ROLE_S3, VOCAB.MSG_SEP, t1a, t1b, t2a, t2b, inst.xs[2]]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: pos !== 8 });
    flops += last.flops;
    forwardSteps += 1;
  }
  const t3a = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  last = feedToken(model, kv, t3a, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;
  const t3b = argmax(last.logits, VOCAB.NL_BASE, VOCAB.NL_BASE + 4);
  last = feedToken(model, kv, t3b, pos++, { skipLmHead: true });
  flops += last.flops;
  forwardSteps += 1;
  last = feedToken(model, kv, VOCAB.ANS, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;
  maxKvLen = Math.max(maxKvLen, kv.len);

  const pred = argmax(last.logits, VOCAB.ANS_BASE, VOCAB.ANS_BASE + 8);
  const latencyMs = hrMs(start);
  const commBytes = commTokens * 2;
  return {
    correct: pred === inst.yToken,
    pred: pred - VOCAB.ANS_BASE,
    latencyMs,
    flops,
    forwardSteps,
    commBytesFP32: commBytes,
    commBytesFP16: commBytes,
    peakMemBytesFP32: kvCacheBytes(maxKvLen, model.nLayers, model.dModel, 4),
    kvLenFinal: maxKvLen,
  };
}

function runShardedLatent(model, alignment, inst, { mSteps = 2, useAlignment = true } = {}) {
  const start = process.hrtime.bigint();
  let flops = 0;
  let forwardSteps = 0;
  let commBytesFP32 = 0;
  let commBytesFP16 = 0;
  const projFlops = useAlignment ? 2 * model.dModel * model.dModel : 0;

  // Agent 1 sees ONLY shard 1: x1
  let kv = model.createEmptyKvCache();
  let pos = 0;
  let last = null;
  for (const tok of [VOCAB.BOS, VOCAB.ROLE_S1, inst.xs[0]]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  for (let s = 0; s < mSteps; s += 1) {
    const emb = model.projectHiddenToLatent(last.hidden, alignment, { useAlignment });
    flops += projFlops;
    last = model.forwardStep(emb, pos++, kv, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  commBytesFP32 += kvCacheBytes(kv.len, model.nLayers, model.dModel, 4);
  commBytesFP16 += kvCacheBytes(kv.len, model.nLayers, model.dModel, 2);
  kv = model.cloneKvCache(kv);

  // Agent 2 inherits KV + sees ONLY shard 2: x2
  for (const tok of [VOCAB.ROLE_S2, inst.xs[1]]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  for (let s = 0; s < mSteps; s += 1) {
    const emb = model.projectHiddenToLatent(last.hidden, alignment, { useAlignment });
    flops += projFlops;
    last = model.forwardStep(emb, pos++, kv, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  commBytesFP32 += kvCacheBytes(kv.len, model.nLayers, model.dModel, 4);
  commBytesFP16 += kvCacheBytes(kv.len, model.nLayers, model.dModel, 2);
  kv = model.cloneKvCache(kv);

  // Agent 3 inherits KV + sees ONLY shard 3: x3
  for (const tok of [VOCAB.ROLE_S3, inst.xs[2]]) {
    last = feedToken(model, kv, tok, pos++, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  for (let s = 0; s < mSteps; s += 1) {
    const emb = model.projectHiddenToLatent(last.hidden, alignment, { useAlignment });
    flops += projFlops;
    last = model.forwardStep(emb, pos++, kv, { skipLmHead: true });
    flops += last.flops;
    forwardSteps += 1;
  }
  last = feedToken(model, kv, VOCAB.ANS, pos++, { skipLmHead: false });
  flops += last.flops;
  forwardSteps += 1;

  const pred = argmax(last.logits, VOCAB.ANS_BASE, VOCAB.ANS_BASE + 8);
  const latencyMs = hrMs(start);
  return {
    correct: pred === inst.yToken,
    pred: pred - VOCAB.ANS_BASE,
    latencyMs,
    flops,
    forwardSteps,
    commBytesFP32,
    commBytesFP16,
    peakMemBytesFP32: kvCacheBytes(kv.len, model.nLayers, model.dModel, 4),
    kvLenFinal: kv.len,
  };
}

function summarizeTrials(trials) {
  const n = trials.length;
  const accuracy = mean(trials.map((t) => (t.correct ? 1 : 0)));
  return {
    n,
    accuracy: Number(accuracy.toFixed(4)),
    ci95: Number(ci95(accuracy, n).toFixed(4)),
    avgLatencyMs: Number(mean(trials.map((t) => t.latencyMs)).toFixed(4)),
    avgFlops: Math.round(mean(trials.map((t) => t.flops))),
    avgForwardSteps: Number(mean(trials.map((t) => t.forwardSteps)).toFixed(2)),
    avgCommBytesFP32: Math.round(mean(trials.map((t) => t.commBytesFP32))),
    avgCommBytesFP16: Math.round(mean(trials.map((t) => t.commBytesFP16))),
    peakMemBytesFP32: Math.round(Math.max(...trials.map((t) => t.peakMemBytesFP32))),
    avgKvLenFinal: Number(mean(trials.map((t) => t.kvLenFinal)).toFixed(2)),
  };
}

export function runExp19({
  trainCount = 450,
  testCount = 250,
  epochs = 14,
  batchSize = 16,
  lr = 1e-2,
  seed = 2026190,
  writeLogs = true,
} = {}) {
  const tStart = process.hrtime.bigint();
  const { train, test } = buildDataset({ trainCount, testCount, seed });

  const trainedA = trainModel({ trainData: train, seed: seed + 1, epochs, batchSize, lr });
  const trainedB = trainModel({ trainData: train, seed: seed + 2, epochs, batchSize, lr });

  const sameAgentsA = [trainedA, trainedA, trainedA];
  const sameAgentsB = [trainedB, trainedB, trainedB];
  // Fixed Q4 hetero test: sender Model_A -> receiver/solver Model_B (no bypass!)
  const heteroAgents = [trainedA, trainedA, trainedB];

  const evalGroups = [
    ['19a_iso_budget', 'A_single_nl', (inst) => runSingleNl(trainedA.model, inst)],
    ['19a_iso_budget', 'B_single_latent', (inst) => runSingleLatent(trainedA.model, trainedA.alignment, inst)],
    ['19a_iso_budget', 'C_multi_nl', (inst) => runMultiNl(trainedA.model, inst)],
    ['19a_iso_budget', 'D_multi_latent', (inst) => runMultiLatent(sameAgentsA, inst)],
    ['19b_sharded_view', 'C_sharded_nl', (inst) => runShardedNl(trainedA.model, inst)],
    ['19b_sharded_view', 'D_sharded_latent', (inst) => runShardedLatent(trainedA.model, trainedA.alignment, inst)],
    ['19c_diagnostics', 'D_modelB_ref', (inst) => runMultiLatent(sameAgentsB, inst)],
    ['19c_diagnostics', 'D_hetero_unaligned', (inst) => runMultiLatent(heteroAgents, inst)],
    ['19c_diagnostics', 'D_no_Wa', (inst) => runMultiLatent(sameAgentsA, inst, { useAlignment: false })],
  ];

  const jsonlRows = [];
  const summaries = {};
  for (const [exp, group, fn] of evalGroups) {
    const trials = test.map((inst, trialIdx) => {
      const r = fn(inst);
      const row = { exp, group, trialIdx, ...r };
      jsonlRows.push(row);
      return row;
    });
    summaries[group] = summarizeTrials(trials);
  }

  // Q3: Latent-step iteration sweep (m = 0, 1, 2 in-distribution; m = 3 OOD extrapolation)
  const latentStepsSweep = [];
  for (const mSteps of [0, 1, 2, 3]) {
    const bTrials = test.map((inst) => runSingleLatent(trainedA.model, trainedA.alignment, inst, { mSteps }));
    const dTrials = test.map((inst) => runMultiLatent(sameAgentsA, inst, { mSteps }));
    latentStepsSweep.push({
      mPerStage: mSteps,
      totalLatentSteps: mSteps * 3,
      extrapolation: mSteps === 3,
      B_single_latent: summarizeTrials(bTrials),
      D_multi_latent: summarizeTrials(dTrials),
    });
  }

  const sB = summaries.B_single_latent;
  const sD = summaries.D_multi_latent;
  const diffPp = Number(((sD.accuracy - sB.accuracy) * 100).toFixed(2));
  const combinedCiPp = Number((Math.sqrt(sB.ci95 * sB.ci95 + sD.ci95 * sD.ci95) * 100).toFixed(2));
  const bVsDVerdict = {
    B_accuracy: sB.accuracy,
    D_accuracy: sD.accuracy,
    delta_D_minus_B_pp: diffPp,
    combinedCi95_pp: combinedCiPp,
    flopsRatio_D_over_B: Number((sD.avgFlops / Math.max(1, sB.avgFlops)).toFixed(4)),
    commBytesFP32_D: sD.avgCommBytesFP32,
    commBytesFP32_B: sB.avgCommBytesFP32,
    dExceedsBStatistically: diffPp > combinedCiPp,
    interpretation:
      Math.abs(diffPp) <= combinedCiPp
        ? `在共享完整输入、相同权重与严格等 FLOPs（${sD.avgFlops} vs ${sB.avgFlops}）条件下，D 与 B 准确率无显著差异（${diffPp >= 0 ? '+' : ''}${diffPp}pp，95% 合成 CI ±${combinedCiPp}pp），而 D 额外付出了 ${sD.avgCommBytesFP32} B (FP32) / ${sD.avgCommBytesFP16} B (FP16) 的 KV 缓存通信开销。这支持关键假设：若输入和权重完全相同，LatentMAS 的收益主要来自连续潜空间思考本身，而非“拆成多个 Agent”的分布式结构。`
        : diffPp > combinedCiPp
          ? `在等 FLOPs 条件下，D 显著优于 B（+${diffPp}pp，超过合成 CI ±${combinedCiPp}pp）。`
          : `在等 FLOPs 条件下，B 显著优于 D（${diffPp}pp，超过合成 CI ±${combinedCiPp}pp），说明额外角色切换边界在共享输入时反而带来轻微干扰。`,
  };

  // Analytical real-LLM KV-cache bandwidth scaling reference (Qwen3-8B, BF16, 36 layers, 8 KV heads, dHead=128)
  const qwen3_8b_extrapolation = [512, 1024, 2048, 4096].map((seqLen) => {
    const kvBytesBf16 = estimateQwen3_8B_KvBytes(seqLen, {
      nLayers: 36,
      nKvHeads: 8,
      dHead: 128,
      bytesPerElem: 2,
    });
    const textBytes = 256 * 4;
    return {
      seqLen,
      kvBytesBf16,
      kvMB_Bf16: Number((kvBytesBf16 / (1024 * 1024)).toFixed(2)),
      approxTextBytes: textBytes,
      bandwidthMultipleVsText: Math.round(kvBytesBf16 / textBytes),
    };
  });

  const summary = {
    experiment: 'exp19_latent_mas',
    timestamp: new Date().toISOString(),
    runtime: `Node.js ${process.version}`,
    implementation: 'Pure-JS MiniLatentTransformer (L=2, d=20, H=4, dFF=40, untied W_in/W_out, exact KV cache & ridge W_a)',
    zeroLiveLlmCalls: true,
    dataset: {
      trainCount,
      testCount,
      taskName: '3-shard multi-attribute evidence integration (coarse bucket + fine nuance majority)',
      chanceAccuracy: 0.125,
      nlBottleneckTheoryCapSharded: 0.5,
      seed,
    },
    modelA: trainedA.trainStats,
    modelB: trainedB.trainStats,
    fiveQuestions: LATENT_MAS_FIVE_QUESTIONS,
    summaries,
    bVsDVerdict,
    latentStepsSweep,
    qwen3_8b_extrapolation,
    totalWallMs: Number(hrMs(tStart).toFixed(1)),
  };

  if (writeLogs) {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(LOGS_DIR, 'exp19_latent_mas.jsonl'),
      `${jsonlRows.map((r) => JSON.stringify(r)).join('\n')}\n`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(LOGS_DIR, 'exp19_latent_mas_summary.json'),
      JSON.stringify(summary, null, 2),
      'utf8',
    );
  }
  return summary;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const s = runExp19();
  console.log(`=== Experiment 19: LatentMAS Reproduction (${s.totalWallMs} ms) ===`);
  console.log(
    `Model A: loss ${s.modelA.initialLoss} -> ${s.modelA.finalLoss} | W_a cosine ${s.modelA.alignment.rawHiddenCosineSim} -> ${s.modelA.alignment.meanCosineSim}`,
  );
  console.log(
    `Model B: loss ${s.modelB.initialLoss} -> ${s.modelB.finalLoss} | W_a cosine ${s.modelB.alignment.rawHiddenCosineSim} -> ${s.modelB.alignment.meanCosineSim}`,
  );
  console.log('');
  for (const [k, v] of Object.entries(s.summaries)) {
    console.log(
      `${k.padEnd(20)} acc=${(v.accuracy * 100).toFixed(1)}% ±${(v.ci95 * 100).toFixed(1)}% | steps=${v.avgForwardSteps} | FLOPs=${v.avgFlops} | lat=${v.avgLatencyMs.toFixed(3)}ms | commFP32=${v.avgCommBytesFP32}B | memFP32=${v.peakMemBytesFP32}B`,
    );
  }
  console.log('');
  console.log('B vs D verdict:', s.bVsDVerdict.interpretation);
  console.log('');
  console.log('Latent steps sweep:');
  for (const row of s.latentStepsSweep) {
    console.log(
      `  m=${row.mPerStage} (total ${row.totalLatentSteps}${row.extrapolation ? ', OOD' : ''}): B=${(row.B_single_latent.accuracy * 100).toFixed(1)}% | D=${(row.D_multi_latent.accuracy * 100).toFixed(1)}%`,
    );
  }
}
