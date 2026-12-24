/**
 * Core discrete-time simulator for the DiscussingRoom model.
 * Browser- and Node-compatible (zero external dependencies, no Node built-ins).
 */

import { createRng } from './rng.js';
import {
  createProblemGraph,
  computeRootPremiseCounts,
  getOuterNodes,
  getDerivableCandidates,
  countRecipeAffinity,
} from './problemGraph.js';
import { buildNetwork } from './network.js';

export const DEFAULT_ABILITIES = Object.freeze({
  assocScale: 1.0,
  detectFalseProb: 0.22,
  falseRejectProb: 0.06,
  speakThreshold: 0.38,
  blackboardReadProb: 0.42,
});

export const DEFAULT_CONFIG = Object.freeze({
  seed: 42,
  ticks: 80,
  unitCount: 8,
  problemGraph: 'synthesis_with_trap',
  problemGraphInstance: null,
  topology: 'groups_bridge',
  customNetwork: null,
  onWindowPolicy: null,
  policyWindow: 5,
  speakingOrder: 'novelty_priority',
  interruptPolicy: 'immediate_interrupt',
  rhythm: 'continuous',
  blackboardMode: 'structured',
  blackboardScope: 'global', // 'global' | 'local_squad' | 'hierarchical'
  blackboardCap: 6,
  memoryCapacity: 4,
  transmissionNoise: 0, // [0, 0.5] drop/fade whisper distortion across edges
  byzantineFraction: 0, // [0, 0.5] fraction of stubborn hallucinators pushing falseGoalId
  paradigmShiftTick: null, // if set and graph has GOAL_V2, invalidates GOAL at this tick
  gossipInterval: null, // if set (>0), periodic peer-to-peer cross-squad gossip every K ticks
  gwtCapacity: null, // if set (>0), tiny Global Workspace (thalamic relay) capacity
  gwtInterval: null, // if set (>0), refresh interval for the Global Workspace pulse
  recordTrace: false,
  abilities: DEFAULT_ABILITIES,
  // Intermittent rhythm schedule: 3 ticks solo thinking, 2 ticks group discussion
  soloTicks: 3,
  discussTicks: 2,
});

const BB_CONSENSUS_CAP = 6;
const BB_HYPOTHESIS_CAP = 6;
const SALIENCE_DECAY = 0.035;
const TRUST_MIN = 0.15;
const TRUST_MAX = 2.5;
const CONSENSUS_ENDORSE_THRESHOLD = 3;

function retentionScore(entry) {
  return entry.salience * (0.4 + 0.6 * entry.belief) - (entry.refuted ? 0.55 : 0);
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Computes Gini coefficient for non-negative numbers.
 */
export function computeGini(values) {
  if (!values || values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  if (sum <= 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i += 1) {
    weighted += (i + 1) * sorted[i];
  }
  return clamp((2 * weighted) / (n * sum) - (n + 1) / n, 0, 1);
}

function insertOrUpdateMemory(unit, ideaId, patch, capacity, tick, graph) {
  const existing = unit.memory.get(ideaId);
  if (existing) {
    if (patch.belief !== undefined) existing.belief = clamp(patch.belief, 0, 1);
    if (patch.salience !== undefined) existing.salience = clamp(patch.salience, 0.05, 1.0);
    if (patch.refuted !== undefined) existing.refuted = patch.refuted;
    if (patch.source !== undefined) existing.source = patch.source;
    existing.lastUsedTick = tick;
    return { evictedId: null, isNew: false };
  }

  let evictedId = null;
  if (unit.memory.size >= capacity) {
    let worstId = null;
    let worstScore = Infinity;
    for (const [id, entry] of unit.memory.entries()) {
      const score = retentionScore(entry) - Math.min(0.18, (tick - entry.lastUsedTick) * 0.012);
      if (score < worstScore) {
        worstScore = score;
        worstId = id;
      }
    }
    if (worstId !== null) {
      unit.memory.delete(worstId);
      evictedId = worstId;
    }
  }

  const node = graph.byId.get(ideaId);
  unit.memory.set(ideaId, {
    ideaId,
    belief: clamp(patch.belief ?? 0.5, 0, 1),
    salience: clamp(patch.salience ?? (node ? node.salience : 0.6), 0.05, 1.0),
    lastUsedTick: tick,
    refuted: Boolean(patch.refuted),
    source: patch.source ?? 'think',
  });

  return { evictedId, isNew: true };
}

function createBlackboard(mode) {
  return {
    mode,
    hypotheses: new Map(), // ideaId -> { ideaId, authorId, tick, salience, reads }
    consensus: new Map(), // ideaId -> { ideaId, tick, endorsements, challenges }
    endorsements: new Map(), // ideaId -> Set(unitId)
    dissent: new Map(), // ideaId -> Set(unitId)
    revoked: new Set(),
    seenCounts: new Map(), // ideaId -> number of times spoken
  };
}

function recordEndorsement(bb, ideaId, unitId) {
  if (bb.mode === 'off') return;
  let set = bb.endorsements.get(ideaId);
  if (!set) {
    set = new Set();
    bb.endorsements.set(ideaId, set);
  }
  set.add(unitId);
}

function recordChallenge(bb, ideaId, unitId) {
  if (bb.mode !== 'structured') return;
  let set = bb.dissent.get(ideaId);
  if (!set) {
    set = new Set();
    bb.dissent.set(ideaId, set);
  }
  set.add(unitId);
}

function isDiscussTick(tick, config) {
  if (config.rhythm !== 'intermittent') return true;
  const cycle = config.soloTicks + config.discussTicks;
  const phase = (tick - 1) % cycle;
  return phase >= config.soloTicks;
}

function countActiveBelievers(units, ideaId, threshold = 0.5, revokedSet = null) {
  if (revokedSet && revokedSet.has(ideaId)) return 0;
  let count = 0;
  for (const unit of units) {
    const entry = unit.memory.get(ideaId);
    if (entry && !entry.refuted && entry.belief >= threshold) count += 1;
  }
  return count;
}

function meanIncomingTrust(units) {
  const n = units.length;
  const out = new Array(n).fill(0);
  for (let target = 0; target < n; target += 1) {
    let sum = 0;
    let cnt = 0;
    for (let src = 0; src < n; src += 1) {
      if (src === target) continue;
      sum += units[src].trust.get(target) ?? 1.0;
      cnt += 1;
    }
    out[target] = cnt > 0 ? sum / cnt : 1.0;
  }
  return out;
}

function getEdgeWeight(network, speakerId, listenerId) {
  if (network.edgeWeights && network.edgeWeights[speakerId]) {
    const w = network.edgeWeights[speakerId][listenerId];
    if (Number.isFinite(w)) return clamp(w, 0.05, 2.5);
  }
  return 1.0;
}

function getFalseGoalIds(graph) {
  if (Array.isArray(graph.falseGoalIds) && graph.falseGoalIds.length > 0) {
    return graph.falseGoalIds;
  }
  return [graph.falseGoalId];
}

function isUnitAnchoredFalse(unit, bb, graph) {
  for (const fid of getFalseGoalIds(graph)) {
    if (bb.revoked.has(fid)) continue;
    const e = unit.memory.get(fid);
    if (e && !e.refuted && e.belief >= 0.72) return true;
  }
  return false;
}

function normalizeCustomNetwork(custom, unitCount) {
  const n = custom.neighbors ? custom.neighbors.length : unitCount;
  const neighbors = Array.from({ length: n }, (_, i) =>
    Array.isArray(custom.neighbors?.[i]) ? custom.neighbors[i].slice() : [],
  );
  const edgeWeights = custom.edgeWeights
    ? custom.edgeWeights.map((row) => row.slice())
    : null;
  const speakBias = Array.isArray(custom.speakBias) ? custom.speakBias.slice() : null;
  const positions =
    Array.isArray(custom.positions) && custom.positions.length === n
      ? custom.positions.map((p) => ({ x: p.x, y: p.y }))
      : Array.from({ length: n }, (_, i) => {
          const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
          return {
            x: Number((0.5 + 0.34 * Math.cos(angle)).toFixed(4)),
            y: Number((0.5 + 0.34 * Math.sin(angle)).toFixed(4)),
          };
        });
  const edges = Array.isArray(custom.edges)
    ? custom.edges.slice()
    : (() => {
        const out = [];
        for (let u = 0; u < n; u += 1) {
          for (const v of neighbors[u]) {
            out.push({ from: u, to: v, isBridge: false, weight: edgeWeights ? edgeWeights[u][v] : 1.0 });
          }
        }
        return out;
      })();
  return {
    topology: 'custom',
    unitCount: n,
    neighbors,
    edgeWeights,
    speakBias,
    groups: [Array.from({ length: n }, (_, i) => i)],
    leaderId: null,
    positions,
    edges,
  };
}

function serializeSnapshot(tick, discussing, units, bb, graph, events) {
  const ideaStates = {};
  for (const node of graph.nodes) {
    let believers = 0;
    let totalBelief = 0;
    let refuters = 0;
    for (const unit of units) {
      const e = unit.memory.get(node.id);
      if (!e) continue;
      if (e.refuted) {
        refuters += 1;
      } else if (e.belief >= 0.35) {
        believers += 1;
        totalBelief += e.belief;
      }
    }
    const inConsensus = bb.consensus.has(node.id);
    const inHypotheses = bb.hypotheses.has(node.id);
    const isRevoked = bb.revoked.has(node.id);
    ideaStates[node.id] = {
      believers,
      refuters,
      avgBelief: believers > 0 ? Number((totalBelief / believers).toFixed(2)) : 0,
      inConsensus,
      inHypotheses,
      isRevoked,
    };
  }

  const incoming = meanIncomingTrust(units);
  let leaderId = 0;
  for (let i = 1; i < incoming.length; i += 1) {
    if (incoming[i] > incoming[leaderId]) leaderId = i;
  }

  return {
    tick,
    discussing,
    events,
    units: units.map((u) => ({
      id: u.id,
      memory: Array.from(u.memory.values()).map((e) => ({
        ideaId: e.ideaId,
        belief: Number(e.belief.toFixed(2)),
        salience: Number(e.salience.toFixed(2)),
        refuted: e.refuted,
      })),
      incomingTrust: Number(incoming[u.id].toFixed(2)),
      anchoredFalse: isUnitAnchoredFalse(u, bb, graph),
      holdsGoal:
        u.memory.has(graph.goalId) &&
        !u.memory.get(graph.goalId).refuted &&
        u.memory.get(graph.goalId).belief >= 0.5,
    })),
    blackboard: {
      mode: bb.mode,
      consensus: Array.from(bb.consensus.keys()),
      hypotheses: Array.from(bb.hypotheses.keys()),
      dissent: Array.from(bb.dissent.entries()).map(([ideaId, set]) => ({
        ideaId,
        count: set.size,
      })),
      revoked: Array.from(bb.revoked.values()),
    },
    ideaStates,
    leaderId,
  };
}

/**
 * Selects which speaker(s) get the floor on this tick based on topology and speaking order.
 * Supports parallel local discussions in `ring` and `groups_bridge` (Blueprint §I.4).
 */
function selectSpeakers(units, network, bb, config, state, rng, tick) {
  if (network.topology === 'isolated') return [];

  const eligible = (unit) => {
    if (unit.pendingChallenge && !bb.revoked.has(unit.pendingChallenge)) return true;
    for (const entry of unit.memory.values()) {
      if (!entry.refuted && entry.belief >= config.abilities.speakThreshold) return true;
    }
    return false;
  };

  const scoreUnit = (unit) => {
    if (unit.pendingChallenge) return 2.2;
    if (config.speakingOrder === 'novelty_priority') {
      let best = 0;
      for (const entry of unit.memory.values()) {
        if (entry.refuted || entry.belief < config.abilities.speakThreshold) continue;
        const seen = bb.seenCounts.get(entry.ideaId) ?? 0;
        const novelty = 1 / (1 + seen * 0.45);
        const s = novelty * (0.5 + 0.5 * entry.salience);
        if (s > best) best = s;
      }
      return best;
    }
    if (config.speakingOrder === 'free_competition') {
      let best = 0;
      for (const entry of unit.memory.values()) {
        if (entry.refuted || entry.belief < config.abilities.speakThreshold) continue;
        const s = entry.salience * (0.4 + 0.6 * entry.belief);
        if (s > best) best = s;
      }
      return best + rng.next() * 0.35;
    }
    return 1;
  };

  const pickFromPool = (pool, count, key) => {
    const ready = pool.filter((id) => eligible(units[id]));
    if (ready.length === 0) return [];

    if (config.speakingOrder === 'round_robin') {
      const chosen = [];
      let cursor = state.rrCursors.get(key) ?? 0;
      let checked = 0;
      while (chosen.length < count && checked < pool.length) {
        const candidate = pool[cursor % pool.length];
        cursor = (cursor + 1) % pool.length;
        checked += 1;
        if (eligible(units[candidate]) && !chosen.includes(candidate)) {
          chosen.push(candidate);
        }
      }
      state.rrCursors.set(key, cursor);
      return chosen;
    }

    const scored = ready
      .map((id) => ({ id, score: scoreUnit(units[id]) }))
      .sort((a, b) => b.score - a.score);

    const picked = [];
    for (const item of scored) {
      if (picked.length >= count) break;
      picked.push(item.id);
    }
    return picked;
  };

  if (
    network.topology === 'groups_bridge' ||
    network.topology === 'modular_clusters' ||
    network.topology === 'small_world_clusters'
  ) {
    const chosen = [];
    for (let g = 0; g < network.groups.length; g += 1) {
      chosen.push(...pickFromPool(network.groups[g], 1, `g${g}`));
    }
    return chosen;
  }

  if (network.topology === 'ring') {
    // Allow greedy non-adjacent local speakers scaling with N (N=8 -> 2, identical to before)
    const allIds = network.groups[0];
    const maxSlots = Math.max(2, Math.floor(network.unitCount / 4));
    const ordered = pickFromPool(allIds, network.unitCount, 'ring0');
    const chosen = [];
    const blocked = new Set();
    for (const id of ordered) {
      if (chosen.length >= maxSlots) break;
      if (blocked.has(id)) continue;
      chosen.push(id);
      blocked.add(id);
      for (const nbr of network.neighbors[id]) blocked.add(nbr);
    }
    return chosen;
  }

  if (network.topology === 'star_leader') {
    if (network.leaderId === null || network.unitCount <= 1) return [];
    const allIds = network.groups[0];
    // Hub speaks regularly so information actually flows through the center
    if (tick % 2 === 1 && eligible(units[network.leaderId])) {
      const spokes = allIds.filter((id) => id !== network.leaderId);
      const spoke = pickFromPool(spokes, 1, 'spoke');
      return [network.leaderId, ...spoke];
    }
    return pickFromPool(allIds, 2, 'star');
  }

  if (network.topology === 'custom') {
    // Topology-agnostic local-interference parallel speaker selection:
    // Dense broadcast edges naturally serialize speakers; sparse/modular graphs allow parallel talks.
    const maxParallel = 3;
    const allIds = network.groups[0];
    const ready = allIds.filter((id) => eligible(units[id]));
    if (ready.length === 0) return [];

    const scored = ready
      .map((id) => ({
        id,
        score: scoreUnit(units[id]) + (network.speakBias?.[id] ?? 0) * 0.45,
      }))
      .sort((a, b) => b.score - a.score);

    const chosen = [];
    const busy = new Set();
    for (const item of scored) {
      if (chosen.length >= maxParallel) break;
      if (busy.has(item.id)) continue;
      chosen.push(item.id);
      busy.add(item.id);
      for (const listenerId of network.neighbors[item.id]) {
        if (getEdgeWeight(network, item.id, listenerId) >= 0.5) {
          busy.add(listenerId);
        }
      }
    }
    return chosen;
  }

  // all_to_all: 1 global speaker per tick (broadcast reaches everyone)
  return pickFromPool(network.groups[0], 1, 'global');
}

function chooseUtterance(unit, bb, config, graph, rng) {
  if (unit.pendingChallenge) {
    const targetId = unit.pendingChallenge;
    unit.pendingChallenge = null;
    if (!bb.revoked.has(targetId)) {
      return { type: 'challenge', ideaId: targetId, confidence: 0.9 };
    }
  }

  const speakable = [];
  for (const entry of unit.memory.values()) {
    if (entry.refuted) continue;
    if (entry.belief < config.abilities.speakThreshold) continue;
    if (bb.revoked.has(entry.ideaId)) continue;
    const seen = bb.seenCounts.get(entry.ideaId) ?? 0;
    const node = graph.byId.get(entry.ideaId);
    const novelty = 1 / (1 + seen * 0.45);
    let weight = entry.salience * (0.35 + 0.65 * entry.belief);
    if (config.speakingOrder === 'novelty_priority') {
      weight *= 0.35 + 1.45 * novelty;
    }
    if (node && node.id === graph.goalId) weight *= 2.2;
    speakable.push({ entry, weight });
  }

  if (speakable.length === 0) return null;
  const picked = rng.weightedPick(speakable, (x) => x.weight);
  if (!picked) return null;

  const isSupport =
    picked.entry.belief >= 0.7 || bb.consensus.has(picked.entry.ideaId);
  return {
    type: isSupport ? 'support' : 'propose',
    ideaId: picked.entry.ideaId,
    confidence: picked.entry.belief,
  };
}

/**
 * Runs a single DiscussingRoom simulation.
 */
export function runSimulation(userConfig = {}) {
  const config = {
    ...DEFAULT_CONFIG,
    ...userConfig,
    abilities: {
      ...DEFAULT_ABILITIES,
      ...(userConfig.abilities || {}),
    },
  };

  const rng = createRng(config.seed);
  const graph =
    config.problemGraphInstance ||
    createProblemGraph(config.problemGraph || 'synthesis_with_trap');
  const rootPremiseCounts =
    graph.rootPremiseCounts || computeRootPremiseCounts(graph);
  const falseGoalIds = getFalseGoalIds(graph);

  const isDynamic = typeof config.onWindowPolicy === 'function';
  const network = isDynamic
    ? normalizeCustomNetwork(
        {
          neighbors: Array.from({ length: config.unitCount }, () => []),
          edgeWeights: Array.from({ length: config.unitCount }, () =>
            new Array(config.unitCount).fill(0),
          ),
          speakBias: new Array(config.unitCount).fill(0),
          edges: [],
        },
        config.unitCount,
      )
    : config.customNetwork
      ? normalizeCustomNetwork(config.customNetwork, config.unitCount)
      : buildNetwork(config.topology, config.unitCount, config.seed);
  const outerNodes = getOuterNodes(graph);
  const bb = createBlackboard(config.blackboardMode);
  const bbConsensusCap = Math.max(4, Math.floor(config.blackboardCap || BB_CONSENSUS_CAP));
  const bbHypothesisCap = Math.max(4, Math.floor(config.blackboardCap || BB_HYPOTHESIS_CAP));
  const quorum = Math.ceil(network.unitCount / 2);
  const endorseThreshold = Math.min(CONSENSUS_ENDORSE_THRESHOLD, quorum);

  // Partition units into squads (used by local/hierarchical BB, gossip, and GWT relay)
  const bbScope = config.blackboardScope || 'global';
  const squadGroups = [];
  const squadOfUnit = new Array(network.unitCount).fill(0);
  if (
    network.topology === 'modular_clusters' ||
    network.topology === 'small_world_clusters' ||
    network.topology === 'groups_bridge'
  ) {
    for (let s = 0; s < network.groups.length; s += 1) {
      const g = network.groups[s].slice();
      squadGroups.push(g);
      for (const uid of g) squadOfUnit[uid] = s;
    }
  } else {
    const squadSize = 4;
    const sc = Math.max(1, Math.ceil(network.unitCount / squadSize));
    for (let s = 0; s < sc; s += 1) squadGroups.push([]);
    for (let uid = 0; uid < network.unitCount; uid += 1) {
      const s = Math.floor(uid / squadSize);
      squadGroups[s].push(uid);
      squadOfUnit[uid] = s;
    }
  }
  const numSquads = Math.max(1, squadGroups.length);
  const squadBBs =
    bbScope === 'global'
      ? [bb]
      : Array.from({ length: numSquads }, () => createBlackboard(config.blackboardMode));
  const getUnitBB = (uid) => (bbScope === 'global' ? bb : squadBBs[squadOfUnit[uid]]);
  const allBBs = bbScope === 'global' ? [bb] : [...squadBBs, bb];

  const gossipInterval =
    config.gossipInterval && config.gossipInterval > 0
      ? Math.floor(config.gossipInterval)
      : null;
  const gwtCapacity =
    config.gwtCapacity && config.gwtCapacity > 0
      ? Math.floor(config.gwtCapacity)
      : null;
  const gwtInterval =
    config.gwtInterval && config.gwtInterval > 0
      ? Math.floor(config.gwtInterval)
      : null;
  let gwtPulse = []; // tiny broadcast buffer refreshed every gwtInterval ticks

  // Transmission noise & Byzantine stubborn hallucinators
  const txNoise = clamp(Number(config.transmissionNoise || 0), 0, 0.5);
  const byzCount = Math.min(
    Math.floor(network.unitCount * 0.5),
    Math.round(network.unitCount * clamp(Number(config.byzantineFraction || 0), 0, 0.5)),
  );
  const byzantineSet = new Set();
  if (byzCount > 0 && network.unitCount >= 2) {
    const step = network.unitCount / byzCount;
    for (let k = 0; k < byzCount; k += 1) {
      byzantineSet.add(Math.floor(k * step) % network.unitCount);
    }
  }

  // Paradigm shift tracking (when paradigmShiftTick is set and graph has GOAL_V2)
  const hasShiftGoal = Boolean(config.paradigmShiftTick && graph.byId.has('GOAL_V2'));
  let activeGoalId = graph.goalId;
  let shifted = false;
  let shiftRecoveredTick = null;

  // Strictly label-free dynamic topology rewiring helper
  const rewireDynamicNetwork = (action) => {
    const n = network.unitCount;
    const half = Math.ceil(n / 2);
    const intraWeight = clamp(Number(action?.intraWeight ?? 1.0), 0, 2.0);
    const bridgeWeight = clamp(Number(action?.bridgeWeight ?? 1.0), 0, 2.0);
    const globalProb = clamp(Number(action?.globalProb ?? 0.0), 0, 1.0);
    const edges = [];
    let edgeCount = 0;

    for (let i = 0; i < n; i += 1) {
      network.neighbors[i] = [];
      for (let j = 0; j < n; j += 1) {
        network.edgeWeights[i][j] = 0;
      }
    }

    const addDirected = (u, v, w) => {
      if (u === v) return;
      network.neighbors[u].push(v);
      network.edgeWeights[u][v] = w;
      edges.push({ from: u, to: v, weight: w });
      edgeCount += 1;
    };

    const isBridgePair = (i, j) => {
      const a = Math.min(i, j);
      const b = Math.max(i, j);
      // Up to 2 fixed bridge pairs connecting the two subgroups
      return (
        (a === half - 1 && b === half) ||
        (half >= 3 && a === Math.floor((half - 1) / 2) && b === half + Math.floor((n - half) / 2))
      );
    };

    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const sameGroup = (i < half && j < half) || (i >= half && j >= half);
        if (sameGroup) {
          if (intraWeight >= 0.25) {
            addDirected(i, j, intraWeight);
            addDirected(j, i, intraWeight);
          }
        } else if (isBridgePair(i, j)) {
          if (bridgeWeight >= 0.25) {
            addDirected(i, j, bridgeWeight);
            addDirected(j, i, bridgeWeight);
          }
        } else if (globalProb > 0 && rng.chance(globalProb)) {
          const w = 0.4 + 1.0 * globalProb;
          addDirected(i, j, w);
          addDirected(j, i, w);
        }
      }
    }
    network.edges = edges;
    return edgeCount / Math.max(1, n * (n - 1));
  };

  // Label-free observable state builder (ZERO access to truth, GOAL, or falseGoalIds)
  const buildLabelFreeObs = (tick, winChallenges, winDiscoveries) => {
    const activeIds = new Set();
    const ideaCounts = new Map();
    let maxRootBreadth = 0;
    for (const unit of units) {
      for (const [ideaId, entry] of unit.memory.entries()) {
        if (entry.refuted || bb.revoked.has(ideaId) || entry.belief < 0.35) continue;
        activeIds.add(ideaId);
        ideaCounts.set(ideaId, (ideaCounts.get(ideaId) ?? 0) + 1);
        const rb = rootPremiseCounts.get(ideaId) ?? 1;
        if (rb > maxRootBreadth) maxRootBreadth = rb;
      }
    }
    let maxShare = 0;
    for (const c of ideaCounts.values()) {
      const sh = c / network.unitCount;
      if (sh > maxShare) maxShare = sh;
    }
    return {
      timeFrac: clamp(tick / config.ticks, 0, 1),
      activeDiversity: clamp(activeIds.size / 12, 0, 1),
      topConsensusShare: clamp(maxShare, 0, 1),
      recentChallengeRate: clamp(winChallenges / network.unitCount, 0, 1),
      recentNoveltyRate: clamp(winDiscoveries / network.unitCount, 0, 1),
      bbFillRatio: clamp((bb.consensus.size + bb.hypotheses.size) / 12, 0, 1),
      maxActiveRootBreadth: clamp(maxRootBreadth / 4, 0, 1),
    };
  };

  // Initialize homogeneous units (capability fixed across topologies)
  const units = Array.from({ length: network.unitCount }, (_, id) => {
    const trust = new Map();
    for (let j = 0; j < network.unitCount; j += 1) {
      if (j === id) continue;
      // Designated leader starts with modest initial trust bump
      trust.set(j, network.leaderId === j ? 1.35 : 1.0);
    }
    return {
      id,
      memory: new Map(),
      trust,
      pendingChallenge: null,
    };
  });

  const rrState = { rrCursors: new Map() };
  const trace = config.recordTrace ? [] : null;

  // Metrics accumulators
  let goalDiscoveredTick = null;
  let goalConsensusTick = null;
  let falseConsensusReached = false;
  let falseConsensusTick = null;
  let falseConsensusClearedAfter = false;
  let diversitySum = 0;
  let diversityTicks = 0;
  let messagesSent = 0;
  let challengesSent = 0;
  let revocations = 0;
  let discoveries = 0;
  let totalEvictions = 0;
  const maxMemoryObserved = { value: 0 };

  // Dynamic policy & strictly label-free epistemic trackers
  const policyWindow = Math.max(1, Math.floor(config.policyWindow || 5));
  let currentTalkGate = 1;
  let winChallenges = 0;
  let winDiscoveries = 0;
  let firstConsensusTick = null;
  let earlyDivSum = 0;
  let earlyDivTicks = 0;
  const phaseAcc = {
    early: { n: 0, density: 0, intra: 0, bridge: 0, global: 0, talk: 0 },
    mid: { n: 0, density: 0, intra: 0, bridge: 0, global: 0, talk: 0 },
    late: { n: 0, density: 0, intra: 0, bridge: 0, global: 0, talk: 0 },
  };

  const recordMaxMem = () => {
    for (const u of units) {
      if (u.memory.size > maxMemoryObserved.value) {
        maxMemoryObserved.value = u.memory.size;
      }
    }
  };

  const emitChallenge = (challenger, ideaId, tick, events, isImmediate) => {
    const targets = network.neighbors[challenger.id];
    recordChallenge(getUnitBB(challenger.id), ideaId, challenger.id);
    if (targets.length === 0) return;

    challengesSent += 1;
    messagesSent += targets.length;

    if (events) {
      events.push({
        type: 'challenge',
        speakerId: challenger.id,
        ideaId,
        targets: targets.slice(),
        immediate: isImmediate,
      });
    }

    for (const listenerId of targets) {
      if (byzantineSet.has(listenerId) && ideaId === graph.falseGoalId) continue;
      if (txNoise > 0 && rng.chance(txNoise * 0.5)) continue; // dropped challenge
      const listener = units[listenerId];
      const ew = getEdgeWeight(network, challenger.id, listenerId);
      const trustWeight = (listener.trust.get(challenger.id) ?? 1.0) * ew;
      const existing = listener.memory.get(ideaId);
      if (existing) {
        existing.belief = clamp(existing.belief - 0.42 * trustWeight, 0, 1);
        existing.lastUsedTick = tick;
        if (existing.belief < 0.25 || trustWeight >= 0.95) {
          existing.refuted = true;
          recordChallenge(getUnitBB(listener.id), ideaId, listener.id);
        }
      } else {
        insertOrUpdateMemory(
          listener,
          ideaId,
          { belief: 0.05, salience: 0.45, refuted: true, source: 'challenge' },
          config.memoryCapacity,
          tick,
          graph,
        );
      }
    }
  };

  for (let tick = 1; tick <= config.ticks; tick += 1) {
    const prevChallenges = challengesSent;
    const prevDiscoveries = discoveries;

    // Paradigm shift: invalidate GOAL and switch active target to GOAL_V2
    if (hasShiftGoal && !shifted && tick === config.paradigmShiftTick) {
      shifted = true;
      activeGoalId = 'GOAL_V2';
      for (const bInst of allBBs) {
        bInst.consensus.delete(graph.goalId);
        bInst.hypotheses.delete(graph.goalId);
        bInst.revoked.add(graph.goalId);
      }
      for (const unit of units) {
        const oldE = unit.memory.get(graph.goalId);
        if (oldE) {
          oldE.refuted = true;
          oldE.belief = 0.05;
        }
      }
    }

    // Keep Byzantine hallucinators permanently locked on falseGoalId
    if (byzantineSet.size > 0) {
      for (const bId of byzantineSet) {
        insertOrUpdateMemory(
          units[bId],
          graph.falseGoalId,
          { belief: 1.0, salience: 1.0, refuted: false, source: 'byzantine' },
          config.memoryCapacity,
          tick,
          graph,
        );
      }
    }

    // Optional in-episode dynamic rewiring driven purely by label-free observations
    if (isDynamic && (tick === 1 || (tick - 1) % policyWindow === 0)) {
      const obs = buildLabelFreeObs(tick, winChallenges, winDiscoveries);
      const action = config.onWindowPolicy(obs, tick) || {};
      const density = rewireDynamicNetwork(action);
      currentTalkGate = action.talkGate === 0 ? 0 : 1;
      const bucket =
        tick <= config.ticks * 0.3125
          ? phaseAcc.early
          : tick <= config.ticks * 0.6875
            ? phaseAcc.mid
            : phaseAcc.late;
      bucket.n += 1;
      bucket.density += density;
      bucket.intra += clamp(Number(action.intraWeight ?? 1.0), 0, 2.0);
      bucket.bridge += clamp(Number(action.bridgeWeight ?? 1.0), 0, 2.0);
      bucket.global += clamp(Number(action.globalProb ?? 0.0), 0, 1.0);
      bucket.talk += currentTalkGate;
      winChallenges = 0;
      winDiscoveries = 0;
    }

    const discussing = isDynamic ? currentTalkGate === 1 : isDiscussTick(tick, config);
    const events = trace ? [] : null;

    // 1. Decay salience slightly on unit memory
    for (const unit of units) {
      for (const entry of unit.memory.values()) {
        entry.salience = Math.max(0.08, entry.salience - SALIENCE_DECAY);
      }
    }

    // 2. Blackboard Read (respects blackboardScope: global / local_squad / hierarchical)
    if (bb.mode !== 'off') {
      const readFromBoard = (unit, board) => {
        const poolIds = [];
        for (const id of board.consensus.keys()) {
          if (!board.revoked.has(id)) poolIds.push({ id, priority: 1.0 });
        }
        if (board.mode === 'structured') {
          for (const id of board.hypotheses.keys()) {
            if (!board.revoked.has(id) && !board.consensus.has(id)) {
              poolIds.push({ id, priority: 1.15 });
            }
          }
        }
        if (poolIds.length === 0) return;
        const candidates = poolIds.filter((item) => {
          const e = unit.memory.get(item.id);
          return !e || (!e.refuted && e.belief < 0.7);
        });
        if (candidates.length === 0) return;
        const picked = rng.weightedPick(candidates, (item) => {
          const affinity = countRecipeAffinity(unit.memory, graph, item.id);
          return item.priority * (1 + affinity * 1.8);
        });
        if (!picked) return;
        const node = graph.byId.get(picked.id);
        const { evictedId } = insertOrUpdateMemory(
          unit,
          picked.id,
          {
            belief: board.consensus.has(picked.id) ? 0.68 : 0.56,
            salience: Math.min(0.95, (node ? node.salience : 0.6) + 0.14),
            source: 'blackboard',
          },
          config.memoryCapacity,
          tick,
          graph,
        );
        if (evictedId) totalEvictions += 1;
        const hEntry = board.hypotheses.get(picked.id);
        if (hEntry) hEntry.reads += 1;
        if (events) {
          events.push({ type: 'bb_read', unitId: unit.id, ideaId: picked.id });
        }
      };

      for (const unit of units) {
        if (byzantineSet.has(unit.id)) continue;
        if (bbScope === 'global') {
          if (rng.chance(config.abilities.blackboardReadProb)) readFromBoard(unit, bb);
        } else if (bbScope === 'local_squad') {
          if (rng.chance(config.abilities.blackboardReadProb)) {
            readFromBoard(unit, squadBBs[squadOfUnit[unit.id]]);
          }
        } else {
          // hierarchical: local squad board (0.35) or promoted top summary board (0.20)
          if (rng.chance(0.35)) readFromBoard(unit, squadBBs[squadOfUnit[unit.id]]);
          if (rng.chance(0.20)) readFromBoard(unit, bb);
        }
      }
    }

    // 2b. Optional Thalamocortical Global Workspace (GWT) pulse read (tiny capacity bottleneck)
    if (gwtCapacity && gwtInterval && gwtPulse.length > 0) {
      for (const unit of units) {
        if (byzantineSet.has(unit.id)) continue;
        if (!rng.chance(0.30)) continue;
        const unitBB = getUnitBB(unit.id);
        const candidates = gwtPulse.filter((id) => {
          if (unitBB.revoked.has(id)) return false;
          const e = unit.memory.get(id);
          return !e || (!e.refuted && e.belief < 0.7);
        });
        if (candidates.length === 0) continue;
        const pickedId = rng.weightedPick(candidates, (id) => {
          const affinity = countRecipeAffinity(unit.memory, graph, id);
          return 1 + affinity * 2.0;
        });
        if (!pickedId) continue;
        const node = graph.byId.get(pickedId);
        const { evictedId } = insertOrUpdateMemory(
          unit,
          pickedId,
          {
            belief: 0.60,
            salience: Math.min(0.95, (node ? node.salience : 0.6) + 0.12),
            source: 'gwt',
          },
          config.memoryCapacity,
          tick,
          graph,
        );
        if (evictedId) totalEvictions += 1;
        if (events) {
          events.push({ type: 'gwt_read', unitId: unit.id, ideaId: pickedId });
        }
      }
    }

    // 3. Think / Associate
    for (const unit of units) {
      const anchoredOnFalse = isUnitAnchoredFalse(unit, bb, graph);
      const anchorFactor = anchoredOnFalse ? 0.25 : 1.0;

      const derivable = getDerivableCandidates(unit.memory, graph, bb.revoked, 0.35);
      let derivedSomething = false;

      if (derivable.length > 0) {
        const picked = rng.weightedPick(derivable, (c) => {
          const boost = c.node.id === graph.goalId ? 2.5 : c.type === 'full' ? 1.5 : 0.6;
          return c.prob * boost;
        });
        if (picked && rng.chance(picked.prob * config.abilities.assocScale * anchorFactor)) {
          const node = picked.node;
          // Slightly lower initial belief for partial jumps
          const newBelief = picked.type === 'full' ? 0.74 : 0.52;
          const { evictedId, isNew } = insertOrUpdateMemory(
            unit,
            node.id,
            {
              belief: newBelief,
              salience: node.salience,
              source: 'derive',
            },
            config.memoryCapacity,
            tick,
            graph,
          );
          if (evictedId) totalEvictions += 1;
          if (isNew) discoveries += 1;
          recordEndorsement(bb, node.id, unit.id);

          // Reinforce prerequisite memory items that were just used
          for (const reqId of picked.recipe) {
            const reqEntry = unit.memory.get(reqId);
            if (reqEntry) {
              reqEntry.salience = Math.min(1.0, reqEntry.salience + 0.12);
              reqEntry.lastUsedTick = tick;
            }
          }

          if (events && isNew) {
            events.push({
              type: 'derive',
              unitId: unit.id,
              ideaId: node.id,
              via: picked.recipe.slice(),
            });
          }
          derivedSomething = true;
        }
      }

      if (!derivedSomething) {
        const undiscovered = outerNodes.filter((n) => {
          if (bb.revoked.has(n.id)) return false;
          const e = unit.memory.get(n.id);
          return !e || (!e.refuted && e.belief < 0.7);
        });
        if (undiscovered.length > 0) {
          const totalRate = undiscovered.reduce((acc, n) => acc + n.baseDiscovery, 0);
          // Cap combined per-tick outer discovery chance to avoid saturation
          const discoverChance = Math.min(0.45, totalRate * 0.65) * config.abilities.assocScale * anchorFactor;
          if (rng.chance(discoverChance)) {
            const node = rng.weightedPick(undiscovered, (n) => n.baseDiscovery);
            if (node) {
              const { evictedId, isNew } = insertOrUpdateMemory(
                unit,
                node.id,
                {
                  belief: 0.62,
                  salience: node.salience,
                  source: 'discover',
                },
                config.memoryCapacity,
                tick,
                graph,
              );
              if (evictedId) totalEvictions += 1;
              if (isNew) discoveries += 1;
              recordEndorsement(bb, node.id, unit.id);

              if (events && isNew) {
                events.push({
                  type: 'discover',
                  unitId: unit.id,
                  ideaId: node.id,
                });
              }
            }
          }
        }
      }

      // Solo internal check against false ideas in memory (requires evidence or luck)
      for (const entry of unit.memory.values()) {
        if (entry.refuted || bb.revoked.has(entry.ideaId)) continue;
        const node = graph.byId.get(entry.ideaId);
        if (!node || node.truth !== false) continue;
        const hasDeepTrue = Array.from(unit.memory.values()).some((m) => {
          const mn = graph.byId.get(m.ideaId);
          return mn && mn.truth === true && mn.depth >= 2 && !m.refuted && m.belief >= 0.45;
        });
        const selfDetect = (config.abilities.detectFalseProb * 0.45) + (hasDeepTrue ? 0.14 : 0);
        if (rng.chance(selfDetect)) {
          entry.refuted = true;
          entry.belief = 0.05;
          recordChallenge(bb, node.id, unit.id);
          if (config.interruptPolicy === 'immediate_interrupt') {
            emitChallenge(unit, node.id, tick, events, true);
          } else {
            unit.pendingChallenge = node.id;
          }
        }
      }
    }

    // 4. Speak & Propagate
    if (discussing && network.topology !== 'isolated') {
      const speakers = selectSpeakers(units, network, bb, config, rrState, rng, tick);
      for (const speakerId of speakers) {
        const speaker = units[speakerId];
        const msg = byzantineSet.has(speakerId)
          ? { type: 'support', ideaId: graph.falseGoalId, confidence: 1.0 }
          : chooseUtterance(speaker, getUnitBB(speakerId), config, graph, rng);
        if (!msg) continue;

        if (msg.type === 'challenge') {
          emitChallenge(speaker, msg.ideaId, tick, events, false);
          continue;
        }

        const targets = network.neighbors[speakerId];
        if (targets.length === 0) continue;

        const speakerBB = getUnitBB(speakerId);
        const node = graph.byId.get(msg.ideaId);
        speakerBB.seenCounts.set(msg.ideaId, (speakerBB.seenCounts.get(msg.ideaId) ?? 0) + 1);
        recordEndorsement(speakerBB, msg.ideaId, speakerId);
        messagesSent += targets.length;

        // Structured blackboard persists open hypotheses beyond individual memory
        if (
          speakerBB.mode === 'structured' &&
          node &&
          !speakerBB.revoked.has(node.id) &&
          !speakerBB.consensus.has(node.id)
        ) {
          if (node.relevance === 'bridge' || node.depth >= 2 || node.relevance === 'core') {
            if (!speakerBB.hypotheses.has(node.id)) {
              if (speakerBB.hypotheses.size >= bbHypothesisCap) {
                let worstId = null;
                let worstScore = Infinity;
                for (const [hId, h] of speakerBB.hypotheses.entries()) {
                  const s = h.reads * 1.5 - (tick - h.tick) * 0.1;
                  if (s < worstScore) {
                    worstScore = s;
                    worstId = hId;
                  }
                }
                if (worstId) speakerBB.hypotheses.delete(worstId);
              }
              speakerBB.hypotheses.set(node.id, {
                ideaId: node.id,
                authorId: speakerId,
                tick,
                salience: node.salience,
                reads: 0,
              });
            }
          }
        }

        if (events) {
          events.push({
            type: msg.type,
            speakerId,
            ideaId: msg.ideaId,
            targets: targets.slice(),
          });
        }

        // Deliver to listeners (with optional whisper transmission noise)
        for (const listenerId of targets) {
          if (byzantineSet.has(listenerId)) continue;
          let txScale = 1.0;
          let salDrop = 0.0;
          if (txNoise > 0 && rng.chance(txNoise)) {
            if (rng.chance(0.5)) continue; // message dropped in transit
            txScale = 0.4; // faded/distorted whisper
            salDrop = 0.25;
          }
          const listener = units[listenerId];
          const listenerBB = getUnitBB(listenerId);
          const ew = getEdgeWeight(network, speakerId, listenerId);
          const trustWeight = (listener.trust.get(speakerId) ?? 1.0) * ew * txScale;

          if (node && node.truth === false) {
            const hasDeepTrue = Array.from(listener.memory.values()).some((m) => {
              const mn = graph.byId.get(m.ideaId);
              return mn && mn.truth === true && mn.depth >= 2 && !m.refuted && m.belief >= 0.45;
            });
            const detectProb = clamp(
              config.abilities.detectFalseProb + (hasDeepTrue ? 0.22 : 0),
              0,
              0.95,
            );
            if (rng.chance(detectProb)) {
              insertOrUpdateMemory(
                listener,
                msg.ideaId,
                { belief: 0.05, salience: 0.42, refuted: true, source: 'verify' },
                config.memoryCapacity,
                tick,
                graph,
              );
              listener.trust.set(
                speakerId,
                clamp(trustWeight * 0.80, TRUST_MIN, TRUST_MAX),
              );
              recordChallenge(listenerBB, msg.ideaId, listenerId);
              if (config.interruptPolicy === 'immediate_interrupt') {
                emitChallenge(listener, msg.ideaId, tick, events, true);
              } else {
                listener.pendingChallenge = msg.ideaId;
              }
              continue;
            }
          } else if (node && node.truth === true) {
            if (rng.chance(config.abilities.falseRejectProb)) {
              continue;
            }
          }

          const existing = listener.memory.get(msg.ideaId);
          if (existing && existing.refuted) {
            // Only very trusted strong consensus can re-open a refuted item
            if (trustWeight > 1.35 && msg.confidence > 0.8) {
              existing.refuted = false;
              existing.belief = 0.4;
              existing.lastUsedTick = tick;
            }
            continue;
          }

          const boost = clamp(0.18 * trustWeight * msg.confidence, 0.06, 0.42);
          if (existing) {
            existing.belief = clamp(existing.belief + boost, 0, 1);
            existing.salience = Math.max(0.08, Math.min(1.0, existing.salience + 0.12 - salDrop));
            existing.lastUsedTick = tick;
            // Corroboration increases trust in speaker
            listener.trust.set(
              speakerId,
              clamp(trustWeight * 1.07, TRUST_MIN, TRUST_MAX),
            );
          } else {
            const initialBelief = clamp(0.36 + 0.24 * trustWeight * msg.confidence, 0.3, 0.82);
            const { evictedId } = insertOrUpdateMemory(
              listener,
              msg.ideaId,
              {
                belief: initialBelief,
                salience: Math.max(0.08, (node ? node.salience : 0.6) - salDrop),
                source: `heard:${speakerId}`,
              },
              config.memoryCapacity,
              tick,
              graph,
            );
            if (evictedId) totalEvictions += 1;
          }
          recordEndorsement(listenerBB, msg.ideaId, listenerId);
        }
      }

      // 4b. Optional decentralized peer-to-peer cross-squad gossip (no global blackboard needed)
      if (gossipInterval && numSquads >= 2 && tick % gossipInterval === 0) {
        for (let s = 0; s < numSquads; s += 1) {
          const localMembers = squadGroups[s];
          if (localMembers.length === 0) continue;
          const localBoard = bbScope === 'global' ? bb : squadBBs[s];
          let chosenIdeaId = null;
          let chosenScore = -Infinity;
          let senderId = localMembers[rng.int(0, localMembers.length - 1)];

          if (bb.mode !== 'off' && bbScope !== 'global') {
            const considerBoardId = (id, bonus) => {
              if (localBoard.revoked.has(id)) return;
              const node = graph.byId.get(id);
              if (!node) return;
              if (node.depth < 2 && node.relevance !== 'bridge' && node.relevance !== 'core') return;
              const score = node.salience * 1.1 + node.depth * 0.45 + bonus;
              if (score > chosenScore) {
                chosenScore = score;
                chosenIdeaId = id;
              }
            };
            for (const id of localBoard.consensus.keys()) considerBoardId(id, 0.5);
            for (const id of localBoard.hypotheses.keys()) considerBoardId(id, 0.2);
          }

          if (!chosenIdeaId) {
            const sender = units[senderId];
            if (byzantineSet.has(senderId)) {
              chosenIdeaId = graph.falseGoalId;
            } else {
              for (const entry of sender.memory.values()) {
                if (entry.refuted || entry.belief < 0.45) continue;
                if (bb.mode !== 'off' && localBoard.revoked.has(entry.ideaId)) continue;
                const node = graph.byId.get(entry.ideaId);
                if (!node) continue;
                if (node.depth < 2 && node.relevance !== 'bridge' && node.relevance !== 'core') continue;
                const score = entry.salience * (0.5 + 0.5 * entry.belief) + node.depth * 0.35;
                if (score > chosenScore) {
                  chosenScore = score;
                  chosenIdeaId = entry.ideaId;
                }
              }
            }
          }

          if (!chosenIdeaId) continue;
          let remoteSquad = rng.int(0, numSquads - 2);
          if (remoteSquad >= s) remoteSquad += 1;
          const remoteMembers = squadGroups[remoteSquad];
          if (!remoteMembers || remoteMembers.length === 0) continue;
          const listenerId = remoteMembers[rng.int(0, remoteMembers.length - 1)];
          messagesSent += 1;

          if (byzantineSet.has(listenerId)) continue;
          let txScale = 1.0;
          let salDrop = 0.0;
          if (txNoise > 0 && rng.chance(txNoise)) {
            if (rng.chance(0.5)) continue;
            txScale = 0.4;
            salDrop = 0.25;
          }

          const node = graph.byId.get(chosenIdeaId);
          const listener = units[listenerId];
          const listenerBB = getUnitBB(listenerId);
          const trustWeight = (listener.trust.get(senderId) ?? 1.0) * txScale;

          if (events) {
            events.push({
              type: 'gossip',
              speakerId: senderId,
              ideaId: chosenIdeaId,
              targets: [listenerId],
            });
          }

          if (node && node.truth === false) {
            const hasDeepTrue = Array.from(listener.memory.values()).some((m) => {
              const mn = graph.byId.get(m.ideaId);
              return mn && mn.truth === true && mn.depth >= 2 && !m.refuted && m.belief >= 0.45;
            });
            const detectProb = clamp(
              config.abilities.detectFalseProb + (hasDeepTrue ? 0.22 : 0),
              0,
              0.95,
            );
            if (rng.chance(detectProb)) {
              insertOrUpdateMemory(
                listener,
                chosenIdeaId,
                { belief: 0.05, salience: 0.42, refuted: true, source: 'verify' },
                config.memoryCapacity,
                tick,
                graph,
              );
              listener.trust.set(senderId, clamp(trustWeight * 0.80, TRUST_MIN, TRUST_MAX));
              recordChallenge(listenerBB, chosenIdeaId, listenerId);
              if (config.interruptPolicy === 'immediate_interrupt') {
                emitChallenge(listener, chosenIdeaId, tick, events, true);
              } else {
                listener.pendingChallenge = chosenIdeaId;
              }
              continue;
            }
          } else if (node && node.truth === true) {
            if (rng.chance(config.abilities.falseRejectProb)) continue;
          }

          const existing = listener.memory.get(chosenIdeaId);
          if (existing && existing.refuted) continue;

          if (existing) {
            existing.belief = clamp(existing.belief + clamp(0.18 * trustWeight, 0.06, 0.36), 0, 1);
            existing.salience = Math.max(0.08, Math.min(1.0, existing.salience + 0.14 - salDrop));
            existing.lastUsedTick = tick;
          } else {
            const { evictedId } = insertOrUpdateMemory(
              listener,
              chosenIdeaId,
              {
                belief: clamp(0.42 + 0.20 * trustWeight, 0.32, 0.80),
                salience: Math.max(0.08, (node ? node.salience : 0.6) - salDrop),
                source: `gossip:${s}`,
              },
              config.memoryCapacity,
              tick,
              graph,
            );
            if (evictedId) totalEvictions += 1;
          }
          recordEndorsement(listenerBB, chosenIdeaId, listenerId);
        }
      }
    }

    // 5. Blackboard Update (supports global, local_squad, and hierarchical summary boards)
    if (bb.mode !== 'off') {
      const updateBoard = (board, unitFilter, thresh) => {
        if (board.mode === 'structured') {
          for (const ideaId of Array.from(board.consensus.keys())) {
            const endorsements = board.endorsements.get(ideaId)?.size ?? 0;
            const challenges = board.dissent.get(ideaId)?.size ?? 0;
            const net = endorsements - 1.5 * challenges;
            if (net < 1) {
              board.consensus.delete(ideaId);
              board.hypotheses.delete(ideaId);
              board.revoked.add(ideaId);
              revocations += 1;
              for (const unit of units) {
                if (unitFilter && !unitFilter(unit.id)) continue;
                if (byzantineSet.has(unit.id) && ideaId === graph.falseGoalId) continue;
                const e = unit.memory.get(ideaId);
                if (e) {
                  e.refuted = true;
                  e.belief = 0.05;
                }
              }
              if (events) {
                events.push({ type: 'bb_revoke', ideaId, endorsements, challenges });
              }
            } else {
              const c = board.consensus.get(ideaId);
              c.endorsements = endorsements;
              c.challenges = challenges;
            }
          }
        } else {
          for (const [ideaId, c] of board.consensus.entries()) {
            c.endorsements = board.endorsements.get(ideaId)?.size ?? c.endorsements;
          }
        }

        const consensusScore = (ideaId, endorsements, challenges) => {
          const node = graph.byId.get(ideaId);
          const depth = node ? node.depth : 1;
          const net = board.mode === 'structured' ? endorsements - 1.5 * challenges : endorsements;
          return net + depth * 0.6;
        };

        const candidates = [];
        for (const [ideaId, endorseSet] of board.endorsements.entries()) {
          if (board.revoked.has(ideaId) || board.consensus.has(ideaId)) continue;
          const endorsements = endorseSet.size;
          const challenges = board.mode === 'structured' ? (board.dissent.get(ideaId)?.size ?? 0) : 0;
          const net = endorsements - 1.5 * challenges;
          const qualifies =
            board.mode === 'consensus_only'
              ? endorsements >= thresh
              : endorsements >= thresh && net >= Math.min(2, thresh);
          if (qualifies) {
            candidates.push({
              ideaId,
              endorsements,
              challenges,
              score: consensusScore(ideaId, endorsements, challenges),
            });
          }
        }

        candidates.sort((a, b) => b.score - a.score);
        for (const cand of candidates) {
          if (board.consensus.size < bbConsensusCap) {
            board.consensus.set(cand.ideaId, {
              ideaId: cand.ideaId,
              tick,
              endorsements: cand.endorsements,
              challenges: cand.challenges,
            });
            board.hypotheses.delete(cand.ideaId);
            if (events) {
              events.push({
                type: 'bb_consensus',
                ideaId: cand.ideaId,
                endorsements: cand.endorsements,
                challenges: cand.challenges,
              });
            }
          } else {
            let weakestId = null;
            let weakestScore = Infinity;
            for (const [eId, entry] of board.consensus.entries()) {
              const es = consensusScore(eId, entry.endorsements, entry.challenges);
              if (es < weakestScore) {
                weakestScore = es;
                weakestId = eId;
              }
            }
            if (weakestId !== null && cand.score > weakestScore + 0.5) {
              board.consensus.delete(weakestId);
              board.consensus.set(cand.ideaId, {
                ideaId: cand.ideaId,
                tick,
                endorsements: cand.endorsements,
                challenges: cand.challenges,
              });
              board.hypotheses.delete(cand.ideaId);
              if (events) {
                events.push({
                  type: 'bb_consensus',
                  ideaId: cand.ideaId,
                  endorsements: cand.endorsements,
                  challenges: cand.challenges,
                });
              }
            }
          }
        }
      };

      if (bbScope === 'global') {
        updateBoard(bb, null, endorseThreshold);
      } else {
        const localThresh = Math.min(2, endorseThreshold);
        for (let s = 0; s < numSquads; s += 1) {
          updateBoard(squadBBs[s], (uid) => squadOfUnit[uid] === s, localThresh);
        }
        if (bbScope === 'hierarchical') {
          // Promote to top summary board only when >= 2 distinct squads agree; revoke if any squad revokes
          const minSquads = Math.min(2, numSquads);
          const squadConsensusCounts = new Map();
          const squadRevoked = new Set();
          for (let s = 0; s < numSquads; s += 1) {
            for (const id of squadBBs[s].consensus.keys()) {
              squadConsensusCounts.set(id, (squadConsensusCounts.get(id) ?? 0) + 1);
            }
            for (const id of squadBBs[s].revoked.values()) {
              squadRevoked.add(id);
            }
          }
          for (const id of Array.from(bb.consensus.keys())) {
            if (squadRevoked.has(id)) {
              bb.consensus.delete(id);
              bb.revoked.add(id);
            }
          }
          for (const [id, cnt] of squadConsensusCounts.entries()) {
            if (squadRevoked.has(id) || bb.revoked.has(id) || bb.consensus.has(id)) continue;
            if (cnt >= minSquads && bb.consensus.size < bbConsensusCap) {
              bb.consensus.set(id, { ideaId: id, tick, endorsements: cnt, challenges: 0 });
            }
          }
        }
      }
    }

    // 5b. Optional Thalamocortical Global Workspace (GWT) pulse refresh
    if (gwtCapacity && gwtInterval && tick % gwtInterval === 0) {
      const revokedAnywhere = new Set();
      const candidateCounts = new Map(); // id -> { squads, inConsensus }

      if (bb.mode !== 'off' && bbScope !== 'global') {
        for (let s = 0; s < numSquads; s += 1) {
          for (const id of squadBBs[s].revoked.values()) revokedAnywhere.add(id);
          const seenInSquad = new Set();
          for (const id of squadBBs[s].consensus.keys()) {
            seenInSquad.add(id);
            const cur = candidateCounts.get(id) || { squads: 0, inConsensus: 0 };
            cur.squads += 1;
            cur.inConsensus += 1;
            candidateCounts.set(id, cur);
          }
          for (const id of squadBBs[s].hypotheses.keys()) {
            if (seenInSquad.has(id)) continue;
            const cur = candidateCounts.get(id) || { squads: 0, inConsensus: 0 };
            cur.squads += 1;
            candidateCounts.set(id, cur);
          }
        }
      } else {
        for (let s = 0; s < numSquads; s += 1) {
          const believers = new Map();
          const refuters = new Map();
          for (const uid of squadGroups[s]) {
            for (const [id, entry] of units[uid].memory.entries()) {
              if (entry.refuted) {
                refuters.set(id, (refuters.get(id) ?? 0) + 1);
              } else if (entry.belief >= 0.5) {
                believers.set(id, (believers.get(id) ?? 0) + 1);
              }
            }
          }
          for (const [id, rc] of refuters.entries()) {
            if (rc >= 2) revokedAnywhere.add(id);
          }
          for (const [id, bc] of believers.entries()) {
            if (bc >= 2) {
              const cur = candidateCounts.get(id) || { squads: 0, inConsensus: 0 };
              cur.squads += 1;
              if (bc >= 3) cur.inConsensus += 1;
              candidateCounts.set(id, cur);
            }
          }
        }
      }

      const ranked = [];
      for (const [id, stats] of candidateCounts.entries()) {
        if (revokedAnywhere.has(id)) continue;
        const node = graph.byId.get(id);
        if (!node) continue;
        const score =
          node.depth * 1.1 +
          node.salience * 0.8 +
          stats.squads * 1.2 +
          stats.inConsensus * 0.6;
        ranked.push({ id, score });
      }
      ranked.sort((a, b) => b.score - a.score);
      gwtPulse = ranked.slice(0, gwtCapacity).map((item) => item.id);
      if (gwtPulse.length > 0) {
        // Physically charge 1 relay message per broadcast slot per squad
        messagesSent += gwtPulse.length * numSquads;
      }
    }

    recordMaxMem();

    // 6. Metrics Snapshot
    const goalBelievers = countActiveBelievers(units, graph.goalId, 0.5, bb.revoked);
    if (goalDiscoveredTick === null && goalBelievers >= 1) {
      goalDiscoveredTick = tick;
    }
    if (
      goalConsensusTick === null &&
      (goalBelievers >= quorum || (bb.consensus.has(graph.goalId) && !bb.revoked.has(graph.goalId)))
    ) {
      goalConsensusTick = tick;
    }

    if (shifted && shiftRecoveredTick === null) {
      const v2Believers = countActiveBelievers(units, activeGoalId, 0.5, bb.revoked);
      if (v2Believers >= quorum || (bb.consensus.has(activeGoalId) && !bb.revoked.has(activeGoalId))) {
        shiftRecoveredTick = tick;
      }
    }

    let falseBelievers = 0;
    let falseOnConsensus = false;
    let anyFalseRevoked = false;
    for (const fid of falseGoalIds) {
      const fb = countActiveBelievers(units, fid, 0.5, bb.revoked);
      if (fb > falseBelievers) falseBelievers = fb;
      if (bb.consensus.has(fid) && !bb.revoked.has(fid)) falseOnConsensus = true;
      if (bb.revoked.has(fid)) anyFalseRevoked = true;
    }
    if (!falseConsensusReached && (falseBelievers >= quorum || falseOnConsensus)) {
      falseConsensusReached = true;
      falseConsensusTick = tick;
    } else if (
      falseConsensusReached &&
      !falseConsensusClearedAfter &&
      (anyFalseRevoked ||
        (!falseOnConsensus && falseBelievers < Math.max(2, quorum - 1)))
    ) {
      falseConsensusClearedAfter = true;
    }

    if (goalConsensusTick === null) {
      const represented = new Set();
      for (const unit of units) {
        for (const [ideaId, entry] of unit.memory.entries()) {
          if (entry.refuted || entry.belief < 0.35) continue;
          const node = graph.byId.get(ideaId);
          if (node && graph.coreBranches.includes(node.branch)) {
            represented.add(node.branch);
          }
        }
      }
      diversitySum += represented.size;
      diversityTicks += 1;
    }

    // Track window activity & strictly label-free epistemic observables
    winChallenges += challengesSent - prevChallenges;
    winDiscoveries += discoveries - prevDiscoveries;
    const snapCounts = new Map();
    const snapActive = new Set();
    for (const unit of units) {
      for (const [ideaId, entry] of unit.memory.entries()) {
        if (entry.refuted || bb.revoked.has(ideaId) || entry.belief < 0.5) continue;
        snapActive.add(ideaId);
        snapCounts.set(ideaId, (snapCounts.get(ideaId) ?? 0) + 1);
      }
    }
    if (firstConsensusTick === null) {
      for (const c of snapCounts.values()) {
        if (c >= quorum) {
          firstConsensusTick = tick;
          break;
        }
      }
      if (firstConsensusTick === null && bb.consensus.size > 0) {
        firstConsensusTick = tick;
      }
    }
    if (tick <= Math.floor(config.ticks / 2)) {
      earlyDivSum += snapActive.size;
      earlyDivTicks += 1;
    }

    if (trace) {
      trace.push(serializeSnapshot(tick, discussing, units, bb, graph, events));
    }
  }

  // Final trust & leadership metrics
  const incoming = meanIncomingTrust(units);
  let emergentLeaderId = 0;
  for (let i = 1; i < incoming.length; i += 1) {
    if (incoming[i] > incoming[emergentLeaderId]) emergentLeaderId = i;
  }

  const falseConsensusActiveAtEnd = falseGoalIds.some(
    (fid) =>
      countActiveBelievers(units, fid, 0.5, bb.revoked) >= quorum ||
      (bb.consensus.has(fid) && !bb.revoked.has(fid)),
  );
  const falseConsensusCorrected =
    falseConsensusReached && !falseConsensusActiveAtEnd;

  // Compute strictly label-free epistemic end-of-episode metrics
  const endIdeaCounts = new Map();
  for (const unit of units) {
    for (const [ideaId, entry] of unit.memory.entries()) {
      if (entry.refuted || bb.revoked.has(ideaId) || entry.belief < 0.5) continue;
      endIdeaCounts.set(ideaId, (endIdeaCounts.get(ideaId) ?? 0) + 1);
    }
  }
  let finalTopConsensusShare = 0;
  for (const c of endIdeaCounts.values()) {
    const sh = c / network.unitCount;
    if (sh > finalTopConsensusShare) finalTopConsensusShare = sh;
  }
  const consensusIdeaIds = new Set();
  for (const id of bb.consensus.keys()) {
    if (!bb.revoked.has(id)) consensusIdeaIds.add(id);
  }
  for (const [id, c] of endIdeaCounts.entries()) {
    if (c >= quorum) consensusIdeaIds.add(id);
  }
  let finalConsensusRootBreadth = 0;
  let finalConsensusDepth = 0;
  for (const id of consensusIdeaIds) {
    const rb = rootPremiseCounts.get(id) ?? 1;
    const node = graph.byId.get(id);
    const d = node ? node.depth : 1;
    if (rb > finalConsensusRootBreadth || (rb === finalConsensusRootBreadth && d > finalConsensusDepth)) {
      finalConsensusRootBreadth = rb;
      finalConsensusDepth = d;
    }
  }
  const epistemic = {
    finalTopConsensusShare: Number(finalTopConsensusShare.toFixed(3)),
    finalConsensusRootBreadth,
    finalConsensusDepth,
    firstConsensusTick,
    earlyDiversity: earlyDivTicks > 0 ? Number((earlyDivSum / earlyDivTicks).toFixed(3)) : 0,
    hadDissentAndSurvived:
      (challengesSent > 0 || revocations > 0) && finalConsensusRootBreadth >= 2,
  };

  const avgPhase = (p) =>
    p.n > 0
      ? {
          density: Number((p.density / p.n).toFixed(3)),
          intraWeight: Number((p.intra / p.n).toFixed(3)),
          bridgeWeight: Number((p.bridge / p.n).toFixed(3)),
          globalProb: Number((p.global / p.n).toFixed(3)),
          talkRate: Number((p.talk / p.n).toFixed(3)),
        }
      : null;

  const metrics = {
    goalDiscovered: goalDiscoveredTick !== null,
    goalDiscoveredTick,
    goalReached: goalConsensusTick !== null,
    goalConsensusTick,
    falseConsensusReached,
    falseConsensusTick,
    falseConsensusActiveAtEnd,
    falseConsensusCorrected,
    avgBranchDiversity:
      diversityTicks > 0 ? Number((diversitySum / diversityTicks).toFixed(3)) : 0,
    trustGini: Number(computeGini(incoming).toFixed(3)),
    emergentLeaderId,
    emergentLeaderTrust: Number(incoming[emergentLeaderId].toFixed(3)),
    messagesSent,
    challengesSent,
    revocations,
    discoveries,
    totalEvictions,
    maxMemorySize: maxMemoryObserved.value,
    epistemic,
    ...(hasShiftGoal
      ? {
          shiftRecovered: shiftRecoveredTick !== null,
          shiftRecoveryTicks:
            shiftRecoveredTick !== null ? shiftRecoveredTick - config.paradigmShiftTick : null,
        }
      : {}),
    ...(isDynamic
      ? {
          dynamicTrajectory: {
            early: avgPhase(phaseAcc.early),
            mid: avgPhase(phaseAcc.mid),
            late: avgPhase(phaseAcc.late),
          },
        }
      : {}),
  };

  return {
    config,
    graph,
    network,
    metrics,
    finalState: serializeSnapshot(
      config.ticks,
      isDiscussTick(config.ticks, config),
      units,
      bb,
      graph,
      [],
    ),
    trace,
  };
}
