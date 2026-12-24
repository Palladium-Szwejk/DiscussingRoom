/**
 * MARL with Human Feedback kernel for DiscussingRoom Runtime v0.2 (Phase 4).
 *
 * Key design properties:
 *   1. Size- and model-invariant 8-D local observation `s_t`:
 *      Contains NO node IDs, NO fixed N, and NO hardcoded model names, so learned
 *      Actor-Critic weights transfer zero-shot when changing organization size
 *      or swapping to completely new models!
 *   2. Shared-parameter PeerActorCritic (`π_θ(a_t | s_t)` + baseline `V_w(s_t)`):
 *      All equal peer nodes share the same lightweight policy & value baseline,
 *      optimizing `max E[Σ γ^t r_t]` with floored advantage `denom = max(0.25, std)`.
 *   3. Lineage Credit Assignment (`computeLineageCredits`):
 *      Propagates terminal environment reward and delayed human feedback backward
 *      through the artifact `parentIds` DAG (`γ^depth / splitFactor`), crediting
 *      Round-1 originators and crossover bridge edges — not just the final winner.
 */

export const PEER_ACTIONS = ['sprout', 'crossover', 'refine', 'critique_prune'];
export const PEER_FEATURE_DIM = 8;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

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

function softmax(logits, temperature = 0.85) {
  const temp = Math.max(0.15, Number(temperature) || 0.85);
  let maxL = -Infinity;
  for (const x of logits) if (x / temp > maxL) maxL = x / temp;
  const exps = logits.map((x) => Math.exp(x / temp - maxL));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

/**
 * Extracts a dimensionless, size- and model-invariant 8-D local observation `s_t`.
 * Safe for zero-shot transfer across different node counts N and unseen model families.
 */
export function extractPeerObservation({
  selfCredit = 0.5,
  neighborArtifacts = [],
  localRevokedRatio = 0,
  rungIndex = 0,
  maxRungIndex = 4,
  round = 1,
  maxRounds = 3,
} = {}) {
  const sc = clamp(Number(selfCredit) || 0, 0, 1);
  const scores = (Array.isArray(neighborArtifacts) ? neighborArtifacts : [])
    .map((a) => Number(a?.evalResult?.score ?? a?.score ?? 0))
    .filter((x) => Number.isFinite(x))
    .sort((a, b) => b - a);

  const bestNeighborScore = scores.length > 0 ? clamp(scores[0], 0, 1) : 0;
  const neighborGainGap = clamp(bestNeighborScore - sc, -1, 1);
  const distinctStyles = new Set(
    (Array.isArray(neighborArtifacts) ? neighborArtifacts : [])
      .map((a) => a?.style || a?.title || a?.id)
      .filter(Boolean),
  ).size;
  const hasTwoDistinctNeighbors = distinctStyles >= 2 ? 1 : 0;
  const revokedRatio = clamp(Number(localRevokedRatio) || 0, 0, 1);
  const rungNorm = maxRungIndex > 0 ? clamp(Number(rungIndex) / maxRungIndex, 0, 1) : 0;
  const roundProgress = maxRounds > 0 ? clamp(Number(round) / maxRounds, 0, 1) : 1;

  return [
    1.0,
    Number(sc.toFixed(4)),
    Number(bestNeighborScore.toFixed(4)),
    Number(neighborGainGap.toFixed(4)),
    hasTwoDistinctNeighbors,
    Number(revokedRatio.toFixed(4)),
    Number(rungNorm.toFixed(4)),
    Number(roundProgress.toFixed(4)),
  ];
}

/**
 * Traces the artifact `parentIds` DAG backward from `winnerId` (cycle-safe BFS)
 * to assign discounted causal credit to every ancestor artifact and parent->child edge.
 */
export function computeLineageCredits({
  artifacts = [],
  winnerId = null,
  terminalBonus = 0,
  gamma = 0.7,
} = {}) {
  const byId = new Map();
  for (const a of artifacts || []) {
    if (a && a.id) byId.set(String(a.id), a);
  }

  const artifactCredits = new Map();
  const edgeCredits = [];
  const winnerKey = winnerId ? String(winnerId) : null;
  if (!winnerKey || !byId.has(winnerKey)) {
    return { artifactCredits, edgeCredits, winnerLineageIds: [] };
  }

  const weights = new Map(); // id -> max lineage weight
  const depths = new Map(); // id -> min depth from winner
  const queue = [{ id: winnerKey, depth: 0, weight: 1.0 }];
  weights.set(winnerKey, 1.0);
  depths.set(winnerKey, 0);

  const visitedEdges = new Set();
  const maxDepth = 8;

  while (queue.length > 0) {
    const { id, depth, weight } = queue.shift();
    if (depth >= maxDepth) continue;
    const art = byId.get(id);
    if (!art) continue;

    const validParents = [...new Set((art.parentIds || []).map(String))].filter(
      (pid) => pid !== id && byId.has(pid),
    );
    if (validParents.length === 0) continue;

    // Discount by gamma across generations and split credit across parents
    const shareWeight = (weight * gamma) / Math.max(1, Math.sqrt(validParents.length));

    for (const pid of validParents) {
      const edgeKey = `${pid}->${id}`;
      if (!visitedEdges.has(edgeKey)) {
        visitedEdges.add(edgeKey);
        const parentArt = byId.get(pid);
        edgeCredits.push({
          fromArtifactId: pid,
          toArtifactId: id,
          fromNodeId: parentArt?.nodeId || parentArt?.author || null,
          toNodeId: art?.nodeId || art?.author || null,
          credit: Number((shareWeight * Math.max(0.1, Number(terminalBonus) || 0.5)).toFixed(4)),
        });
      }

      const prevW = weights.get(pid) || 0;
      const nextW = clamp(prevW + shareWeight, 0, 1.0);
      if (nextW > prevW + 1e-6 || !depths.has(pid)) {
        weights.set(pid, Number(nextW.toFixed(4)));
        if (!depths.has(pid) || depth + 1 < depths.get(pid)) {
          depths.set(pid, depth + 1);
        }
        queue.push({ id: pid, depth: depth + 1, weight: shareWeight });
      }
    }
  }

  for (const [id, w] of weights.entries()) {
    artifactCredits.set(id, {
      depth: depths.get(id) ?? 0,
      lineageWeight: Number(w.toFixed(4)),
      totalCredit: Number((w * Number(terminalBonus || 0)).toFixed(4)),
    });
  }

  return {
    artifactCredits,
    edgeCredits,
    winnerLineageIds: [...weights.keys()],
  };
}

/**
 * Shared-parameter Actor-Critic policy for equal peer nodes.
 * Optimizes `max E[Σ γ^t r_t]` with a learned value baseline `V_w(s)` and
 * floored advantage normalization (`denom = max(minAdvantageStd, std)`).
 */
export class PeerActorCritic {
  constructor({
    seed = null,
    temperature = 0.85,
    minAdvantageStd = 0.25,
    explorationEpsilon = 0.08,
  } = {}) {
    this.temperature = temperature;
    this.minAdvantageStd = Math.max(0.1, Number(minAdvantageStd) || 0.25);
    this.explorationEpsilon = clamp(Number(explorationEpsilon ?? 0.08), 0, 0.5);
    this._rng = seed !== null && Number.isFinite(seed) ? mulberry32(seed) : Math.random;

    this.policyWeights = PEER_ACTIONS.map(() => new Array(PEER_FEATURE_DIM).fill(0));
    this.valueWeights = new Array(PEER_FEATURE_DIM).fill(0);
    this.updatesApplied = 0;
    this._initPriors();
  }

  _initPriors() {
    // Features: [1, selfCredit, bestNeighborScore, neighborGainGap, hasTwoDistinctNeighbors, localRevokedRatio, rungNorm, roundProgress]
    const idx = Object.fromEntries(PEER_ACTIONS.map((a, i) => [a, i]));
    this.policyWeights[idx.sprout] = [0.05, -0.1, -0.25, -0.2, -0.3, 0.35, 0, -0.25];
    this.policyWeights[idx.crossover] = [0.15, 0.1, 0.35, 0.25, 0.85, 0.0, 0.1, 0.2];
    this.policyWeights[idx.refine] = [0.25, 0.2, 0.45, 0.15, -0.1, 0.2, 0.2, 0.35];
    this.policyWeights[idx.critique_prune] = [-0.25, 0.15, 0.05, 0, 0.1, 0.55, 0, 0.1];
    this.valueWeights = [0.1, 0.35, 0.3, 0.1, 0.1, -0.25, 0.05, 0.05];
  }

  predictValue(features) {
    let sum = 0;
    for (let f = 0; f < PEER_FEATURE_DIM; f += 1) {
      sum += (this.valueWeights[f] || 0) * (Number(features?.[f]) || 0);
    }
    return Number(clamp(sum, -3, 3).toFixed(6));
  }

  selectAction(features, validActions = PEER_ACTIONS) {
    const allowed = (Array.isArray(validActions) ? validActions : PEER_ACTIONS).filter((a) =>
      PEER_ACTIONS.includes(a),
    );
    const list = allowed.length > 0 ? allowed : ['sprout'];

    if (list.length === 1) {
      const actionIdx = PEER_ACTIONS.indexOf(list[0]);
      return {
        actionName: list[0],
        actionIdx,
        validIndices: [actionIdx],
        probs: [1],
        chosenLocalIdx: 0,
        features: [...features],
        predictedValue: this.predictValue(features),
      };
    }

    const validIndices = list.map((name) => PEER_ACTIONS.indexOf(name));
    const logits = validIndices.map((ai) => {
      let s = 0;
      for (let f = 0; f < PEER_FEATURE_DIM; f += 1) {
        s += this.policyWeights[ai][f] * (Number(features?.[f]) || 0);
      }
      return s;
    });

    const probs = softmax(logits, this.temperature);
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

    return {
      actionName: list[chosenLocalIdx],
      actionIdx: validIndices[chosenLocalIdx],
      validIndices,
      probs: probs.map((p) => Number(p.toFixed(6))),
      chosenLocalIdx,
      features: [...features],
      predictedValue: this.predictValue(features),
    };
  }

  /**
   * Performs TD(0) Actor-Critic updates over standard `(s, a, r, s', done)` transitions.
   */
  updateFromTransitions(
    transitions = [],
    { gamma = 0.7, lrPolicy = 0.05, lrValue = 0.08, epochs = 1 } = {},
  ) {
    const valid = (Array.isArray(transitions) ? transitions : []).filter(
      (t) => t && Array.isArray(t.state) && t.state.length === PEER_FEATURE_DIM && Number.isFinite(t.reward),
    );
    if (valid.length === 0) {
      return { transitionsUsed: 0, meanTarget: 0, meanValue: 0, updatesApplied: 0 };
    }

    let totalTarget = 0;
    let totalValue = 0;
    let applied = 0;

    for (let ep = 0; ep < epochs; ep += 1) {
      const targets = valid.map((t) => {
        const nextVal = t.done || !Array.isArray(t.nextState) ? 0 : this.predictValue(t.nextState);
        return clamp(Number(t.reward) + gamma * nextVal, -3, 3);
      });
      const values = valid.map((t) => this.predictValue(t.state));
      const deltas = targets.map((tgt, i) => tgt - values[i]);

      const meanDelta = deltas.reduce((a, b) => a + b, 0) / deltas.length;
      const varDelta = deltas.reduce((acc, d) => acc + (d - meanDelta) ** 2, 0) / deltas.length;
      const denom = Math.max(this.minAdvantageStd, Math.sqrt(varDelta));

      for (let i = 0; i < valid.length; i += 1) {
        const t = valid[i];
        const delta = deltas[i];
        const adv = delta / denom;

        // Critic update: V_w(s) moves toward TD target
        for (let f = 0; f < PEER_FEATURE_DIM; f += 1) {
          const sf = Number(t.state[f]) || 0;
          this.valueWeights[f] = Number(clamp(this.valueWeights[f] + lrValue * delta * sf, -4, 4).toFixed(6));
        }

        // Actor update: θ += α * ∇ log π_θ(a | s) * Â
        if (Array.isArray(t.validIndices) && t.validIndices.length > 1) {
          const chosenLocal = Number.isInteger(t.chosenLocalIdx) ? t.chosenLocalIdx : 0;
          for (let k = 0; k < t.validIndices.length; k += 1) {
            const ai = t.validIndices[k];
            if (!this.policyWeights[ai]) continue;
            const ind = k === chosenLocal ? 1 : 0;
            const prob = Number.isFinite(t.probs?.[k]) ? t.probs[k] : 1 / t.validIndices.length;
            const grad = adv * (ind - prob);
            for (let f = 0; f < PEER_FEATURE_DIM; f += 1) {
              const sf = Number(t.state[f]) || 0;
              this.policyWeights[ai][f] = Number(
                clamp(this.policyWeights[ai][f] + lrPolicy * grad * sf, -4, 4).toFixed(6),
              );
            }
          }
          applied += 1;
        }
      }

      if (ep === epochs - 1) {
        totalTarget = targets.reduce((a, b) => a + b, 0) / targets.length;
        totalValue = values.reduce((a, b) => a + b, 0) / values.length;
      }
    }

    this.updatesApplied += applied;
    return {
      transitionsUsed: valid.length,
      meanTarget: Number(totalTarget.toFixed(4)),
      meanValue: Number(totalValue.toFixed(4)),
      updatesApplied: applied,
    };
  }

  getState() {
    return {
      actions: [...PEER_ACTIONS],
      policyWeights: this.policyWeights.map((row) => [...row]),
      valueWeights: [...this.valueWeights],
      updatesApplied: this.updatesApplied,
    };
  }

  loadState(state) {
    if (!state || typeof state !== 'object') return;
    if (Array.isArray(state.policyWeights) && state.policyWeights.length === PEER_ACTIONS.length) {
      this.policyWeights = state.policyWeights.map((row) => {
        const out = new Array(PEER_FEATURE_DIM).fill(0);
        for (let i = 0; i < Math.min(PEER_FEATURE_DIM, row.length); i += 1) {
          out[i] = Number.isFinite(row[i]) ? row[i] : 0;
        }
        return out;
      });
    }
    if (Array.isArray(state.valueWeights)) {
      const out = new Array(PEER_FEATURE_DIM).fill(0);
      for (let i = 0; i < Math.min(PEER_FEATURE_DIM, state.valueWeights.length); i += 1) {
        out[i] = Number.isFinite(state.valueWeights[i]) ? state.valueWeights[i] : 0;
      }
      this.valueWeights = out;
    }
    this.updatesApplied = Number(state.updatesApplied ?? 0);
  }
}

/**
 * Zero-cost offline Actor-Critic replay over standard `(s, a, r, s', done)`
 * transitions stored in `SharedMemoryPool`.
 */
export function replayTrainPeerPolicy(
  memoryPool,
  { epochs = 3, gamma = 0.7, lrPolicy = 0.04, lrValue = 0.06, limit = 120 } = {},
) {
  if (!memoryPool || typeof memoryPool.getTransitions !== 'function') {
    return { epochsRun: 0, transitionsUsed: 0, updatesApplied: 0, meanTarget: 0, meanValue: 0 };
  }
  const transitions = memoryPool.getTransitions(limit);
  if (transitions.length < 2) {
    return { epochsRun: 0, transitionsUsed: transitions.length, updatesApplied: 0, meanTarget: 0, meanValue: 0 };
  }

  const agent = new PeerActorCritic();
  const saved = memoryPool.getPeerPolicyState();
  if (saved) agent.loadState(saved);

  const upd = agent.updateFromTransitions(transitions, { gamma, lrPolicy, lrValue, epochs });
  memoryPool.setPeerPolicyState(agent.getState());
  return { epochsRun: epochs, ...upd };
}
