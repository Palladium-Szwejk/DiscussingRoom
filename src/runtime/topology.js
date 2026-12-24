/**
 * DynamicTopology: Sparse directed self-organizing peer graph for
 * role-free multi-agent evolution (default: 7 equal `fast` peers).
 *
 * Empirically grounded in DiscussingRoom Exp 1, 5, 15, 16, 20, 21:
 *   - Sparse ring + chord bridges outperform dense all-to-all (fewer false consensuses).
 *   - Edges strengthen on verified marginal gain and decay/prune on noise.
 *   - Nodes can be dynamically upgraded (fast -> mid -> strong), downgraded,
 *     spawned (up to maxNodes), or retired (down to minNodes).
 */

const DEFAULT_TIER_LADDER = ['fast', 'mid', 'strong'];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class DynamicTopology {
  constructor({
    initialNodes = 7,
    minNodes = 2,
    maxNodes = 12,
    initialTier = 'fast',
    tierLadder = DEFAULT_TIER_LADDER,
    providerFamilies = ['default'],
    maxUpgrades = 2,
  } = {}) {
    this.tierLadder =
      Array.isArray(tierLadder) && tierLadder.length >= 2
        ? tierLadder.map(String)
        : [...DEFAULT_TIER_LADDER];
    this.minNodes = Math.max(1, Math.floor(Number(minNodes) || 2));
    this.maxNodes = Math.max(this.minNodes, Math.floor(Number(maxNodes) || 12));
    const n0 = clamp(Math.floor(Number(initialNodes) || 7), this.minNodes, this.maxNodes);
    this.initialTier = this.tierLadder.includes(initialTier) ? initialTier : this.tierLadder[0];
    this.providerFamilies =
      Array.isArray(providerFamilies) && providerFamilies.length > 0
        ? providerFamilies.map(String)
        : ['default'];
    this.maxUpgrades = Math.max(0, Math.floor(Number(maxUpgrades) || 2));
    this.upgradesUsed = 0;

    this.nodes = new Map(); // id -> node
    this.edges = new Map(); // `${from}->${to}` -> { from, to, weight, lastRound }
    this.events = [];
    this._seq = 0;

    const ids = [];
    for (let i = 0; i < n0; i += 1) {
      const id = this._createNode({
        tier: this.initialTier,
        providerFamily: this.providerFamilies[i % this.providerFamilies.length],
        round: 0,
        logEvent: false,
      }).id;
      ids.push(id);
    }

    // Sparse directed ring + chord skip-2 bridge (out-degree = 2, NOT all-to-all)
    for (let i = 0; i < ids.length; i += 1) {
      const from = ids[i];
      const next1 = ids[(i + 1) % ids.length];
      if (next1 !== from) {
        this._setEdge(from, next1, 0.7, 0);
      }
      if (ids.length >= 4) {
        const next2 = ids[(i + 2) % ids.length];
        if (next2 !== from && next2 !== next1) {
          this._setEdge(from, next2, 0.45, 0);
        }
      }
    }
  }

  _createNode({ tier = 'fast', providerFamily = 'default', round = 0, logEvent = true } = {}) {
    const id = `node_${++this._seq}`;
    const node = {
      id,
      tier: this.tierLadder.includes(tier) ? tier : this.initialTier,
      providerFamily: String(providerFamily || 'default'),
      familyHistory: [String(providerFamily || 'default')],
      lastModel: null,
      active: true,
      credit: 0.5,
      lastGain: 0,
      streakLow: 0,
      artifactCount: 0,
      revokedCount: 0,
      bestScore: 0,
      bornRound: round,
      retiredRound: null,
      retiredReason: null,
    };
    this.nodes.set(id, node);
    if (logEvent) {
      this.events.push({
        type: 'spawn',
        nodeId: id,
        tier: node.tier,
        providerFamily: node.providerFamily,
        round,
      });
    }
    return node;
  }

  _edgeKey(fromId, toId) {
    return `${fromId}->${toId}`;
  }

  _setEdge(fromId, toId, weight, round = 0) {
    if (fromId === toId) return;
    const key = this._edgeKey(fromId, toId);
    this.edges.set(key, {
      from: fromId,
      to: toId,
      weight: Number(clamp(weight, 0.05, 2.0).toFixed(4)),
      lastRound: round,
    });
  }

  getNode(id) {
    return this.nodes.get(String(id)) || null;
  }

  getActiveNodes() {
    return [...this.nodes.values()].filter((n) => n.active);
  }

  getIncomingNeighbors(nodeId, limit = 3) {
    const target = String(nodeId);
    const activeIds = new Set(this.getActiveNodes().map((n) => n.id));
    const list = [];
    for (const edge of this.edges.values()) {
      if (edge.to === target && activeIds.has(edge.from)) {
        list.push({ id: edge.from, weight: edge.weight, node: this.nodes.get(edge.from) });
      }
    }
    list.sort((a, b) => b.weight - a.weight);
    return list.slice(0, Math.max(0, limit));
  }

  recordNodeCredit(nodeId, score, { roundMean = 0.5, revoked = false, round = 0 } = {}) {
    const node = this.nodes.get(String(nodeId));
    if (!node) return null;
    const s = Number.isFinite(Number(score)) ? Number(score) : 0;
    const gain = s - roundMean;
    node.artifactCount += 1;
    node.lastGain = Number(gain.toFixed(4));
    node.bestScore = Math.max(node.bestScore, s);
    if (revoked) {
      node.revokedCount += 1;
      node.credit = Number(clamp(node.credit * 0.65, 0, 1).toFixed(4));
      node.streakLow += 1;
    } else {
      const normalizedCredit = clamp(s, 0, 1);
      node.credit = Number(clamp(node.credit * 0.45 + normalizedCredit * 0.55, 0, 1).toFixed(4));
      if (gain < -0.04) {
        node.streakLow += 1;
      } else {
        node.streakLow = 0;
      }
    }
    node.lastActiveRound = round;
    return node;
  }

  strengthenEdge(fromId, toId, delta = 0.25, round = 0) {
    const a = this.nodes.get(String(fromId));
    const b = this.nodes.get(String(toId));
    if (!a || !b || !a.active || !b.active || fromId === toId) return null;
    const key = this._edgeKey(fromId, toId);
    const cur = this.edges.get(key);
    const nextW = cur ? cur.weight + delta : 0.45 + Math.max(0, delta);
    this._setEdge(fromId, toId, nextW, round);
    return this.edges.get(key);
  }

  rewireBridge(fromId, toId, weight = 0.65, round = 0) {
    const a = this.nodes.get(String(fromId));
    const b = this.nodes.get(String(toId));
    if (!a || !b || !a.active || !b.active || fromId === toId) return { ok: false };
    const key = this._edgeKey(fromId, toId);
    const existed = this.edges.has(key);
    this._setEdge(fromId, toId, existed ? Math.max(this.edges.get(key).weight, weight) : weight, round);
    this.events.push({ type: 'rewire_bridge', from: fromId, to: toId, weight, round });
    return { ok: true, edge: this.edges.get(key), existed };
  }

  decayAndPruneEdges({ decay = 0.9, minWeight = 0.18, round = 0 } = {}) {
    let pruned = 0;
    const incomingCount = new Map();
    for (const e of this.edges.values()) {
      incomingCount.set(e.to, (incomingCount.get(e.to) || 0) + 1);
    }

    for (const [key, e] of [...this.edges.entries()]) {
      const nextW = Number((e.weight * decay).toFixed(4));
      if (nextW < minWeight && (incomingCount.get(e.to) || 0) > 1) {
        this.edges.delete(key);
        incomingCount.set(e.to, (incomingCount.get(e.to) || 1) - 1);
        pruned += 1;
      } else {
        e.weight = Math.max(minWeight, nextW);
      }
    }
    if (pruned > 0) {
      this.events.push({ type: 'prune_edges', count: pruned, round });
    }
    return pruned;
  }

  upgradeNode(nodeId, round = 0) {
    const node = this.nodes.get(String(nodeId));
    if (!node || !node.active) return { ok: false, reason: 'Node inactive or not found.' };
    if (this.upgradesUsed >= this.maxUpgrades) {
      return { ok: false, reason: `Upgrade cap reached (${this.maxUpgrades}).` };
    }
    const idx = this.tierLadder.indexOf(node.tier);
    if (idx < 0 || idx >= this.tierLadder.length - 1) {
      return { ok: false, reason: `Node ${node.id} already at highest tier (${node.tier}).` };
    }
    const fromTier = node.tier;
    node.tier = this.tierLadder[idx + 1];
    this.upgradesUsed += 1;
    this.events.push({ type: 'upgrade', nodeId: node.id, fromTier, toTier: node.tier, round });
    return { ok: true, node, fromTier, toTier: node.tier };
  }

  downgradeNode(nodeId, round = 0) {
    const node = this.nodes.get(String(nodeId));
    if (!node || !node.active) return { ok: false, reason: 'Node inactive or not found.' };
    const idx = this.tierLadder.indexOf(node.tier);
    if (idx <= 0) {
      return { ok: false, reason: `Node ${node.id} already at lowest tier (${node.tier}).` };
    }
    const fromTier = node.tier;
    node.tier = this.tierLadder[idx - 1];
    this.events.push({ type: 'downgrade', nodeId: node.id, fromTier, toTier: node.tier, round });
    return { ok: true, node, fromTier, toTier: node.tier };
  }

  /**
   * Switches an active peer node to a different agent/model family (e.g. codex -> claude or gemini).
   */
  switchNodeFamily(nodeId, targetFamily, round = 0) {
    const node = this.nodes.get(String(nodeId));
    if (!node || !node.active) return { ok: false, reason: 'Node inactive or not found.' };
    const target = String(targetFamily || '').trim();
    if (!target || target === node.providerFamily) {
      return { ok: false, reason: `Node ${node.id} is already on family ${node.providerFamily}.` };
    }
    const fromFamily = node.providerFamily;
    node.providerFamily = target;
    node.familyHistory = Array.isArray(node.familyHistory) ? [...node.familyHistory, target] : [fromFamily, target];
    this.events.push({ type: 'switch_family', nodeId: node.id, fromFamily, toFamily: target, round });
    return { ok: true, node, fromFamily, toFamily: target };
  }

  spawnNode({ tier = 'fast', providerFamily = null, connectTo = [], round = 0 } = {}) {
    const active = this.getActiveNodes();
    if (active.length >= this.maxNodes) {
      return { ok: false, reason: `Node cap reached (${this.maxNodes}).` };
    }
    let family = providerFamily;
    if (!family) {
      // Prefer underrepresented provider family for cognitive diversity
      const counts = new Map(this.providerFamilies.map((f) => [f, 0]));
      for (const n of active) {
        counts.set(n.providerFamily, (counts.get(n.providerFamily) || 0) + 1);
      }
      family = [...counts.entries()].sort((a, b) => a[1] - b[1])[0][0];
    }

    const node = this._createNode({ tier, providerFamily: family, round, logEvent: true });
    const targets = connectTo.length > 0
      ? connectTo
      : [...active].sort((a, b) => b.credit - a.credit).slice(0, 2).map((n) => n.id);

    for (const tid of targets) {
      this._setEdge(tid, node.id, 0.55, round);
      this._setEdge(node.id, tid, 0.45, round);
    }
    return { ok: true, node };
  }

  retireNode(nodeId, reason = 'low marginal credit', round = 0) {
    const active = this.getActiveNodes();
    if (active.length <= this.minNodes) {
      return { ok: false, reason: `Minimum node count reached (${this.minNodes}).` };
    }
    const node = this.nodes.get(String(nodeId));
    if (!node || !node.active) {
      return { ok: false, reason: 'Node inactive or not found.' };
    }
    node.active = false;
    node.retiredRound = round;
    node.retiredReason = String(reason || 'low marginal credit');

    for (const [key, e] of [...this.edges.entries()]) {
      if (e.from === node.id || e.to === node.id) {
        this.edges.delete(key);
      }
    }
    this.events.push({ type: 'retire', nodeId: node.id, reason: node.retiredReason, round });
    return { ok: true, node };
  }

  metrics() {
    const active = this.getActiveNodes();
    const retiredCount = [...this.nodes.values()].filter((n) => !n.active).length;
    const maxPossibleEdges = active.length > 1 ? active.length * (active.length - 1) : 1;
    const edgeCount = this.edges.size;
    const tierDistribution = Object.fromEntries(this.tierLadder.map((t) => [t, 0]));
    const familyDistribution = {};
    let creditSum = 0;
    for (const n of active) {
      tierDistribution[n.tier] = (tierDistribution[n.tier] || 0) + 1;
      familyDistribution[n.providerFamily] = (familyDistribution[n.providerFamily] || 0) + 1;
      creditSum += n.credit;
    }
    return {
      activeCount: active.length,
      retiredCount,
      edgeCount,
      density: Number((edgeCount / maxPossibleEdges).toFixed(4)),
      tierDistribution,
      familyDistribution,
      upgradesUsed: this.upgradesUsed,
      maxUpgrades: this.maxUpgrades,
      avgCredit: active.length > 0 ? Number((creditSum / active.length).toFixed(4)) : 0,
    };
  }

  toJSON() {
    return {
      metrics: this.metrics(),
      nodes: [...this.nodes.values()],
      edges: [...this.edges.values()],
      events: [...this.events],
    };
  }
}
