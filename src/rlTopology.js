/**
 * Experiment 6: Self-organizing Discussion Network Topology & Weights via REINFORCE.
 *
 * Uses mini-batch REINFORCE with EMA baseline, Adam optimizer, and decaying entropy
 * regularization to learn directed edge logits theta[i][j] (edge prob p = sigmoid(theta),
 * weight w = 0.25 + 1.75 * p) and per-unit speaking biases psi[i] for N=8 initially
 * identical units.
 *
 * Trains two regimes:
 *   - Regime A (commCost = 0.00): unconstrained performance maximization
 *   - Regime B (commCost = 0.28): bandwidth/communication-constrained self-organization
 *
 * Evaluates all learned networks + untrained baseline + classic topologies on
 * 100 completely unseen held-out test seeds (90000..90099).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from './rng.js';
import { runSimulation, computeGini } from './simulation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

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

function binaryEntropy(p) {
  const pc = clamp(p, 1e-6, 1 - 1e-6);
  return -(pc * Math.log(pc) + (1 - pc) * Math.log(1 - pc));
}

function computeReward(metrics, ticks, commCost) {
  const goalBonus = metrics.goalReached
    ? 1.0 + 0.4 * (1 - metrics.goalConsensusTick / ticks)
    : 0.0;
  const falsePenalty =
    (metrics.falseConsensusActiveAtEnd ? 0.6 : 0.0) +
    (metrics.falseConsensusReached ? 0.15 : 0.0);
  const commPenalty = commCost * Math.min(1.5, metrics.messagesSent / 1000);
  return goalBonus - falsePenalty - commPenalty;
}

/**
 * Samples a directed weighted custom network from policy parameters.
 */
function sampleCustomNetwork(theta, psi, n, rng, deterministic = false) {
  const adj = Array.from({ length: n }, () => new Array(n).fill(0));
  const neighbors = Array.from({ length: n }, () => []);
  const edgeWeights = Array.from({ length: n }, () => new Array(n).fill(0));
  const edges = [];

  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const p = sigmoid(theta[i][j]);
      const active = deterministic ? p >= 0.5 : rng.chance(p);
      if (active) {
        adj[i][j] = 1;
        neighbors[i].push(j);
        const w = 0.25 + 1.75 * p;
        edgeWeights[i][j] = Number(w.toFixed(4));
        edges.push({ from: i, to: j, weight: Number(w.toFixed(3)), prob: Number(p.toFixed(3)) });
      }
    }
  }

  const speakBias = psi.map((v) => Math.tanh(v));
  return { adj, customNetwork: { neighbors, edgeWeights, speakBias, edges } };
}

/**
 * Computes structural graph-theory metrics on a directed binary adjacency matrix.
 */
export function computeGraphMetrics(adj, speakBias = null) {
  const n = adj.length;
  const maxEdges = n * (n - 1);
  let edgeCount = 0;
  let reciprocalPairs = 0;
  let orderedPairs = 0;
  const outDeg = new Array(n).fill(0);
  const inDeg = new Array(n).fill(0);

  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      if (adj[i][j]) {
        edgeCount += 1;
        outDeg[i] += 1;
        inDeg[j] += 1;
        if (i < j) {
          orderedPairs += 1;
          if (adj[j][i]) reciprocalPairs += 1;
        }
      } else if (i < j && adj[j][i]) {
        orderedPairs += 1;
      }
    }
  }

  // Undirected view for clustering coefficient and greedy 2-partition modularity proxy
  const undir = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (adj[i][j] || adj[j][i]) {
        undir[i][j] = 1;
        undir[j][i] = 1;
      }
    }
  }

  let clustSum = 0;
  let clustCount = 0;
  for (let i = 0; i < n; i += 1) {
    const nbrs = [];
    for (let j = 0; j < n; j += 1) if (undir[i][j]) nbrs.push(j);
    const k = nbrs.length;
    if (k < 2) continue;
    let links = 0;
    for (let a = 0; a < k; a += 1) {
      for (let b = a + 1; b < k; b += 1) {
        if (undir[nbrs[a]][nbrs[b]]) links += 1;
      }
    }
    clustSum += (2 * links) / (k * (k - 1));
    clustCount += 1;
  }

  // Greedy 2-partition (Kernighan-Lin style local swaps) to measure modularity/community tendency
  const part = Array.from({ length: n }, (_, i) => (i < n / 2 ? 0 : 1));
  const undirEdgeTotal = undir.reduce((acc, row) => acc + row.reduce((a, b) => a + b, 0), 0) / 2;
  const calcModularity = (assignment) => {
    if (undirEdgeTotal === 0) return 0;
    const deg = undir.map((row) => row.reduce((a, b) => a + b, 0));
    let q = 0;
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        if (assignment[i] === assignment[j]) {
          q += undir[i][j] - (deg[i] * deg[j]) / (2 * undirEdgeTotal);
        }
      }
    }
    return q / (2 * undirEdgeTotal);
  };

  let bestQ = calcModularity(part);
  for (let pass = 0; pass < 4; pass += 1) {
    let improved = false;
    for (let i = 0; i < n; i += 1) {
      part[i] = 1 - part[i];
      const q = calcModularity(part);
      if (q > bestQ + 1e-6) {
        bestQ = q;
        improved = true;
      } else {
        part[i] = 1 - part[i];
      }
    }
    if (!improved) break;
  }

  let speakBiasSpread = 0;
  if (Array.isArray(speakBias) && speakBias.length > 0) {
    const mean = speakBias.reduce((a, b) => a + b, 0) / speakBias.length;
    const variance =
      speakBias.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / speakBias.length;
    speakBiasSpread = Math.sqrt(variance);
  }

  return {
    edgeCount,
    edgeDensity: Number((edgeCount / maxEdges).toFixed(3)),
    meanOutDegree: Number((edgeCount / n).toFixed(3)),
    outDegreeGini: Number(computeGini(outDeg).toFixed(3)),
    inDegreeGini: Number(computeGini(inDeg).toFixed(3)),
    reciprocity: orderedPairs > 0 ? Number((reciprocalPairs / orderedPairs).toFixed(3)) : 0,
    clusteringCoeff: clustCount > 0 ? Number((clustSum / clustCount).toFixed(3)) : 0,
    modularity: Number(bestQ.toFixed(3)),
    speakBiasSpread: Number(speakBiasSpread.toFixed(3)),
  };
}

/**
 * Trains a directed weighted discussion topology via mini-batch REINFORCE + Adam.
 */
export function trainRlTopology(options = {}) {
  const {
    regime = 'comm_free',
    unitCount = 8,
    ticks = 80,
    updates = 60,
    batchSize = 12,
    lr = 0.14,
    commCost = 0.0,
    entropyInit = 0.05,
    entropyFinal = 0.005,
    seed = 2026,
    trainSeedBase = 10000,
    problemGraph = 'synthesis_with_trap',
    memoryCapacity = 4,
    speakingOrder = 'free_competition',
    interruptPolicy = 'immediate_interrupt',
    blackboardMode = 'structured',
  } = options;

  const n = unitCount;
  const rng = createRng(seed);

  // Initialize symmetric zero logits: all units start identically (p = 0.5, speakBias = 0)
  const theta = Array.from({ length: n }, () => new Array(n).fill(0));
  const psi = new Array(n).fill(0);

  // Adam state
  const mTheta = Array.from({ length: n }, () => new Array(n).fill(0));
  const vTheta = Array.from({ length: n }, () => new Array(n).fill(0));
  const mPsi = new Array(n).fill(0);
  const vPsi = new Array(n).fill(0);
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;

  let baseline = null;
  const trainLog = [];

  for (let step = 1; step <= updates; step += 1) {
    const progress = (step - 1) / Math.max(1, updates - 1);
    const entropyCoef = entropyInit * (1 - progress) + entropyFinal * progress;

    const gradTheta = Array.from({ length: n }, () => new Array(n).fill(0));
    const gradPsi = new Array(n).fill(0);

    const rollouts = [];
    let rewardSum = 0;
    let goals = 0;
    let falseHits = 0;
    let falseEnds = 0;
    let msgSum = 0;
    let edgeSum = 0;

    for (let b = 0; b < batchSize; b += 1) {
      const { adj, customNetwork } = sampleCustomNetwork(theta, psi, n, rng, false);
      // Use a small independent exploration noise on speakBias during rollout
      const psiNoise = Array.from({ length: n }, () => (rng.next() - 0.5) * 0.45);
      const noisyNetwork = {
        ...customNetwork,
        speakBias: psi.map((v, i) => Math.tanh(v + psiNoise[i])),
      };
      const simSeed = trainSeedBase + step * 100 + b;
      const res = runSimulation({
        seed: simSeed,
        ticks,
        unitCount: n,
        problemGraph,
        topology: 'custom',
        customNetwork: noisyNetwork,
        speakingOrder,
        interruptPolicy,
        blackboardMode,
        memoryCapacity,
        recordTrace: false,
      });

      const reward = computeReward(res.metrics, ticks, commCost);
      rewardSum += reward;
      if (res.metrics.goalReached) goals += 1;
      if (res.metrics.falseConsensusReached) falseHits += 1;
      if (res.metrics.falseConsensusActiveAtEnd) falseEnds += 1;
      msgSum += res.metrics.messagesSent;
      edgeSum += customNetwork.edges.length;
      rollouts.push({ adj, psiNoise, reward });
    }

    const batchMeanReward = rewardSum / batchSize;
    baseline = baseline === null ? batchMeanReward : 0.8 * baseline + 0.2 * batchMeanReward;

    // Accumulate REINFORCE gradient with advantage normalization
    let advVar = 0;
    for (const ro of rollouts) {
      const adv = ro.reward - baseline;
      advVar += adv * adv;
    }
    const advStd = Math.sqrt(advVar / batchSize) + 1e-4;

    let meanEntropy = 0;
    let meanProb = 0;
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        if (i === j) continue;
        const p = sigmoid(theta[i][j]);
        meanProb += p;
        meanEntropy += binaryEntropy(p);
        let g = 0;
        for (const ro of rollouts) {
          const adv = (ro.reward - baseline) / advStd;
          g += adv * (ro.adj[i][j] - p);
        }
        g /= batchSize;
        // Gradient of entropy H(p) w.r.t. logit theta: -theta * p * (1 - p)
        g += entropyCoef * (-theta[i][j] * p * (1 - p));
        gradTheta[i][j] = g;
      }
      let gp = 0;
      for (const ro of rollouts) {
        const adv = (ro.reward - baseline) / advStd;
        gp += adv * ro.psiNoise[i];
      }
      gradPsi[i] = gp / batchSize;
    }
    const pairCount = n * (n - 1);
    meanEntropy /= pairCount;
    meanProb /= pairCount;

    // Adam ascent step
    const b1c = 1 - Math.pow(beta1, step);
    const b2c = 1 - Math.pow(beta2, step);
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        if (i === j) continue;
        const g = gradTheta[i][j];
        mTheta[i][j] = beta1 * mTheta[i][j] + (1 - beta1) * g;
        vTheta[i][j] = beta2 * vTheta[i][j] + (1 - beta2) * g * g;
        const mh = mTheta[i][j] / b1c;
        const vh = vTheta[i][j] / b2c;
        theta[i][j] = clamp(theta[i][j] + (lr * mh) / (Math.sqrt(vh) + eps), -3.5, 3.5);
      }
      const gp = gradPsi[i];
      mPsi[i] = beta1 * mPsi[i] + (1 - beta1) * gp;
      vPsi[i] = beta2 * vPsi[i] + (1 - beta2) * gp * gp;
      const mph = mPsi[i] / b1c;
      const vph = vPsi[i] / b2c;
      psi[i] = clamp(psi[i] + (lr * 0.6 * mph) / (Math.sqrt(vph) + eps), -2.5, 2.5);
    }

    trainLog.push({
      regime,
      step,
      batchMeanReward: Number(batchMeanReward.toFixed(4)),
      baseline: Number(baseline.toFixed(4)),
      goalRate: Number((goals / batchSize).toFixed(3)),
      falseHitRate: Number((falseHits / batchSize).toFixed(3)),
      falseEndRate: Number((falseEnds / batchSize).toFixed(3)),
      meanMsgs: Number((msgSum / batchSize).toFixed(1)),
      sampledEdgeDensity: Number((edgeSum / (batchSize * pairCount)).toFixed(3)),
      meanEdgeProb: Number(meanProb.toFixed(3)),
      meanEntropy: Number(meanEntropy.toFixed(3)),
    });
  }

  const probs = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => (i === j ? 0 : Number(sigmoid(theta[i][j]).toFixed(3)))),
  );
  const det = sampleCustomNetwork(theta, psi, n, rng, true);
  const graphMetrics = computeGraphMetrics(det.adj, det.customNetwork.speakBias);

  return {
    regime,
    commCost,
    theta,
    probs,
    psi,
    learnedAdj: det.adj,
    customNetwork: det.customNetwork,
    graphMetrics,
    trainLog,
  };
}

function evaluateNetwork(label, simConfigBase, evalTrials, evalSeedBase, commCostForReward = 0.28) {
  const records = [];
  let rewardFreeSum = 0;
  let rewardCostSum = 0;
  let goals = 0;
  let falseEnds = 0;
  let msgSum = 0;

  for (let i = 0; i < evalTrials; i += 1) {
    const seed = evalSeedBase + i;
    const res = runSimulation({ ...simConfigBase, seed, recordTrace: false });
    const m = res.metrics;
    const rFree = computeReward(m, simConfigBase.ticks, 0);
    const rCost = computeReward(m, simConfigBase.ticks, commCostForReward);
    rewardFreeSum += rFree;
    rewardCostSum += rCost;
    if (m.goalReached) goals += 1;
    if (m.falseConsensusActiveAtEnd) falseEnds += 1;
    msgSum += m.messagesSent;
    records.push({
      exp: 'exp6_eval',
      variant: label,
      seed,
      rewardFree: Number(rFree.toFixed(4)),
      rewardCost: Number(rCost.toFixed(4)),
      metrics: m,
    });
  }

  return {
    label,
    trials: evalTrials,
    goalRate: goals / evalTrials,
    falseEndRate: falseEnds / evalTrials,
    meanMsgs: msgSum / evalTrials,
    meanRewardFree: rewardFreeSum / evalTrials,
    meanRewardCost: rewardCostSum / evalTrials,
    records,
  };
}

export function runExp6() {
  console.log('=== Experiment 6: RL Self-Organizing Discussion Topology (REINFORCE) ===');
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  const baseEnv = {
    problemGraph: 'synthesis_with_trap',
    ticks: 80,
    unitCount: 8,
    memoryCapacity: 4,
    speakingOrder: 'free_competition',
    interruptPolicy: 'immediate_interrupt',
    blackboardMode: 'structured',
  };

  const regimeA = trainRlTopology({
    ...baseEnv,
    regime: 'rl_comm_free',
    commCost: 0.0,
    updates: 60,
    batchSize: 12,
    lr: 0.14,
    seed: 20261,
    trainSeedBase: 10000,
  });
  console.log(
    `  Trained rl_comm_free: finalProb=${regimeA.trainLog.at(-1).meanEdgeProb}, density=${regimeA.graphMetrics.edgeDensity}, modularity=${regimeA.graphMetrics.modularity}`,
  );

  const regimeB = trainRlTopology({
    ...baseEnv,
    regime: 'rl_comm_cost',
    commCost: 0.28,
    updates: 60,
    batchSize: 12,
    lr: 0.14,
    seed: 20262,
    trainSeedBase: 20000,
  });
  console.log(
    `  Trained rl_comm_cost: finalProb=${regimeB.trainLog.at(-1).meanEdgeProb}, density=${regimeB.graphMetrics.edgeDensity}, modularity=${regimeB.graphMetrics.modularity}`,
  );

  // Save training curves
  const trainPath = path.join(LOGS_DIR, 'exp6_rl_topology_train.jsonl');
  const allTrain = regimeA.trainLog.concat(regimeB.trainLog);
  fs.writeFileSync(trainPath, allTrain.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  // Untrained random network (fixed seed p=0.5 baseline)
  const rng0 = createRng(999);
  const zeroTheta = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const zeroPsi = new Array(8).fill(0);
  const untrainedSample = sampleCustomNetwork(zeroTheta, zeroPsi, 8, rng0, false);

  // Held-out evaluation on 100 completely unseen seeds (90000..90099)
  const evalTrials = 100;
  const evalSeedBase = 90000;
  const evalSummaries = [
    evaluateNetwork('untrained_random', { ...baseEnv, topology: 'custom', customNetwork: untrainedSample.customNetwork }, evalTrials, evalSeedBase),
    evaluateNetwork('rl_comm_free', { ...baseEnv, topology: 'custom', customNetwork: regimeA.customNetwork }, evalTrials, evalSeedBase),
    evaluateNetwork('rl_comm_cost', { ...baseEnv, topology: 'custom', customNetwork: regimeB.customNetwork }, evalTrials, evalSeedBase),
    evaluateNetwork('baseline_isolated', { ...baseEnv, topology: 'isolated', blackboardMode: 'off' }, evalTrials, evalSeedBase),
    evaluateNetwork('baseline_all_to_all', { ...baseEnv, topology: 'all_to_all' }, evalTrials, evalSeedBase),
    evaluateNetwork('baseline_ring', { ...baseEnv, topology: 'ring' }, evalTrials, evalSeedBase),
    evaluateNetwork('baseline_groups_bridge', { ...baseEnv, topology: 'groups_bridge' }, evalTrials, evalSeedBase),
    evaluateNetwork('baseline_star_leader', { ...baseEnv, topology: 'star_leader' }, evalTrials, evalSeedBase),
  ];

  const evalRecords = evalSummaries.flatMap((s) => s.records);
  const evalPath = path.join(LOGS_DIR, 'exp6_rl_topology_eval.jsonl');
  fs.writeFileSync(evalPath, evalRecords.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  for (const s of evalSummaries) {
    console.log(
      `  [held-out] ${s.label}: Goal=${(s.goalRate * 100).toFixed(1)}%, EndFalse=${(s.falseEndRate * 100).toFixed(1)}%, R_free=${s.meanRewardFree.toFixed(3)}, R_cost=${s.meanRewardCost.toFixed(3)}, Msgs=${s.meanMsgs.toFixed(0)}`,
    );
  }

  const networksPath = path.join(LOGS_DIR, 'exp6_rl_topology_networks.json');
  fs.writeFileSync(
    networksPath,
    JSON.stringify(
      {
        evalTrials,
        evalSeedBase,
        untrainedRandom: {
          adj: untrainedSample.adj,
          graphMetrics: computeGraphMetrics(untrainedSample.adj, untrainedSample.customNetwork.speakBias),
        },
        rlCommFree: {
          commCost: regimeA.commCost,
          probs: regimeA.probs,
          adj: regimeA.learnedAdj,
          speakBias: regimeA.customNetwork.speakBias.map((v) => Number(v.toFixed(3))),
          graphMetrics: regimeA.graphMetrics,
        },
        rlCommCost: {
          commCost: regimeB.commCost,
          probs: regimeB.probs,
          adj: regimeB.learnedAdj,
          speakBias: regimeB.customNetwork.speakBias.map((v) => Number(v.toFixed(3))),
          graphMetrics: regimeB.graphMetrics,
        },
      },
      null,
      2,
    ),
    'utf8',
  );

  return { trainPath, evalPath, networksPath, evalSummaries, regimeA, regimeB };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  runExp6();
}
