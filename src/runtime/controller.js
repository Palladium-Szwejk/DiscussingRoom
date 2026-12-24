/**
 * ProtocolController implementations for DiscussingRoom Runtime v0.2:
 *   1. HeuristicProtocolController: deterministic P4 + Blue-Bus fetch + sparse escalation
 *   2. AdaptiveProtocolController: self-organizing online RL controller with
 *      Dr.GRPO-style floored-advantage updates (`denom = max(0.25, std)`) backed by
 *      SharedMemoryPool so the system probes unknown tasks tentatively and evolves
 *      its routing protocol from real verifier feedback.
 */

const ACTION_NAMES = [
  'scout_minimal',
  'scout_parallel',
  'synth_fast_green',
  'synth_fast_blue',
  'targeted_scout',
  'escalate_strong',
];

const FEATURE_DIM = 8;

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

function softmax(logits, temperature = 1.0) {
  const temp = Math.max(0.15, Number(temperature) || 1.0);
  let maxLogit = -Infinity;
  for (const x of logits) {
    if (x / temp > maxLogit) maxLogit = x / temp;
  }
  const exps = logits.map((x) => Math.exp(x / temp - maxLogit));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

/**
 * Computes Exp 21 composite reward for an episode.
 */
export function computeEpisodeReward({
  passed = false,
  score = 0,
  weightedCost = 0,
  costScale = 10000,
  busBytes = 0,
  busScale = 20000,
  repeatFailures = 0,
  lambdaCost = 0.15,
  lambdaBw = 0.08,
  lambdaRepeat = 0.12,
} = {}) {
  const normCost = Math.min(2.5, Math.max(0, Number(weightedCost) / Math.max(1, costScale)));
  const normBus = Math.min(2.5, Math.max(0, Number(busBytes) / Math.max(1, busScale)));
  const r =
    (passed ? 1.0 : 0.0) +
    0.35 * Math.min(1, Math.max(0, Number(score) || 0)) -
    lambdaCost * normCost -
    lambdaBw * normBus -
    lambdaRepeat * Math.max(0, Number(repeatFailures) || 0);
  return Number(r.toFixed(6));
}

function extractFeatures(obs) {
  const maxRounds = Math.max(1, obs.maxRounds || 4);
  const novelty = Math.min(1, Math.max(0, obs.novelty ?? 1));
  const roundNorm = Math.min(1, (obs.round || 0) / maxRounds);
  const lastScore = Math.min(1, Math.max(0, obs.lastVerification?.score ?? 0));
  const revokedNorm = Math.min(1, (obs.blackboardStats?.revokedCount ?? 0) / 5);
  const hasAffected = Array.isArray(obs.affectedRefs) && obs.affectedRefs.length > 0 ? 1 : 0;
  const blueFetched = obs.blueBusFetched ? 1 : 0;
  const budgetLeftNorm = Math.min(1, Math.max(0, (obs.budgetRemaining?.rounds ?? 0) / maxRounds));
  return [1.0, novelty, roundNorm, lastScore, revokedNorm, hasAffected, blueFetched, budgetLeftNorm];
}

function getValidActionNames(obs) {
  const remRounds = obs.budgetRemaining?.rounds ?? 0;
  const remCalls = obs.budgetRemaining?.calls ?? 0;
  const remEsc = obs.budgetRemaining?.escalations ?? 0;
  if (obs.lastVerification?.hardPassed) return [];
  if (remRounds <= 0 || remCalls <= 0) return [];

  const valid = [];
  const hasScouted = Boolean(obs.hasScouted);
  const hasAttemptedSynth = Boolean(obs.hasAttemptedSynth);
  const hasAffected = Array.isArray(obs.affectedRefs) && obs.affectedRefs.length > 0;
  const hasRequestedRefs = Array.isArray(obs.requestedRefs) && obs.requestedRefs.length > 0;

  if (!hasScouted) {
    valid.push('scout_minimal');
    if (remCalls >= 2 && (obs.fileCount ?? 1) >= 2) {
      valid.push('scout_parallel');
    }
    return valid;
  }

  if (!hasAttemptedSynth) {
    valid.push('synth_fast_green');
    if (hasRequestedRefs || obs.blueBusAvailable) {
      valid.push('synth_fast_blue');
    }
    return valid;
  }

  // After a failed verification attempt
  if (hasAffected && !obs.targetedScoutDone && remCalls >= 2) {
    valid.push('targeted_scout');
  }
  if (!obs.blueBusFetched && (hasAffected || hasRequestedRefs)) {
    valid.push('synth_fast_blue');
  } else if (obs.targetedScoutDone && (obs.failureStreak ?? 0) < 2) {
    valid.push('synth_fast_green');
  }
  if (remEsc > 0) {
    valid.push('escalate_strong');
  }
  if (valid.length === 0) {
    valid.push('synth_fast_blue');
  }
  return valid;
}

function materializeAction(name, obs) {
  const blueRefs = [
    ...new Set([...(obs.affectedRefs || []), ...(obs.requestedRefs || [])]),
  ].slice(0, 6);

  switch (name) {
    case 'scout_minimal':
      return {
        type: 'run_scouts',
        name,
        mode: 'minimal_probe',
        maxSlices: 1,
        tier: 'fast',
      };
    case 'scout_parallel':
      return {
        type: 'run_scouts',
        name,
        mode: 'parallel_sharded',
        maxSlices: Math.min(3, Math.max(2, obs.fileCount || 2)),
        tier: 'fast',
      };
    case 'synth_fast_green':
      return {
        type: 'synthesize',
        name,
        tier: 'fast',
        useBlueBus: false,
        blueBusRefs: [],
      };
    case 'synth_fast_blue':
      return {
        type: 'synthesize',
        name,
        tier: 'fast',
        useBlueBus: true,
        blueBusRefs: blueRefs.length > 0 ? blueRefs : (obs.allRefs || []).slice(0, 4),
      };
    case 'targeted_scout':
      return {
        type: 'targeted_scout',
        name,
        tier: 'fast',
        focusRefs: blueRefs,
        counterexample: obs.lastVerification?.counterexample || '',
      };
    case 'escalate_strong':
      return {
        type: 'escalate',
        name,
        tier: 'strong',
        useBlueBus: true,
        blueBusRefs: blueRefs.length > 0 ? blueRefs : (obs.allRefs || []).slice(0, 6),
        reason: obs.lastVerification?.counterexample || 'Unresolved verifier failure',
      };
    default:
      return { type: 'finish', name: 'finish', status: 'unresolvable' };
  }
}

export class HeuristicProtocolController {
  constructor() {
    this.kind = 'heuristic';
  }

  decide(obs) {
    if (obs.lastVerification?.hardPassed) {
      return { type: 'finish', name: 'finish', status: 'verified' };
    }
    const remRounds = obs.budgetRemaining?.rounds ?? 0;
    const remCalls = obs.budgetRemaining?.calls ?? 0;
    if (remRounds <= 0 || remCalls <= 0) {
      return { type: 'finish', name: 'finish', status: 'budget_exhausted' };
    }

    if (!obs.hasScouted) {
      const mode = (obs.fileCount ?? 1) >= 2 && remCalls >= 2 ? 'scout_parallel' : 'scout_minimal';
      return materializeAction(mode, obs);
    }

    if (!obs.hasAttemptedSynth) {
      if (Array.isArray(obs.requestedRefs) && obs.requestedRefs.length > 0) {
        return materializeAction('synth_fast_blue', obs);
      }
      return materializeAction('synth_fast_green', obs);
    }

    // Hard check failed — escalate sparsely with targeted Blue-Bus refs
    if ((obs.budgetRemaining?.escalations ?? 0) > 0) {
      return materializeAction('escalate_strong', obs);
    }
    if (!obs.targetedScoutDone && Array.isArray(obs.affectedRefs) && obs.affectedRefs.length > 0 && remCalls >= 2) {
      return materializeAction('targeted_scout', obs);
    }
    if (!obs.blueBusFetched) {
      return materializeAction('synth_fast_blue', obs);
    }
    return { type: 'finish', name: 'finish', status: 'unresolvable' };
  }

  observeTransition() {}
  finalizeEpisode() {
    return null;
  }
}

/**
 * Self-organizing online RL controller using Dr.GRPO-style floored-advantage
 * policy gradient updates (`denom = max(0.25, std)`) above frozen LLM models.
 */
export class AdaptiveProtocolController {
  constructor({
    memoryPool = null,
    learningRate = 0.08,
    temperature = 0.9,
    minAdvantageStd = 0.25,
    explorationEpsilon = 0.1,
    groupWindow = 6,
    seed = null,
    rewardConfig = {},
  } = {}) {
    this.kind = 'adaptive_drgrpo';
    this.memoryPool = memoryPool;
    this.learningRate = learningRate;
    this.temperature = temperature;
    this.minAdvantageStd = Math.max(0.1, Number(minAdvantageStd) || 0.25);
    this.explorationEpsilon = Math.min(0.5, Math.max(0, Number(explorationEpsilon) || 0.1));
    this.groupWindow = Math.max(2, Math.floor(Number(groupWindow) || 6));
    this.rewardConfig = { ...rewardConfig };
    this._rng = seed !== null && Number.isFinite(seed) ? mulberry32(seed) : Math.random;

    // Linear logits: W[actionIdx][featureIdx]
    // Slightly sensible priors matching Exp 17-21 (tentative probe on high novelty, green-first, escalate on fail)
    this.weights = ACTION_NAMES.map(() => new Array(FEATURE_DIM).fill(0));
    this._initPriors();

    this.rewardHistory = [];
    this.currentTrajectory = [];
    this.updatesApplied = 0;

    if (this.memoryPool) {
      const saved = this.memoryPool.getPolicyState();
      if (saved && Array.isArray(saved.weights) && saved.weights.length === ACTION_NAMES.length) {
        this.loadState(saved);
      }
    }
  }

  _initPriors() {
    // [1, novelty, roundNorm, lastScore, revokedNorm, hasAffected, blueFetched, budgetLeftNorm]
    const idx = Object.fromEntries(ACTION_NAMES.map((n, i) => [n, i]));
    this.weights[idx.scout_minimal] = [0.2, 0.9, 0, 0, 0, 0, 0, 0];
    this.weights[idx.scout_parallel] = [0.35, -0.3, 0, 0, 0, 0, 0, 0.2];
    this.weights[idx.synth_fast_green] = [0.45, 0.1, 0, 0, -0.1, -0.2, 0, 0];
    this.weights[idx.synth_fast_blue] = [0.1, 0, 0.1, 0, 0.3, 0.6, -0.5, 0];
    this.weights[idx.targeted_scout] = [0.05, 0.2, 0, 0, 0.4, 0.7, 0, 0.3];
    this.weights[idx.escalate_strong] = [-0.1, 0, 0.4, -0.2, 0.5, 0.3, 0.4, -0.2];
  }

  decide(obs) {
    if (obs.lastVerification?.hardPassed) {
      return { type: 'finish', name: 'finish', status: 'verified' };
    }
    const valid = getValidActionNames(obs);
    if (valid.length === 0) {
      const exhausted = (obs.budgetRemaining?.rounds ?? 0) <= 0 || (obs.budgetRemaining?.calls ?? 0) <= 0;
      return { type: 'finish', name: 'finish', status: exhausted ? 'budget_exhausted' : 'unresolvable' };
    }
    if (valid.length === 1) {
      const action = materializeAction(valid[0], obs);
      this.currentTrajectory.push({
        features: extractFeatures(obs),
        validIndices: [ACTION_NAMES.indexOf(valid[0])],
        probs: [1],
        chosenLocalIdx: 0,
        actionName: valid[0],
      });
      return action;
    }

    const features = extractFeatures(obs);
    const validIndices = valid.map((name) => ACTION_NAMES.indexOf(name));
    const logits = validIndices.map((ai) => {
      const w = this.weights[ai];
      let sum = 0;
      for (let f = 0; f < FEATURE_DIM; f += 1) {
        sum += w[f] * features[f];
      }
      return sum;
    });

    // High novelty boosts temperature slightly to encourage tentative exploration
    const effectiveTemp = this.temperature * (1 + 0.35 * (obs.novelty ?? 0));
    const probs = softmax(logits, effectiveTemp);

    let chosenLocalIdx = 0;
    if (this._rng() < this.explorationEpsilon) {
      chosenLocalIdx = Math.floor(this._rng() * validIndices.length);
    } else {
      const u = this._rng();
      let cdf = 0;
      for (let i = 0; i < probs.length; i += 1) {
        cdf += probs[i];
        if (u <= cdf) {
          chosenLocalIdx = i;
          break;
        }
      }
    }

    const actionName = valid[chosenLocalIdx];
    this.currentTrajectory.push({
      features,
      validIndices,
      probs,
      chosenLocalIdx,
      actionName,
    });
    return materializeAction(actionName, obs);
  }

  observeTransition() {
    // Trajectory decisions are buffered in `currentTrajectory` and updated at episode end.
  }

  /**
   * Computes episode reward, applies Dr.GRPO floored-advantage policy gradient update,
   * and persists updated weights back into SharedMemoryPool.
   */
  finalizeEpisode(summary = {}) {
    const reward =
      summary.reward !== undefined
        ? Number(summary.reward)
        : computeEpisodeReward({ ...this.rewardConfig, ...summary });

    this.rewardHistory.push(reward);
    if (this.rewardHistory.length > this.groupWindow * 4) {
      this.rewardHistory = this.rewardHistory.slice(-this.groupWindow * 4);
    }

    const window = this.rewardHistory.slice(-this.groupWindow);
    const meanR = window.reduce((a, b) => a + b, 0) / window.length;
    const varR = window.reduce((acc, r) => acc + (r - meanR) ** 2, 0) / window.length;
    const stdR = Math.sqrt(varR);
    // Floored advantage denominator prevents premature-silence collapse (Exp 21)
    const denom = Math.max(this.minAdvantageStd, stdR);
    const advantage = (reward - meanR) / denom;

    const traj = this.currentTrajectory;
    this.currentTrajectory = [];

    if (traj.length > 0 && Math.abs(advantage) > 1e-6) {
      const stepLr = this.learningRate / Math.sqrt(1 + this.updatesApplied * 0.02);
      for (const step of traj) {
        if (step.validIndices.length <= 1) continue;
        for (let k = 0; k < step.validIndices.length; k += 1) {
          const ai = step.validIndices[k];
          const indicator = k === step.chosenLocalIdx ? 1 : 0;
          const gradScale = advantage * (indicator - step.probs[k]);
          for (let f = 0; f < FEATURE_DIM; f += 1) {
            this.weights[ai][f] = Number(
              Math.max(-4, Math.min(4, this.weights[ai][f] + stepLr * gradScale * step.features[f])).toFixed(6),
            );
          }
        }
      }
      this.updatesApplied += 1;
    }

    const state = this.getState();
    if (this.memoryPool) {
      this.memoryPool.setPolicyState(state);
    }

    return {
      reward,
      meanReward: Number(meanR.toFixed(4)),
      stdReward: Number(stdR.toFixed(4)),
      advantage: Number(advantage.toFixed(4)),
      updatesApplied: this.updatesApplied,
    };
  }

  getState() {
    return {
      actionNames: [...ACTION_NAMES],
      weights: this.weights.map((row) => [...row]),
      rewardHistory: [...this.rewardHistory],
      updatesApplied: this.updatesApplied,
    };
  }

  loadState(state) {
    if (!state || !Array.isArray(state.weights)) return;
    if (state.weights.length !== ACTION_NAMES.length) return;
    this.weights = state.weights.map((row) => {
      const out = new Array(FEATURE_DIM).fill(0);
      for (let i = 0; i < Math.min(FEATURE_DIM, row.length); i += 1) {
        out[i] = Number.isFinite(row[i]) ? row[i] : 0;
      }
      return out;
    });
    if (Array.isArray(state.rewardHistory)) {
      this.rewardHistory = state.rewardHistory.filter((x) => Number.isFinite(x));
    }
    this.updatesApplied = Number(state.updatesApplied ?? 0);
  }
}

export { ACTION_NAMES, FEATURE_DIM };
