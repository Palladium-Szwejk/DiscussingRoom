/**
 * Role-Free Self-Organizing Evolution Pool (DiscussingRoom Runtime v0.2 — Phase 2).
 *
 * Key design principles:
 *   - NO fixed corporate roles (no hardcoded manager/scout/inspector).
 *   - Starts with `initialNodes` (default 7) equal peer nodes on the cheapest `fast` tier.
 *   - Round 1: Isolated parallel sprouting breaks anchoring bias.
 *   - Round 2+: Peers read ONLY incoming graph neighbors' top artifacts +
 *     [REVOKED_DO_NOT_REPEAT] + curated active memory notes, and autonomously
 *     choose `crossover` | `refine` | `sprout` | `critique_prune`.
 *   - Between rounds: Local credit updates edges; a Dr.GRPO floored-advantage
 *     (`denom = max(0.25, std)`) policy controller mutates pool structure:
 *     `retire_weak` | `upgrade_bottleneck` | `spawn_diverse` | `rewire_bridges` | `keep_evolving`.
 *   - Strict Quota Guard tracks and caps total calls, strong calls, and upgrades.
 *   - Writes ONLY high-importance lessons into SharedMemoryPool (editable & revocable).
 */

import { computeTaskSignature } from './task.js';
import { RevocableBlackboardV2, extractJsonBlock } from './blackboard.js';
import { DynamicTopology } from './topology.js';
import { RuntimeTelemetry } from './telemetry.js';
import { TIER_LADDER } from './adapters/router.js';
import {
  extractPeerObservation,
  computeLineageCredits,
  PeerActorCritic,
  replayTrainPeerPolicy,
} from './marl.js';

const STRUCT_ACTIONS = [
  'retire_weak',
  'upgrade_bottleneck',
  'downgrade_surplus',
  'switch_family',
  'spawn_diverse',
  'rewire_bridges',
  'keep_evolving',
];

const HIGH_COST_RUNGS = new Set(['deep', 'frontier', 'strong']);

const STRUCT_FEATURE_DIM = 8;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function softmax(logits, temp = 0.9) {
  const t = Math.max(0.15, Number(temp) || 0.9);
  let maxL = -Infinity;
  for (const x of logits) if (x / t > maxL) maxL = x / t;
  const exps = logits.map((x) => Math.exp(x / t - maxL));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

export function computePoolReward({
  passed = false,
  finalBestScore = 0,
  gainOverRound1 = 0,
  weightedCost = 0,
  costScale = 15000,
  lambdaCost = 0.12,
} = {}) {
  const normCost = Math.min(2.5, Math.max(0, Number(weightedCost) / Math.max(1, costScale)));
  const r =
    Number(finalBestScore || 0) +
    (passed ? 0.5 : 0) +
    0.6 * Math.max(-0.5, Number(gainOverRound1 || 0)) -
    lambdaCost * normCost;
  return Number(r.toFixed(6));
}

/**
 * Zero-cost offline Dr.GRPO replay training over stored episode trajectories
 * inside SharedMemoryPool (squeezes far more RL learning from every real run
 * and incorporates human taste feedback immediately).
 */
export function replayTrainPoolPolicy(
  memoryPool,
  { epochs = 3, learningRate = 0.04, minAdvantageStd = 0.25, limit = 30 } = {},
) {
  if (!memoryPool || typeof memoryPool.getReplayEpisodes !== 'function') {
    return { epochsRun: 0, episodesUsed: 0, updatesApplied: 0, meanReward: 0 };
  }
  const episodes = memoryPool.getReplayEpisodes(limit).filter(
    (e) => Array.isArray(e.structuralSteps) && e.structuralSteps.length > 0 && Number.isFinite(e.reward),
  );
  const state = memoryPool.getPoolPolicyState();
  if (!state || !Array.isArray(state.weights) || state.weights.length !== STRUCT_ACTIONS.length || episodes.length < 2) {
    return { epochsRun: 0, episodesUsed: episodes.length, updatesApplied: 0, meanReward: 0 };
  }

  const weights = state.weights.map((row) => row.map((v) => (Number.isFinite(v) ? v : 0)));
  const rewards = episodes.map((e) => e.reward);
  const meanR = rewards.reduce((a, b) => a + b, 0) / rewards.length;
  const varR = rewards.reduce((acc, r) => acc + (r - meanR) ** 2, 0) / rewards.length;
  const denom = Math.max(Math.max(0.1, Number(minAdvantageStd) || 0.25), Math.sqrt(varR));

  let updatesApplied = 0;
  for (let ep = 0; ep < epochs; ep += 1) {
    for (const episode of episodes) {
      const advantage = (episode.reward - meanR) / denom;
      if (Math.abs(advantage) <= 1e-6) continue;
      for (const step of episode.structuralSteps) {
        if (!Array.isArray(step.validIndices) || step.validIndices.length <= 1) continue;
        for (let k = 0; k < step.validIndices.length; k += 1) {
          const ai = step.validIndices[k];
          if (!weights[ai]) continue;
          const ind = k === step.chosenLocalIdx ? 1 : 0;
          const prob = Number.isFinite(step.probs?.[k]) ? step.probs[k] : 1 / step.validIndices.length;
          const grad = advantage * (ind - prob);
          for (let f = 0; f < Math.min(STRUCT_FEATURE_DIM, weights[ai].length); f += 1) {
            const feat = Number.isFinite(step.features?.[f]) ? step.features[f] : 0;
            weights[ai][f] = Number(
              Math.max(-4, Math.min(4, weights[ai][f] + learningRate * grad * feat)).toFixed(6),
            );
          }
        }
      }
      updatesApplied += 1;
    }
  }

  memoryPool.setPoolPolicyState({
    ...state,
    weights,
    updatesApplied: Number(state.updatesApplied ?? 0) + updatesApplied,
  });

  return {
    epochsRun: epochs,
    episodesUsed: episodes.length,
    updatesApplied,
    meanReward: Number(meanR.toFixed(4)),
  };
}

function parsePeerArtifact(reply, node, round) {
  const raw = String(reply || '').trim();
  const parsed = extractJsonBlock(raw);
  if (parsed && typeof parsed === 'object') {
    const html = typeof parsed.html === 'string'
      ? parsed.html
      : parsed.files && typeof parsed.files['index.html'] === 'string'
        ? parsed.files['index.html']
        : '';
    return {
      move: ['crossover', 'refine', 'sprout', 'critique_prune'].includes(parsed.move)
        ? parsed.move
        : round === 1 ? 'sprout' : 'refine',
      title: String(parsed.title || `${node.id}_r${round}`),
      style: String(parsed.style || ''),
      summary: String(parsed.summary || parsed.title || `Peer ${node.id} proposal`).slice(0, 260),
      parentIds: Array.isArray(parsed.parentIds) ? parsed.parentIds.map(String) : [],
      html,
      content: typeof parsed.content === 'string' ? parsed.content : '',
      raw: parsed,
    };
  }
  // Fallback if peer outputs raw HTML directly without JSON wrapper
  const looksHtml = /<html[\s>]|<!doctype html>/i.test(raw);
  return {
    move: round === 1 ? 'sprout' : 'refine',
    title: `${node.id}_r${round}`,
    style: '',
    summary: raw.replace(/\s+/g, ' ').slice(0, 200) || `Peer ${node.id} draft`,
    parentIds: [],
    html: looksHtml ? raw : '',
    content: looksHtml ? '' : raw,
    raw: null,
  };
}

function buildPeerPrompt({
  goal,
  kind,
  node,
  round,
  neighborArtifacts,
  revokedText,
  curatedHeuristics,
  curatedAntiPatterns,
  suggestedMove = null,
}) {
  const parts = [
    `GOAL:\n${goal}`,
    `NODE_CONTEXT: You are equal peer ${node.id} (tier=${node.tier}, family=${node.providerFamily}, round=${round}). No fixed role is assigned.`,
  ];

  if (curatedHeuristics?.length) {
    parts.push(`CURATED_LESSONS:\n${curatedHeuristics.map((h) => `- ${h}`).join('\n')}`);
  }
  if (curatedAntiPatterns?.length) {
    parts.push(`KNOWN_MISTAKES_TO_AVOID:\n${curatedAntiPatterns.map((a) => `- ${a}`).join('\n')}`);
  }

  if (round === 1) {
    parts.push(
      'ROUND_1_ISOLATED: You cannot see other peers yet. Propose one genuinely distinct, bold, polished solution.',
    );
  } else {
    const nbBlock = neighborArtifacts.length > 0
      ? neighborArtifacts
          .map((a) => {
            const def = a.evalResult?.defects?.length
              ? ` | Defects: ${a.evalResult.defects.slice(0, 2).join('; ')}`
              : '';
            return `- [${a.id}] from=${a.author} score=${a.evalResult?.score ?? 0} style="${a.style || 'n/a'}": ${a.summary}${def}`;
          })
          .join('\n')
      : '(no surviving neighbor artifacts yet — propose a fresh direction)';
    parts.push(`NEIGHBOR_ARTIFACTS:\n${nbBlock}`);
    if (revokedText) {
      parts.push(`REVOKED_DO_NOT_REPEAT:\n${revokedText}`);
    }
    parts.push(
      `${suggestedMove ? `RL_POLICY_MOVE: "${suggestedMove}" (selected by shared peer Actor-Critic from your local state). ` : ''}Choose move: "crossover" (combine strengths of 2+ neighbors), "refine" (upgrade best neighbor & fix defects), "sprout" (try a completely new angle), or "critique_prune".`,
    );
  }

  if (kind === 'ecard') {
    parts.push(
      'Return strict JSON only: { "move": "sprout|crossover|refine|critique_prune", "title": "...", "style": "...", "summary": "1-sentence highlight", "parentIds": ["neighbor artifact ids used"], "html": "complete standalone <!doctype html>..." }',
    );
  } else {
    parts.push(
      'Return strict JSON only: { "move": "sprout|crossover|refine|critique_prune", "title": "...", "summary": "1-sentence highlight", "parentIds": ["neighbor artifact ids used"], "content": "complete solution" }',
    );
  }
  return parts.join('\n\n');
}

export class SelfOrganizingPool {
  constructor({
    router,
    evaluator,
    memoryPool = null,
    telemetry = null,
    initialNodes = 7,
    minNodes = 2,
    maxNodes = 12,
    initialTier = 'eco',
    tierLadder = TIER_LADDER,
    maxRounds = 3,
    maxUpgrades = 2,
    maxStrongCalls = 3,
    maxTotalCalls = 28,
    targetScore = 0.92,
    learningRate = 0.12,
    minAdvantageStd = 0.25,
    seed = null,
    providerFamilies = ['default'],
    onEvent = null,
  } = {}) {
    if (!router || typeof router.call !== 'function') {
      throw new Error('SelfOrganizingPool requires a ModelRouter.');
    }
    if (typeof evaluator !== 'function') {
      throw new Error('SelfOrganizingPool requires an async/sync evaluator(artifact) function.');
    }
    this.router = router;
    this.evaluator = evaluator;
    this.memoryPool = memoryPool;
    this.telemetry = telemetry || new RuntimeTelemetry();
    this.initialNodes = initialNodes;
    this.minNodes = minNodes;
    this.maxNodes = maxNodes;
    this.tierLadder = Array.isArray(tierLadder) && tierLadder.length >= 2 ? [...tierLadder] : [...TIER_LADDER];
    this.initialTier = this.tierLadder.includes(initialTier) ? initialTier : this.tierLadder[0];
    this.maxRounds = Math.max(1, Math.floor(Number(maxRounds) || 3));
    this.maxUpgrades = Math.max(0, Math.floor(Number(maxUpgrades) || 2));
    this.maxStrongCalls = Math.max(0, Math.floor(Number(maxStrongCalls) || 3));
    this.maxTotalCalls = Math.max(1, Math.floor(Number(maxTotalCalls) || 28));
    this.targetScore = Math.min(1, Math.max(0.5, Number(targetScore) || 0.92));
    this.learningRate = learningRate;
    this.minAdvantageStd = Math.max(0.1, Number(minAdvantageStd) || 0.25);
    const routerFamilies = typeof router.listFamilies === 'function' ? router.listFamilies() : ['default'];
    this.providerFamilies =
      Array.isArray(providerFamilies) && providerFamilies.length > 0 && !(providerFamilies.length === 1 && providerFamilies[0] === 'default')
        ? providerFamilies
        : routerFamilies;
    this.onEvent = typeof onEvent === 'function' ? onEvent : () => {};
    this._rng = seed !== null && Number.isFinite(seed) ? mulberry32(seed) : Math.random;

    // Structural RL policy weights W[actionIdx][featureIdx]
    this.weights = STRUCT_ACTIONS.map(() => new Array(STRUCT_FEATURE_DIM).fill(0));
    this._initStructuralPriors();
    this.rewardHistory = [];
    this.updatesApplied = 0;

    if (this.memoryPool) {
      const saved = this.memoryPool.getPoolPolicyState();
      if (saved && Array.isArray(saved.weights) && saved.weights.length === STRUCT_ACTIONS.length) {
        this.loadPolicyState(saved);
      }
    }

    // Shared-parameter invariant PeerActorCritic (transfers zero-shot across org sizes & new models)
    this.peerAgent = new PeerActorCritic({ seed, minAdvantageStd });
    if (this.memoryPool && typeof this.memoryPool.getPeerPolicyState === 'function') {
      const savedPeer = this.memoryPool.getPeerPolicyState();
      if (savedPeer) this.peerAgent.loadState(savedPeer);
    }
  }

  _initStructuralPriors() {
    // Features: [1, bestScore, scoreGain, diversity, defectRate, activeNorm, upgradesLeftNorm, roundNorm]
    const idx = Object.fromEntries(STRUCT_ACTIONS.map((n, i) => [n, i]));
    this.weights[idx.retire_weak] = [0.22, 0.2, 0.1, 0, 0.28, 0.65, 0, 0.2];
    this.weights[idx.upgrade_bottleneck] = [0.22, -0.35, -0.1, 0, 0.55, 0, 0.75, 0.25];
    this.weights[idx.downgrade_surplus] = [0.05, 0.45, 0.25, 0, -0.35, 0.1, -0.25, 0.1];
    this.weights[idx.switch_family] = [0.25, -0.2, -0.15, -0.25, 0.35, 0.1, 0, 0.2];
    this.weights[idx.spawn_diverse] = [-0.15, -0.15, -0.2, -0.55, 0.1, -0.5, 0, -0.1];
    this.weights[idx.rewire_bridges] = [0.3, 0.1, 0.15, 0.35, -0.1, 0.2, 0, 0.1];
    this.weights[idx.keep_evolving] = [0.05, 0.35, 0.3, 0.1, -0.3, 0, 0, 0];
  }

  _chooseStructuralAction(features, validActions) {
    if (validActions.length === 0) return null;
    if (validActions.length === 1) {
      return { actionName: validActions[0], validIndices: [STRUCT_ACTIONS.indexOf(validActions[0])], probs: [1], chosenLocalIdx: 0 };
    }
    const validIndices = validActions.map((n) => STRUCT_ACTIONS.indexOf(n));
    const logits = validIndices.map((ai) => {
      let s = 0;
      for (let f = 0; f < STRUCT_FEATURE_DIM; f += 1) s += this.weights[ai][f] * features[f];
      return s;
    });
    const probs = softmax(logits, 0.85);
    const u = this._rng();
    let cdf = 0;
    let chosenLocalIdx = 0;
    for (let i = 0; i < probs.length; i += 1) {
      cdf += probs[i];
      if (u <= cdf) {
        chosenLocalIdx = i;
        break;
      }
    }
    return {
      actionName: validActions[chosenLocalIdx],
      validIndices,
      probs,
      chosenLocalIdx,
    };
  }

  _applyStructuralAction(actionName, topology, roundResults, round, taskKind = 'custom') {
    const active = topology.getActiveNodes();
    const sortedByCredit = [...active].sort((a, b) => a.credit - b.credit);
    const sortedDesc = [...sortedByCredit].reverse();

    switch (actionName) {
      case 'retire_weak': {
        const weakest = sortedByCredit[0];
        if (!weakest) return { applied: false, actionName };
        const res = topology.retireNode(weakest.id, `low credit (${weakest.credit.toFixed(2)})`, round);
        return { applied: res.ok, actionName, detail: res.ok ? `retired ${weakest.id}` : res.reason };
      }
      case 'upgrade_bottleneck': {
        const topRung = this.tierLadder[this.tierLadder.length - 1];
        const candidate = sortedDesc.find((n) => n.tier !== topRung);
        if (!candidate) return { applied: false, actionName };
        const res = topology.upgradeNode(candidate.id, round);
        return { applied: res.ok, actionName, detail: res.ok ? `upgraded ${candidate.id} ${res.fromTier}->${res.toTier}` : res.reason };
      }
      case 'downgrade_surplus': {
        const lowRung = this.tierLadder[0];
        const candidate = sortedDesc.find((n) => n.tier !== lowRung);
        if (!candidate) return { applied: false, actionName };
        const res = topology.downgradeNode(candidate.id, round);
        return { applied: res.ok, actionName, detail: res.ok ? `downgraded ${candidate.id} ${res.fromTier}->${res.toTier}` : res.reason };
      }
      case 'switch_family': {
        const families = topology.providerFamilies;
        if (families.length < 2) return { applied: false, actionName, detail: 'only 1 family available' };
        const struggling = sortedByCredit[0];
        if (!struggling) return { applied: false, actionName };
        const altFamilies = families.filter((f) => f !== struggling.providerFamily);
        let targetFamily = altFamilies[0];
        if (this.memoryPool && typeof this.memoryPool.rankModels === 'function') {
          const ranked = this.memoryPool.rankModels({ taskKind, includeExploration: true });
          const topAlt = ranked.find((r) => altFamilies.includes(r.family));
          if (topAlt) targetFamily = topAlt.family;
        } else {
          // Pick least-represented alternate family for diversity
          const counts = new Map(altFamilies.map((f) => [f, 0]));
          for (const n of active) if (counts.has(n.providerFamily)) counts.set(n.providerFamily, counts.get(n.providerFamily) + 1);
          targetFamily = [...counts.entries()].sort((a, b) => a[1] - b[1])[0][0];
        }
        const res = topology.switchNodeFamily(struggling.id, targetFamily, round);
        return {
          applied: res.ok,
          actionName,
          detail: res.ok ? `switched ${struggling.id} ${res.fromFamily}->${res.toFamily}` : res.reason,
        };
      }
      case 'spawn_diverse': {
        const res = topology.spawnNode({ tier: this.initialTier, round });
        return { applied: res.ok, actionName, detail: res.ok ? `spawned ${res.node.id} (${res.node.providerFamily})` : res.reason };
      }
      case 'rewire_bridges': {
        const passedResults = roundResults
          .filter((r) => r.evalResult.hardPassed)
          .sort((a, b) => b.evalResult.score - a.evalResult.score);
        if (passedResults.length >= 2) {
          const top1 = passedResults[0].nodeId;
          const top2 = passedResults.find((r) => r.nodeId !== top1)?.nodeId;
          if (top1 && top2) {
            topology.rewireBridge(top1, top2, 0.78, round);
            topology.rewireBridge(top2, top1, 0.72, round);
            return { applied: true, actionName, detail: `bridged ${top1} <-> ${top2}` };
          }
        }
        return { applied: false, actionName };
      }
      default:
        return { applied: true, actionName: 'keep_evolving', detail: 'no churn' };
    }
  }

  _updatePolicy(trajectory, reward) {
    this.rewardHistory.push(reward);
    if (this.rewardHistory.length > 24) this.rewardHistory = this.rewardHistory.slice(-24);
    const win = this.rewardHistory.slice(-6);
    const meanR = win.reduce((a, b) => a + b, 0) / win.length;
    const varR = win.reduce((acc, r) => acc + (r - meanR) ** 2, 0) / win.length;
    const stdR = Math.sqrt(varR);
    // Floored advantage denominator prevents premature-collapse (Exp 21)
    const denom = Math.max(this.minAdvantageStd, stdR);
    const advantage = (reward - meanR) / denom;

    if (trajectory.length > 0 && Math.abs(advantage) > 1e-6) {
      const stepLr = this.learningRate / Math.sqrt(1 + this.updatesApplied * 0.03);
      for (const step of trajectory) {
        if (step.validIndices.length <= 1) continue;
        for (let k = 0; k < step.validIndices.length; k += 1) {
          const ai = step.validIndices[k];
          const ind = k === step.chosenLocalIdx ? 1 : 0;
          const grad = advantage * (ind - step.probs[k]);
          for (let f = 0; f < STRUCT_FEATURE_DIM; f += 1) {
            this.weights[ai][f] = Number(
              Math.max(-4, Math.min(4, this.weights[ai][f] + stepLr * grad * step.features[f])).toFixed(6),
            );
          }
        }
      }
      this.updatesApplied += 1;
    }

    const state = this.getPolicyState();
    if (this.memoryPool) {
      this.memoryPool.setPoolPolicyState(state);
    }
    return {
      reward,
      meanReward: Number(meanR.toFixed(4)),
      stdReward: Number(stdR.toFixed(4)),
      advantage: Number(advantage.toFixed(4)),
      updatesApplied: this.updatesApplied,
    };
  }

  getPolicyState() {
    return {
      actions: [...STRUCT_ACTIONS],
      weights: this.weights.map((row) => [...row]),
      rewardHistory: [...this.rewardHistory],
      updatesApplied: this.updatesApplied,
    };
  }

  loadPolicyState(state) {
    if (!state || !Array.isArray(state.weights) || state.weights.length !== STRUCT_ACTIONS.length) return;
    this.weights = state.weights.map((row) => {
      const out = new Array(STRUCT_FEATURE_DIM).fill(0);
      for (let i = 0; i < Math.min(STRUCT_FEATURE_DIM, row.length); i += 1) {
        out[i] = Number.isFinite(row[i]) ? row[i] : 0;
      }
      return out;
    });
    if (Array.isArray(state.rewardHistory)) {
      this.rewardHistory = state.rewardHistory.filter((x) => Number.isFinite(x));
    }
    this.updatesApplied = Number(state.updatesApplied ?? 0);
  }

  async run({
    taskId = null,
    goal,
    kind = 'ecard',
    hostDraft = null,
    enableReplay = true,
    enableMetabolism = true,
  } = {}) {
    if (!goal || !String(goal).trim()) {
      throw new Error('SelfOrganizingPool.run requires a non-empty goal.');
    }
    const id = taskId || `pool_${Date.now()}`;
    const bb = new RevocableBlackboardV2();
    const topology = new DynamicTopology({
      initialNodes: this.initialNodes,
      minNodes: this.minNodes,
      maxNodes: this.maxNodes,
      initialTier: this.initialTier,
      tierLadder: this.tierLadder,
      providerFamilies: this.providerFamilies,
      maxUpgrades: this.maxUpgrades,
    });

    const signature = computeTaskSignature(
      { id, kind: kind === 'ecard' ? 'custom' : 'reasoning', goal, constraints: [] },
      { fileCount: this.initialNodes, languageHint: kind, verifierKinds: [kind] },
    );
    const priors = this.memoryPool
      ? this.memoryPool.queryPriors(signature)
      : { novelty: 1.0, antiPatterns: [], relevantHeuristics: [] };

    const artifactMap = new Map(); // artifactId -> record
    const latestByNode = new Map(); // nodeId -> latest surviving artifact
    const roundHistory = [];
    const structuralTrajectory = [];
    const episodeTransitions = [];
    const lastTransitionByNode = new Map();
    const antiPatternsSeen = [];
    const quota = {
      callsUsed: 0,
      maxTotalCalls: this.maxTotalCalls,
      strongCallsUsed: 0,
      maxStrongCalls: this.maxStrongCalls,
      upgradesUsed: 0,
      maxUpgrades: this.maxUpgrades,
      byTier: Object.fromEntries(this.tierLadder.map((t) => [t, 0])),
      byFamily: {},
      byProvider: {},
      tokensUsed: 0,
      weightedCost: 0,
    };
    const runModelStats = new Map(); // `${family}:${model}:${tier}` -> agg

    let round1BestScore = 0;
    let prevBestScore = 0;
    let bestArtifact = null;
    let hostParticipated = false;
    let status = 'completed';

    // Optional hostDraft: allows the caller's main model (e.g. Codex / Antigravity)
    // to join Round 1 as an equal peer alongside the self-organizing nodes.
    if (hostDraft && typeof hostDraft === 'object' && (hostDraft.html || hostDraft.content)) {
      const hostEval = await this.evaluator(hostDraft);
      const hostArtId = 'art_r1_host_peer';
      const hostRec = {
        id: hostArtId,
        round: 1,
        nodeId: 'host_peer',
        author: 'host_peer',
        tier: 'host',
        effort: null,
        tierLabel: 'host',
        providerFamily: 'host',
        model: String(hostDraft.model || 'host-main'),
        provider: 'host',
        cost: 0,
        move: 'sprout',
        title: String(hostDraft.title || 'Host Draft'),
        style: String(hostDraft.style || 'host_draft'),
        summary: String(hostDraft.summary || hostDraft.title || 'Host main model initial draft').slice(0, 260),
        parentIds: [],
        html: typeof hostDraft.html === 'string' ? hostDraft.html : '',
        content: typeof hostDraft.content === 'string' ? hostDraft.content : '',
        evalResult: hostEval,
      };
      artifactMap.set(hostArtId, hostRec);
      bb.propose({
        id: hostArtId,
        author: 'host_peer',
        kind: 'sprout',
        summary: `[score=${hostEval.score}] ${hostRec.summary}`,
        deps: [],
        round: 1,
      });
      if (hostEval.hardPassed) {
        bb.verifyPass(hostArtId, { passed: hostEval.passed, hardPassed: true }, 1);
        latestByNode.set('host_peer', hostRec);
        bestArtifact = hostRec;
        round1BestScore = hostEval.score;
      } else {
        bb.revoke(hostArtId, `Host draft failed environment check (score=${hostEval.score})`, hostEval.counterexample, 'environment', 1);
      }
      hostParticipated = true;
    }

    for (let round = 1; round <= this.maxRounds; round += 1) {
      const remainingCalls = quota.maxTotalCalls - quota.callsUsed;
      if (remainingCalls <= 0) {
        status = bestArtifact?.evalResult?.passed ? 'completed' : 'quota_exhausted';
        break;
      }

      const activeNodes = topology.getActiveNodes();
      const runnableNodes = activeNodes.slice(0, remainingCalls);
      const revokedLines = [];
      for (const c of bb.revoked.values()) {
        revokedLines.push(`- ${c.id}: ${c.reason}${c.counterexample ? ` (${c.counterexample.slice(0, 140)})` : ''}`);
      }
      const revokedText = revokedLines.slice(-6).join('\n');

      const peerOutputs = await Promise.all(
        runnableNodes.map(async (node) => {
          // Enforce high-cost-rung quota cap cleanly (step down to `balanced` if cap hit)
          let callTier = node.tier;
          if (HIGH_COST_RUNGS.has(callTier) && quota.strongCallsUsed >= quota.maxStrongCalls) {
            callTier = this.tierLadder.includes('balanced') ? 'balanced' : 'fast';
          }
          if (HIGH_COST_RUNGS.has(callTier)) quota.strongCallsUsed += 1;

          const incoming = round === 1 ? [] : topology.getIncomingNeighbors(node.id, 3);
          const neighborArtifacts = incoming
            .map((nb) => latestByNode.get(nb.id))
            .filter((a) => a && a.evalResult?.hardPassed)
            .sort((a, b) => b.evalResult.score - a.evalResult.score);
          // Expose host_peer draft as a shared neighbor in Round 2+ so peers can compete or crossover
          if (round > 1 && hostParticipated && latestByNode.has('host_peer')) {
            const hostArt = latestByNode.get('host_peer');
            if (hostArt.evalResult?.hardPassed && !neighborArtifacts.some((a) => a.id === hostArt.id)) {
              neighborArtifacts.push(hostArt);
            }
          }

          // Build size- and model-invariant local state s_t and sample shared peer Actor-Critic move a_t
          const localRevokedRatio =
            node.artifactCount > 0 ? node.revokedCount / node.artifactCount : 0;
          const rungIndex = Math.max(0, this.tierLadder.indexOf(callTier));
          const s_t = extractPeerObservation({
            selfCredit: node.credit,
            neighborArtifacts,
            localRevokedRatio,
            rungIndex,
            maxRungIndex: Math.max(1, this.tierLadder.length - 1),
            round,
            maxRounds: this.maxRounds,
          });
          const validPeerMoves =
            round === 1
              ? ['sprout']
              : [
                  ...(neighborArtifacts.length >= 2 ? ['crossover'] : []),
                  ...(neighborArtifacts.length >= 1 ? ['refine'] : []),
                  'sprout',
                  'critique_prune',
                ];
          const moveDecision = this.peerAgent.selectAction(s_t, validPeerMoves);

          // Link previous transition's nextState s_{t+1}
          const prevTr = lastTransitionByNode.get(node.id);
          if (prevTr && !prevTr.nextState) {
            prevTr.nextState = [...s_t];
            prevTr.done = false;
          }

          const prompt = buildPeerPrompt({
            goal,
            kind,
            node,
            round,
            neighborArtifacts,
            revokedText,
            curatedHeuristics: priors.relevantHeuristics,
            curatedAntiPatterns: priors.antiPatterns,
            suggestedMove: round === 1 ? null : moveDecision.actionName,
          });

          const res = await this.router.call({
            role: node.id,
            tier: callTier,
            stage: `pool_r${round}_${node.id}`,
            round,
            providerFamily: node.providerFamily,
            systemPrompt:
              'You are an equal peer in a self-organizing intelligence pool with no fixed role. Aim for genuine originality, technical soundness, and high craft.',
            prompt,
          });

          return { node, callTier, res, neighborArtifacts, moveDecision };
        }),
      );

      const roundRecords = [];
      for (const { node, callTier, res, neighborArtifacts, moveDecision } of peerOutputs) {
        const usedFamily = res.providerFamily || node.providerFamily || 'default';
        const usedModel = res.model || 'unknown';
        const usedTier = res.tier || callTier;
        const usedEffort = res.effort || null;
        const tierLabel = usedEffort ? `${usedTier}/${usedEffort}` : usedTier;
        node.lastModel = usedModel;

        quota.callsUsed += 1;
        quota.byTier[usedTier] = (quota.byTier[usedTier] || 0) + 1;
        quota.byFamily[usedFamily] = (quota.byFamily[usedFamily] || 0) + 1;
        quota.byProvider[res.provider || usedFamily] = (quota.byProvider[res.provider || usedFamily] || 0) + 1;
        const callTokens = (res.usage?.inputTokens ?? 0) + (res.usage?.outputTokens ?? 0);
        quota.tokensUsed += callTokens;
        quota.weightedCost = Number((quota.weightedCost + (res.weightedCost ?? 0)).toFixed(2));

        const parsed = parsePeerArtifact(res.reply, node, round);
        const evalResult = await this.evaluator(parsed);
        const artifactId = `art_r${round}_${node.id}`;
        const record = {
          id: artifactId,
          round,
          nodeId: node.id,
          author: node.id,
          tier: usedTier,
          effort: usedEffort,
          tierLabel,
          providerFamily: usedFamily,
          model: usedModel,
          provider: res.provider || usedFamily,
          cost: res.weightedCost ?? 0,
          move: parsed.move,
          title: parsed.title,
          style: parsed.style,
          summary: parsed.summary,
          parentIds: parsed.parentIds.length > 0 ? parsed.parentIds : neighborArtifacts.slice(0, 1).map((a) => a.id),
          html: parsed.html,
          content: parsed.content,
          evalResult,
        };
        artifactMap.set(artifactId, record);
        roundRecords.push(record);

        const mk = `${usedFamily}:${usedModel}:${tierLabel}`;
        const ms = runModelStats.get(mk) || { family: usedFamily, model: usedModel, tier: tierLabel, calls: 0, passed: 0, revoked: 0, totalScore: 0, totalCost: 0 };
        ms.calls += 1;
        ms.passed += evalResult.passed ? 1 : 0;
        ms.revoked += evalResult.hardPassed ? 0 : 1;
        ms.totalScore += evalResult.score;
        ms.totalCost += record.cost;
        runModelStats.set(mk, ms);

        this.telemetry.recordCall({
          round,
          role: node.id,
          stage: parsed.move,
          tier: record.tier,
          provider: record.provider,
          model: res.model,
          inputTokens: res.usage?.inputTokens ?? 0,
          outputTokens: res.usage?.outputTokens ?? 0,
          exact: Boolean(res.usage?.exact),
          weightedCost: res.weightedCost ?? 0,
          dollarCost: res.dollarCost ?? 0,
          wallClockMs: res.wallClockMs ?? 0,
          greenBusBytes: Buffer.byteLength(record.summary, 'utf8'),
          blueBusBytes: Buffer.byteLength(record.html || record.content || '', 'utf8'),
          escalated: record.tier === 'strong',
        });

        const parentBestScore = neighborArtifacts.length > 0
          ? Math.max(...neighborArtifacts.map((a) => a.evalResult?.score ?? 0))
          : 0;
        const stepReward = Number(
          (
            (evalResult.score - (round === 1 ? 0.3 : parentBestScore)) +
            (evalResult.hardPassed ? 0.15 : -0.25) -
            0.05 * Math.min(2, (res.weightedCost ?? 0) / 4000)
          ).toFixed(6),
        );
        const transition = {
          episodeId: id,
          artifactId,
          nodeId: node.id,
          round,
          state: moveDecision.features,
          actionName: moveDecision.actionName,
          actionIdx: moveDecision.actionIdx,
          validIndices: moveDecision.validIndices,
          probs: moveDecision.probs,
          chosenLocalIdx: moveDecision.chosenLocalIdx,
          baseReward: stepReward,
          reward: stepReward,
          nextState: null,
          done: true,
          lineageWeight: 0,
        };
        episodeTransitions.push(transition);
        lastTransitionByNode.set(node.id, transition);

        bb.propose({
          id: artifactId,
          author: node.id,
          kind: parsed.move,
          summary: `[score=${evalResult.score}] ${record.summary}`,
          deps: record.parentIds.filter((pid) => bb.hypotheses.has(pid) || bb.verified.has(pid)),
          round,
        });

        if (evalResult.hardPassed) {
          bb.verifyPass(artifactId, { passed: evalResult.passed, hardPassed: true }, round);
          latestByNode.set(node.id, record);
          if (!bestArtifact || evalResult.score > bestArtifact.evalResult.score) {
            bestArtifact = record;
          }
        } else {
          bb.revoke(artifactId, `Failed environment check (score=${evalResult.score})`, evalResult.counterexample, 'environment', round);
          if (evalResult.counterexample) {
            antiPatternsSeen.push(evalResult.counterexample.slice(0, 180));
          }
        }
      }

      const scores = roundRecords.map((r) => r.evalResult.score);
      const roundMean = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
      const roundBest = scores.length > 0 ? Math.max(...scores) : 0;
      const effectiveRoundBest = hostParticipated && round === 1 ? Math.max(roundBest, round1BestScore) : roundBest;
      const defectCount = roundRecords.filter((r) => !r.evalResult.hardPassed).length;
      const defectRate = roundRecords.length > 0 ? defectCount / roundRecords.length : 0;
      const distinctStyles = new Set(roundRecords.map((r) => r.style || r.title).filter(Boolean)).size;
      const diversity = roundRecords.length > 0 ? Math.min(1, distinctStyles / roundRecords.length) : 0;
      const scoreGain = effectiveRoundBest - prevBestScore;
      if (round === 1) round1BestScore = effectiveRoundBest;

      // Update per-node credit, learned (family, model, tier) stats, and local edge reinforcement
      for (const rec of roundRecords) {
        const updatedNode = topology.recordNodeCredit(rec.nodeId, rec.evalResult.score, {
          roundMean,
          revoked: !rec.evalResult.hardPassed,
          round,
        });
        if (this.memoryPool && typeof this.memoryPool.recordModelOutcome === 'function') {
          this.memoryPool.recordModelOutcome({
            taskKind: kind,
            family: rec.providerFamily,
            model: rec.model,
            tier: rec.tierLabel || rec.tier,
            score: rec.evalResult.score,
            passed: rec.evalResult.passed,
            revoked: !rec.evalResult.hardPassed,
            cost: rec.cost,
            credit: updatedNode?.credit ?? rec.evalResult.score,
          });
        }
        for (const pid of rec.parentIds) {
          const parent = artifactMap.get(pid);
          if (parent && parent.nodeId !== rec.nodeId) {
            const delta = rec.evalResult.score - parent.evalResult.score;
            if (delta > 0) {
              topology.strengthenEdge(parent.nodeId, rec.nodeId, Math.min(0.4, 0.15 + delta), round);
            }
          }
        }
      }
      topology.decayAndPruneEdges({ decay: 0.9, minWeight: 0.18, round });

      const roundSummary = {
        round,
        nodeCount: runnableNodes.length,
        meanScore: Number(roundMean.toFixed(4)),
        bestScore: Number(roundBest.toFixed(4)),
        scoreGain: Number(scoreGain.toFixed(4)),
        defectRate: Number(defectRate.toFixed(4)),
        diversity: Number(diversity.toFixed(4)),
        structuralActions: [],
      };

      // Early stop if target quality achieved with hard pass
      if (bestArtifact?.evalResult?.hardPassed && bestArtifact.evalResult.score >= this.targetScore && round >= 2) {
        roundHistory.push(roundSummary);
        this.onEvent({ type: 'round_end', ...roundSummary, earlyStop: true });
        break;
      }

      // Dynamic structural self-organization between rounds
      if (round < this.maxRounds) {
        const metrics = topology.metrics();
        const features = [
          1.0,
          roundBest,
          scoreGain,
          diversity,
          defectRate,
          metrics.activeCount / this.maxNodes,
          (this.maxUpgrades - topology.upgradesUsed) / Math.max(1, this.maxUpgrades),
          round / this.maxRounds,
        ];

        const validActions = ['keep_evolving'];
        if (metrics.activeCount > this.minNodes) validActions.push('retire_weak');
        if (topology.providerFamilies.length >= 2) validActions.push('switch_family');
        const topRung = this.tierLadder[this.tierLadder.length - 1];
        const lowRung = this.tierLadder[0];
        if (topology.upgradesUsed < this.maxUpgrades && topology.getActiveNodes().some((n) => n.tier !== topRung)) {
          validActions.push('upgrade_bottleneck');
        }
        if (topology.getActiveNodes().some((n) => n.tier !== lowRung)) {
          validActions.push('downgrade_surplus');
        }
        if (metrics.activeCount < this.maxNodes && quota.maxTotalCalls - quota.callsUsed > metrics.activeCount) {
          validActions.push('spawn_diverse');
        }
        if (roundRecords.filter((r) => r.evalResult.hardPassed).length >= 2) {
          validActions.push('rewire_bridges');
        }

        const picked = this._chooseStructuralAction(features, validActions);
        if (picked) {
          const applied = this._applyStructuralAction(picked.actionName, topology, roundRecords, round, kind);
          roundSummary.structuralActions.push(applied);
          structuralTrajectory.push({ features, ...picked });
        }

        // Also retire chronically failing node if pool has spare capacity and hasn't already retired one
        if (picked?.actionName !== 'retire_weak' && defectRate >= 0.25 && topology.metrics().activeCount > this.minNodes) {
          const worstRevoked = topology
            .getActiveNodes()
            .filter((n) => n.revokedCount > 0 && n.streakLow >= 1)
            .sort((a, b) => a.credit - b.credit)[0];
          if (worstRevoked) {
            const ret = topology.retireNode(worstRevoked.id, 'environment revocation', round);
            if (ret.ok) roundSummary.structuralActions.push({ applied: true, actionName: 'retire_weak', detail: `retired ${worstRevoked.id} (revoked)` });
          }
        }
      }

      prevBestScore = Math.max(prevBestScore, roundBest);
      quota.upgradesUsed = topology.upgradesUsed;
      roundHistory.push(roundSummary);
      this.onEvent({ type: 'round_end', ...roundSummary });
    }

    const finalBestScore = bestArtifact?.evalResult?.score ?? 0;
    const gainOverRound1 = Number((finalBestScore - round1BestScore).toFixed(4));
    const passed = Boolean(bestArtifact?.evalResult?.passed);
    const poolReward = computePoolReward({
      passed,
      finalBestScore,
      gainOverRound1,
      weightedCost: quota.weightedCost,
    });

    // Lineage credit assignment: backpropagate terminal pool reward along parentIds DAG
    const lineage = computeLineageCredits({
      artifacts: [...artifactMap.values()],
      winnerId: bestArtifact?.id || null,
      terminalBonus: poolReward,
      gamma: 0.7,
    });
    for (const tr of episodeTransitions) {
      const lc = lineage.artifactCredits.get(tr.artifactId);
      if (lc) {
        tr.lineageWeight = lc.lineageWeight;
        tr.baseReward = Number((tr.baseReward + lc.totalCredit).toFixed(6));
        tr.reward = tr.baseReward;
      }
    }
    for (const ec of lineage.edgeCredits) {
      if (ec.fromNodeId && ec.toNodeId && ec.fromNodeId !== ec.toNodeId && ec.credit > 0) {
        topology.strengthenEdge(ec.fromNodeId, ec.toNodeId, Math.min(0.45, ec.credit), this.maxRounds);
      }
    }
    const lineageSummary = {
      winnerId: bestArtifact?.id || null,
      ancestorCount: lineage.winnerLineageIds.length,
      creditedEdges: lineage.edgeCredits.length,
      winnerLineageIds: lineage.winnerLineageIds,
    };

    const peerPolicyUpdate = this.peerAgent.updateFromTransitions(episodeTransitions, {
      gamma: 0.7,
      epochs: 1,
    });
    const policyUpdate = this._updatePolicy(structuralTrajectory, poolReward);

    // Record ONLY high-importance lessons into SharedMemoryPool
    const runModels = [...runModelStats.values()]
      .map((m) => ({
        ...m,
        avgScore: Number((m.totalScore / Math.max(1, m.calls)).toFixed(4)),
        avgCost: Number((m.totalCost / Math.max(1, m.calls)).toFixed(2)),
      }))
      .sort((a, b) => b.avgScore - a.avgScore);

    let replayUpdate = null;
    let peerReplayUpdate = null;
    let metabolismReport = null;

    if (this.memoryPool) {
      if (typeof this.memoryPool.setPeerPolicyState === 'function') {
        this.memoryPool.setPeerPolicyState(this.peerAgent.getState());
      }
      if (typeof this.memoryPool.recordTransitions === 'function') {
        this.memoryPool.recordTransitions(episodeTransitions);
      }
      const heuristics = [];
      if (passed && gainOverRound1 >= 0.08) {
        const winLabel = bestArtifact ? `${bestArtifact.providerFamily}:${bestArtifact.model}:${bestArtifact.tierLabel || bestArtifact.tier}` : 'unknown';
        heuristics.push(
          `On ${kind}, winner=${winLabel} (${finalBestScore.toFixed(2)}, +${gainOverRound1.toFixed(2)} vs R1) via ${topology.events.map((e) => e.type).slice(0, 4).join('>') || 'refinement'}`,
        );
      }
      this.memoryPool.recordEpisode({
        signature,
        initialAction: `pool_${this.initialNodes}_${this.initialTier}`,
        passed,
        score: finalBestScore,
        reward: poolReward,
        cost: quota.weightedCost,
        busBytes: this.telemetry.getTotalBusBytes(),
        revocations: bb.totalRevocations,
        antiPatterns: antiPatternsSeen.slice(0, 3),
        heuristics,
      });

      if (typeof this.memoryPool.recordReplayEpisode === 'function') {
        this.memoryPool.recordReplayEpisode({
          episodeId: id,
          taskKind: kind,
          signatureKey: signature.key,
          reward: poolReward,
          passed,
          finalScore: finalBestScore,
          winnerProfile: bestArtifact
            ? {
                family: bestArtifact.providerFamily,
                model: bestArtifact.model,
                tier: bestArtifact.tierLabel || bestArtifact.tier,
              }
            : null,
          structuralSteps: structuralTrajectory,
        });
      }

      if (enableReplay) {
        replayUpdate = replayTrainPoolPolicy(this.memoryPool);
        peerReplayUpdate = replayTrainPeerPolicy(this.memoryPool);
      }
      if (enableMetabolism && typeof this.memoryPool.runMetabolism === 'function') {
        metabolismReport = this.memoryPool.runMetabolism();
      }

      if (this.memoryPool.storagePath) {
        this.memoryPool.save();
      }
    }

    const modelPerformanceReport = {
      thisRun: runModels,
      learnedRankings:
        this.memoryPool && typeof this.memoryPool.rankModels === 'function'
          ? this.memoryPool.rankModels({ taskKind: kind, includeExploration: false }).slice(0, 6)
          : [],
    };

    const leaderboard = [...artifactMap.values()]
      .sort((a, b) => b.evalResult.score - a.evalResult.score)
      .slice(0, 8)
      .map((r) => ({
        id: r.id,
        round: r.round,
        nodeId: r.nodeId,
        family: r.providerFamily,
        model: r.model,
        tier: r.tier,
        move: r.move,
        style: r.style,
        score: r.evalResult.score,
        hardPassed: r.evalResult.hardPassed,
        summary: r.summary,
      }));

    return {
      taskId: id,
      signature,
      status,
      passed,
      bestArtifact,
      round1BestScore: Number(round1BestScore.toFixed(4)),
      finalBestScore: Number(finalBestScore.toFixed(4)),
      gainOverRound1,
      leaderboard,
      roundHistory,
      structuralEvents: [...topology.events],
      quotaReport: quota,
      modelPerformanceReport,
      replayUpdate,
      peerReplayUpdate,
      peerPolicyUpdate,
      lineageSummary,
      metabolismReport,
      hostParticipated,
      topologyMetrics: topology.metrics(),
      topologySnapshot: topology.toJSON(),
      blackboardStats: bb.stats(),
      telemetrySummary: this.telemetry.summarize(),
      poolReward,
      policyUpdate,
    };
  }
}

export { STRUCT_ACTIONS };
