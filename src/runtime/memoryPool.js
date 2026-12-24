/**
 * Unified Multi-Tier SharedMemoryPool for DiscussingRoom Runtime v0.2:
 *
 *   - L1 (Working Memory): per-task RevocableBlackboardV2 (ephemeral, zero disk bloat)
 *   - L2 (Domain Memory, `tier: 'domain'`): task-kind-scoped lessons & anti-patterns
 *     (capped per domain so unrelated tasks never pollute each other)
 *   - L3 (Universal Meta-Memory, `tier: 'universal'`): cross-task principles
 *     automatically promoted from L2 during metabolism when validated across >=2 domains
 *     or repeated >=3 times with high importance, paired with size-/model-invariant RL
 *     policies (`poolPolicyState` + `peerPolicyState`).
 *
 * Also provides:
 *   - Unified default path anchored to `<DiscussingRoomRoot>/.discussing-room/memory.json`
 *     (never drifts with `process.cwd()`).
 *   - Prioritized RL transition retention (70% high-signal/human-credited + 30% recent).
 *   - Lossless `mergeFrom(sourcePathOrObject)` for importing older project-local memories.
 *   - Guardrail: NEVER allows reading/writing inside the historical `logs/` directory.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNotInLogsDir } from './task.js';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(MODULE_DIR, '..', '..');

/**
 * Returns the single unified default memory pool path anchored to the
 * DiscussingRoom repository root (or `DISCUSSING_ROOM_MEMORY_PATH` env override),
 * independent of whatever project folder Codex / Antigravity / T3 Code is opened in.
 */
export function getDefaultMemoryPath() {
  const envOverride = process.env.DISCUSSING_ROOM_MEMORY_PATH;
  if (envOverride && String(envOverride).trim()) {
    const p = path.resolve(String(envOverride).trim());
    assertNotInLogsDir(p, REPO_ROOT);
    return p;
  }
  return path.join(REPO_ROOT, '.discussing-room', 'memory.json');
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function inferTaskKind(signatureKey, explicitKind = null) {
  if (explicitKind && String(explicitKind).trim()) return String(explicitKind).trim();
  const s = String(signatureKey || 'global');
  if (s === 'global') return 'global';
  const pipe = s.indexOf('|');
  return pipe > 0 ? s.slice(0, pipe) : s;
}

function normalizeNoteTier(note) {
  if (note.tier === 'universal' || note.tier === 'domain') return note.tier;
  return note.signatureKey === 'global' ? 'universal' : 'domain';
}

function normalizeSummaryText(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export class SharedMemoryPool {
  constructor({
    storagePath = null,
    maxEntries = 200,
    importanceThreshold = 0.65,
    maxPublicNotes = 60,
    maxUniversalNotes = 20,
    maxDomainNotesPerKind = 16,
    maxReplayEpisodes = 80,
    maxTransitions = 300,
  } = {}) {
    if (storagePath) {
      assertNotInLogsDir(storagePath);
    }
    this.storagePath = storagePath ? String(storagePath) : null;
    this.maxEntries = Math.max(10, Number(maxEntries) || 200);
    this.importanceThreshold = Math.min(1, Math.max(0, Number(importanceThreshold ?? 0.65)));
    this.maxPublicNotes = Math.max(10, Math.floor(Number(maxPublicNotes) || 60));
    this.maxUniversalNotes = Math.max(5, Math.floor(Number(maxUniversalNotes) || 20));
    this.maxDomainNotesPerKind = Math.max(4, Math.floor(Number(maxDomainNotesPerKind) || 16));
    this.maxReplayEpisodes = Math.max(10, Math.floor(Number(maxReplayEpisodes) || 80));
    this.maxTransitions = Math.max(4, Math.floor(Number(maxTransitions) || 300));
    this.taskPriors = {};
    this.policyState = null;
    this.poolPolicyState = null;
    this.peerPolicyState = null;
    this.modelStats = {};
    this.replayBuffer = [];
    this.transitionBuffer = [];
    this.retiredModels = {};
    this.publicNotes = [];
    this.episodeCount = 0;
  }

  /**
   * Queries multi-tier priors for a task signature:
   *   - Always pulls active L3 `universal` principles (cross-task transfer).
   *   - Pulls L2 `domain` notes ONLY matching the task's signature/kind (zero pollution).
   */
  queryPriors(signature) {
    const key = signature?.key || 'custom';
    const kind = signature?.kind || 'custom';
    const exact = this.taskPriors[key] || null;

    const universalNotes = this.publicNotes.filter(
      (n) => n.status !== 'revoked' && normalizeNoteTier(n) === 'universal',
    );
    const universalHeuristics = universalNotes
      .filter((n) => n.kind === 'heuristic' || n.kind === 'lesson')
      .sort((a, b) => (b.importance ?? b.score ?? 0) - (a.importance ?? a.score ?? 0))
      .slice(0, 4)
      .map((n) => n.summary);
    const universalAnti = universalNotes
      .filter((n) => n.kind === 'anti_pattern')
      .map((n) => n.summary)
      .slice(0, 4);

    if (exact) {
      const novelty = Number((1 / (1 + exact.visits)).toFixed(4));
      const domainNotes = this.publicNotes.filter(
        (n) =>
          n.status !== 'revoked' &&
          normalizeNoteTier(n) === 'domain' &&
          (n.signatureKey === key || n.taskKind === kind || n.signatureKey.startsWith(`${kind}|`)),
      );
      const domainHeuristics = domainNotes
        .filter((n) => n.kind === 'heuristic' || n.kind === 'lesson')
        .sort((a, b) => (b.importance ?? b.score ?? 0) - (a.importance ?? a.score ?? 0))
        .slice(0, 4)
        .map((n) => n.summary);
      const antiPatterns = [
        ...new Set([
          ...(exact.commonAntiPatterns || []),
          ...universalAnti,
          ...domainNotes.filter((n) => n.kind === 'anti_pattern').map((n) => n.summary),
        ]),
      ].slice(0, 6);

      return {
        novelty,
        matchedLevel: 'exact',
        matchedPrior: clone(exact),
        suggestedInitialMode: exact.bestInitialAction || 'parallel_sharded',
        antiPatterns,
        universalHeuristics,
        domainHeuristics,
        relevantHeuristics: [...new Set([...universalHeuristics, ...domainHeuristics])].slice(0, 6),
      };
    }

    // Fallback to kind-level aggregate if exact signature is unseen
    const sameKindPriors = Object.entries(this.taskPriors)
      .filter(([k]) => k.startsWith(`${kind}|`))
      .map(([, v]) => v);

    if (sameKindPriors.length > 0) {
      const totalVisits = sameKindPriors.reduce((acc, p) => acc + p.visits, 0);
      const bestActionVotes = new Map();
      const antiSet = new Set(universalAnti);
      for (const p of sameKindPriors) {
        if (p.bestInitialAction) {
          bestActionVotes.set(
            p.bestInitialAction,
            (bestActionVotes.get(p.bestInitialAction) || 0) + p.visits,
          );
        }
        for (const a of p.commonAntiPatterns || []) antiSet.add(a);
      }
      let topAction = 'minimal_probe';
      let topVotes = 0;
      for (const [act, votes] of bestActionVotes.entries()) {
        if (votes > topVotes) {
          topAction = act;
          topVotes = votes;
        }
      }
      const domainHeuristics = this.publicNotes
        .filter(
          (n) =>
            n.status !== 'revoked' &&
            normalizeNoteTier(n) === 'domain' &&
            (n.kind === 'heuristic' || n.kind === 'lesson') &&
            (n.taskKind === kind || n.signatureKey.startsWith(`${kind}|`)),
        )
        .sort((a, b) => (b.importance ?? b.score ?? 0) - (a.importance ?? a.score ?? 0))
        .slice(0, 4)
        .map((n) => n.summary);

      return {
        novelty: Number(Math.max(0.45, 0.75 / (1 + totalVisits * 0.2)).toFixed(4)),
        matchedLevel: 'kind',
        matchedPrior: {
          visits: totalVisits,
          bestInitialAction: topAction,
        },
        suggestedInitialMode: 'probe_tentative',
        antiPatterns: [...antiSet].slice(0, 6),
        universalHeuristics,
        domainHeuristics,
        relevantHeuristics: [...new Set([...universalHeuristics, ...domainHeuristics])].slice(0, 6),
      };
    }

    return {
      novelty: 1.0,
      matchedLevel: 'none',
      matchedPrior: null,
      suggestedInitialMode: 'probe_tentative',
      antiPatterns: universalAnti,
      universalHeuristics,
      domainHeuristics: [],
      relevantHeuristics: universalHeuristics,
    };
  }

  /**
   * Selectively adds a curated memory note (L2 `domain` or L3 `universal`).
   * Skips low-importance notes unless `force: true`.
   */
  addMemory({
    id = null,
    signatureKey = 'global',
    taskKind = null,
    tier = null,
    kind = 'lesson',
    summary,
    importance = 0.8,
    score = null,
    force = false,
  } = {}) {
    const clean = String(summary || '').trim().slice(0, 320);
    if (!clean) {
      return { accepted: false, note: null, reason: 'Memory summary cannot be empty.' };
    }
    const imp = Math.min(1, Math.max(0, Number.isFinite(Number(importance)) ? Number(importance) : 0.8));
    if (!force && imp < this.importanceThreshold) {
      return {
        accepted: false,
        note: null,
        reason: `Skipped low-importance memory (${imp.toFixed(2)} < ${this.importanceThreshold.toFixed(2)}).`,
      };
    }
    const validKind = kind === 'heuristic' || kind === 'anti_pattern' ? kind : 'lesson';
    const sig = String(signatureKey || 'global');
    const resolvedTier =
      tier === 'universal' || tier === 'domain'
        ? tier
        : sig === 'global'
          ? 'universal'
          : 'domain';
    const resolvedTaskKind = inferTaskKind(sig, taskKind);
    const numericScore = score !== null && Number.isFinite(Number(score)) ? Number(score) : imp;

    const existing = this.publicNotes.find(
      (n) =>
        (id && n.id === String(id)) ||
        (n.signatureKey === sig && n.kind === validKind && normalizeSummaryText(n.summary) === normalizeSummaryText(clean)),
    );
    const now = new Date().toISOString();
    if (existing) {
      existing.hits = (existing.hits || 1) + 1;
      existing.importance = Number(Math.max(existing.importance ?? imp, imp).toFixed(4));
      existing.score = Number((((existing.score * (existing.hits - 1)) + numericScore) / existing.hits).toFixed(4));
      existing.tier = resolvedTier === 'universal' ? 'universal' : normalizeNoteTier(existing);
      existing.status = 'active';
      delete existing.revokedReason;
      existing.lastUpdated = now;
      return { accepted: true, note: clone(existing), deduplicated: true };
    }

    const note = {
      id: id ? String(id) : `mem_${Date.now()}_${this.publicNotes.length + 1}`,
      signatureKey: sig,
      taskKind: resolvedTaskKind,
      tier: resolvedTier,
      kind: validKind,
      summary: clean,
      importance: Number(imp.toFixed(4)),
      hits: 1,
      score: Number(numericScore.toFixed(4)),
      status: 'active',
      createdAt: now,
      lastUpdated: now,
    };
    this.publicNotes.push(note);
    this._prune();
    return { accepted: true, note: clone(note), deduplicated: false };
  }

  /**
   * Edits an existing memory note by ID.
   */
  updateMemory(id, patch = {}) {
    const key = String(id || '');
    const note = this.publicNotes.find((n) => n.id === key);
    if (!note) {
      return { ok: false, note: null, reason: `Memory note not found: ${key}` };
    }
    if (patch.summary !== undefined) {
      const clean = String(patch.summary || '').trim().slice(0, 320);
      if (!clean) return { ok: false, note: null, reason: 'Updated summary cannot be empty.' };
      note.summary = clean;
    }
    if (patch.importance !== undefined && Number.isFinite(Number(patch.importance))) {
      note.importance = Number(Math.min(1, Math.max(0, Number(patch.importance))).toFixed(4));
    }
    if (patch.kind === 'heuristic' || patch.kind === 'anti_pattern' || patch.kind === 'lesson') {
      note.kind = patch.kind;
    }
    if (patch.tier === 'universal' || patch.tier === 'domain') {
      note.tier = patch.tier;
    }
    if (patch.signatureKey !== undefined && String(patch.signatureKey).trim()) {
      note.signatureKey = String(patch.signatureKey).trim();
      note.taskKind = inferTaskKind(note.signatureKey, patch.taskKind);
    }
    if (patch.status === 'active') {
      note.status = 'active';
      delete note.revokedReason;
    }
    note.lastUpdated = new Date().toISOString();
    return { ok: true, note: clone(note) };
  }

  /**
   * Permanently deletes a memory note by ID.
   */
  deleteMemory(id) {
    const key = String(id || '');
    const idx = this.publicNotes.findIndex((n) => n.id === key);
    if (idx === -1) {
      return { ok: false, deletedId: null, reason: `Memory note not found: ${key}` };
    }
    this.publicNotes.splice(idx, 1);
    return { ok: true, deletedId: key };
  }

  /**
   * Marks a memory note as revoked so it stops being injected as active advice.
   */
  revokeMemory(id, reason = 'manually revoked') {
    const key = String(id || '');
    const note = this.publicNotes.find((n) => n.id === key);
    if (!note) {
      return { ok: false, note: null, reason: `Memory note not found: ${key}` };
    }
    note.status = 'revoked';
    note.revokedReason = String(reason || 'manually revoked').slice(0, 200);
    note.lastUpdated = new Date().toISOString();
    return { ok: true, note: clone(note) };
  }

  /**
   * Lists curated public memory notes sorted by tier (universal first) then importance.
   */
  listMemories({ kind = null, tier = null, signatureKey = null, includeRevoked = false } = {}) {
    return this.publicNotes
      .filter((n) => {
        if (!includeRevoked && n.status === 'revoked') return false;
        if (kind && n.kind !== kind) return false;
        if (tier && normalizeNoteTier(n) !== tier) return false;
        if (signatureKey && n.signatureKey !== signatureKey) return false;
        return true;
      })
      .sort((a, b) => {
        const at = normalizeNoteTier(a) === 'universal' ? 1 : 0;
        const bt = normalizeNoteTier(b) === 'universal' ? 1 : 0;
        if (at !== bt) return bt - at;
        return (b.importance ?? b.score ?? 0) - (a.importance ?? a.score ?? 0);
      })
      .map((n) => clone({ ...n, tier: normalizeNoteTier(n), taskKind: inferTaskKind(n.signatureKey, n.taskKind) }));
  }

  /**
   * Records a completed episode into the public memory pool.
   * Only high-importance lessons & anti-patterns are promoted to `publicNotes` (L2 domain).
   */
  recordEpisode({
    signature,
    initialAction = 'minimal_probe',
    passed = false,
    score = 0,
    reward = 0,
    cost = 0,
    busBytes = 0,
    revocations = 0,
    antiPatterns = [],
    heuristics = [],
  } = {}) {
    const key = signature?.key || 'custom';
    const taskKind = inferTaskKind(key, signature?.kind);
    const existing = this.taskPriors[key] || {
      visits: 0,
      passCount: 0,
      avgReward: 0,
      avgCost: 0,
      avgBusBytes: 0,
      avgRevocations: 0,
      bestInitialAction: initialAction,
      actionStats: {},
      commonAntiPatterns: [],
      lastUpdated: null,
    };

    const n = existing.visits + 1;
    existing.visits = n;
    existing.passCount += passed ? 1 : 0;
    existing.avgReward = Number((((existing.avgReward * (n - 1)) + Number(reward || 0)) / n).toFixed(4));
    existing.avgCost = Number((((existing.avgCost * (n - 1)) + Number(cost || 0)) / n).toFixed(2));
    existing.avgBusBytes = Number((((existing.avgBusBytes * (n - 1)) + Number(busBytes || 0)) / n).toFixed(2));
    existing.avgRevocations = Number((((existing.avgRevocations * (n - 1)) + Number(revocations || 0)) / n).toFixed(3));

    const actStat = existing.actionStats[initialAction] || { visits: 0, avgReward: 0, passCount: 0 };
    const an = actStat.visits + 1;
    actStat.visits = an;
    actStat.passCount += passed ? 1 : 0;
    actStat.avgReward = Number((((actStat.avgReward * (an - 1)) + Number(reward || 0)) / an).toFixed(4));
    existing.actionStats[initialAction] = actStat;

    let bestAct = initialAction;
    let bestRew = -Infinity;
    for (const [act, st] of Object.entries(existing.actionStats)) {
      if (st.avgReward > bestRew) {
        bestRew = st.avgReward;
        bestAct = act;
      }
    }
    existing.bestInitialAction = bestAct;

    for (const ap of antiPatterns || []) {
      const clean = String(ap || '').trim().slice(0, 240);
      if (!clean) continue;
      if (!existing.commonAntiPatterns.includes(clean)) {
        existing.commonAntiPatterns.push(clean);
      }
      this._upsertNote(key, 'anti_pattern', clean, score, revocations > 0 ? 0.82 : 0.72, taskKind);
    }
    if (existing.commonAntiPatterns.length > 10) {
      existing.commonAntiPatterns = existing.commonAntiPatterns.slice(-10);
    }

    const heuristicImportance = passed ? Math.min(1, Math.max(0.7, Number(score || 0.75))) : Number(score || 0) * 0.55;
    if (heuristicImportance >= this.importanceThreshold) {
      for (const h of heuristics || []) {
        const clean = String(h || '').trim().slice(0, 240);
        if (!clean) continue;
        this._upsertNote(key, 'heuristic', clean, passed ? Math.max(0.5, score) : score * 0.5, heuristicImportance, taskKind);
      }
    }

    existing.lastUpdated = new Date().toISOString();
    this.taskPriors[key] = existing;
    this.episodeCount += 1;
    this._prune();
  }

  _upsertNote(signatureKey, kind, summary, score, importance = 0.75, taskKind = null) {
    const now = new Date().toISOString();
    const resolvedTaskKind = inferTaskKind(signatureKey, taskKind);
    const resolvedTier = signatureKey === 'global' ? 'universal' : 'domain';
    const found = this.publicNotes.find(
      (n) =>
        n.signatureKey === signatureKey &&
        n.kind === kind &&
        normalizeSummaryText(n.summary) === normalizeSummaryText(summary),
    );
    if (found) {
      found.hits += 1;
      found.score = Number((((found.score * (found.hits - 1)) + Number(score || 0)) / found.hits).toFixed(4));
      found.importance = Number(Math.max(found.importance ?? 0.7, importance).toFixed(4));
      found.tier = found.tier || resolvedTier;
      found.taskKind = found.taskKind || resolvedTaskKind;
      found.lastUpdated = now;
      return;
    }
    this.publicNotes.push({
      id: `note_${Date.now()}_${this.publicNotes.length + 1}`,
      signatureKey,
      taskKind: resolvedTaskKind,
      tier: resolvedTier,
      kind,
      summary,
      importance: Number(Math.min(1, Math.max(0, importance)).toFixed(4)),
      hits: 1,
      score: Number(Number(score || 0).toFixed(4)),
      status: 'active',
      createdAt: now,
      lastUpdated: now,
    });
  }

  _prune() {
    const priorKeys = Object.keys(this.taskPriors);
    if (priorKeys.length > this.maxEntries) {
      priorKeys.sort((a, b) => {
        const ta = this.taskPriors[a].lastUpdated || '';
        const tb = this.taskPriors[b].lastUpdated || '';
        return ta.localeCompare(tb);
      });
      const toRemove = priorKeys.slice(0, priorKeys.length - this.maxEntries);
      for (const k of toRemove) delete this.taskPriors[k];
    }

    const scoreNote = (n) => {
      const active = n.status === 'revoked' ? 0 : 1;
      return active * 100 + (n.importance ?? n.score ?? 0) * Math.log2((n.hits || 1) + 1);
    };

    // Enforce per-tier bounded capacity: L3 universal cap + L2 per-domain cap
    const universal = [];
    const byDomain = new Map();
    const revoked = [];

    for (const n of this.publicNotes) {
      if (n.status === 'revoked') {
        revoked.push(n);
        continue;
      }
      const tier = normalizeNoteTier(n);
      n.tier = tier;
      n.taskKind = inferTaskKind(n.signatureKey, n.taskKind);
      if (tier === 'universal') {
        universal.push(n);
      } else {
        const dk = n.taskKind || 'custom';
        if (!byDomain.has(dk)) byDomain.set(dk, []);
        byDomain.get(dk).push(n);
      }
    }

    universal.sort((a, b) => scoreNote(b) - scoreNote(a));
    const keptUniversal = universal.slice(0, this.maxUniversalNotes);

    const keptDomain = [];
    for (const list of byDomain.values()) {
      list.sort((a, b) => scoreNote(b) - scoreNote(a));
      keptDomain.push(...list.slice(0, this.maxDomainNotesPerKind));
    }

    let combined = [...keptUniversal, ...keptDomain, ...revoked];
    const maxNotes = Math.min(this.maxPublicNotes, this.maxEntries * 2);
    if (combined.length > maxNotes) {
      combined.sort((a, b) => scoreNote(b) - scoreNote(a));
      combined = combined.slice(0, maxNotes);
    }
    this.publicNotes = combined;
  }

  getPolicyState() {
    return clone(this.policyState);
  }

  setPolicyState(state) {
    this.policyState = clone(state);
  }

  getPoolPolicyState() {
    return clone(this.poolPolicyState);
  }

  setPoolPolicyState(state) {
    this.poolPolicyState = clone(state);
  }

  getPeerPolicyState() {
    return clone(this.peerPolicyState);
  }

  setPeerPolicyState(state) {
    this.peerPolicyState = clone(state);
  }

  /**
   * Appends standard MARL `(s_t, a_t, r_t, s_{t+1}, done)` transitions with
   * prioritized retention (70% high-signal/human-credited + 30% recent) so
   * the pool stays compact while preserving the most informative RL experience.
   */
  recordTransitions(transitions = []) {
    if (!Array.isArray(transitions) || transitions.length === 0) return 0;
    for (const t of transitions) {
      if (!t || !Array.isArray(t.state)) continue;
      this.transitionBuffer.push(clone(t));
    }
    this._pruneTransitions();
    return transitions.length;
  }

  _pruneTransitions() {
    if (this.transitionBuffer.length <= this.maxTransitions) return;
    const recentQuota = Math.max(1, Math.floor(this.maxTransitions * 0.3));
    const priorityQuota = Math.max(1, this.maxTransitions - recentQuota);

    const recent = this.transitionBuffer.slice(-recentQuota);
    const older = this.transitionBuffer.slice(0, this.transitionBuffer.length - recentQuota);

    const priorityScore = (t) =>
      Math.abs(Number(t.reward) || 0) +
      0.6 * Number(t.lineageWeight || 0) +
      (t.humanCredited ? 1.5 : 0);

    older.sort((a, b) => priorityScore(b) - priorityScore(a));
    this.transitionBuffer = [...older.slice(0, priorityQuota), ...recent];
  }

  getTransitions(limit = 120) {
    const n = Math.max(1, Number(limit) || 120);
    return this.transitionBuffer.slice(-n).map((t) => clone(t));
  }

  recordModelOutcome({
    taskKind = 'custom',
    family = 'default',
    model = 'unknown',
    tier = 'fast',
    score = 0,
    passed = false,
    revoked = false,
    cost = 0,
    credit = 0,
  } = {}) {
    const k = `${taskKind}|${family}:${model}:${tier}`;
    const prev = this.modelStats[k] || {
      taskKind: String(taskKind),
      family: String(family),
      model: String(model),
      tier: String(tier),
      visits: 0,
      passCount: 0,
      revokedCount: 0,
      avgScore: 0,
      avgCost: 0,
      avgCredit: 0,
      efficiencyScore: 0,
      lastUpdated: null,
    };

    const n = prev.visits + 1;
    prev.visits = n;
    prev.passCount += passed ? 1 : 0;
    prev.revokedCount += revoked ? 1 : 0;
    prev.avgScore = Number((((prev.avgScore * (n - 1)) + Number(score || 0)) / n).toFixed(4));
    prev.avgCost = Number((((prev.avgCost * (n - 1)) + Number(cost || 0)) / n).toFixed(2));
    prev.avgCredit = Number((((prev.avgCredit * (n - 1)) + Number(credit || 0)) / n).toFixed(4));

    const passRate = prev.passCount / n;
    const revokedRate = prev.revokedCount / n;
    prev.efficiencyScore = Number(
      (prev.avgScore + 0.25 * passRate - 0.15 * revokedRate - 0.05 * Math.log10(1 + prev.avgCost / 500)).toFixed(4),
    );
    prev.lastUpdated = new Date().toISOString();
    this.modelStats[k] = prev;
    return clone(prev);
  }

  rankModels({ taskKind = null, tier = null, includeExploration = true } = {}) {
    return Object.values(this.modelStats)
      .filter((s) => (!taskKind || s.taskKind === taskKind) && (!tier || s.tier === tier))
      .map((s) => {
        const bonus = includeExploration ? 0.12 / Math.sqrt(Math.max(1, s.visits)) : 0;
        return {
          ...clone(s),
          rankScore: Number((s.efficiencyScore + bonus).toFixed(4)),
        };
      })
      .sort((a, b) => b.rankScore - a.rankScore);
  }

  recordReplayEpisode({
    episodeId = null,
    taskKind = 'custom',
    signatureKey = 'global',
    reward = 0,
    passed = false,
    finalScore = 0,
    winnerProfile = null,
    structuralSteps = [],
  } = {}) {
    const id = episodeId ? String(episodeId) : `ep_${Date.now()}_${this.replayBuffer.length + 1}`;
    const entry = {
      episodeId: id,
      taskKind: String(taskKind),
      signatureKey: String(signatureKey),
      baseReward: Number(Number(reward || 0).toFixed(6)),
      reward: Number(Number(reward || 0).toFixed(6)),
      passed: Boolean(passed),
      finalScore: Number(Number(finalScore || 0).toFixed(4)),
      winnerProfile: winnerProfile ? clone(winnerProfile) : null,
      structuralSteps: Array.isArray(structuralSteps) ? clone(structuralSteps) : [],
      humanFeedback: null,
      createdAt: new Date().toISOString(),
    };
    this.replayBuffer.push(entry);
    if (this.replayBuffer.length > this.maxReplayEpisodes) {
      this.replayBuffer = this.replayBuffer.slice(-this.maxReplayEpisodes);
    }
    return clone(entry);
  }

  getReplayEpisodes(limit = 40) {
    const n = Math.max(1, Number(limit) || 40);
    return this.replayBuffer.slice(-n).map((e) => clone(e));
  }

  markModelRejected({ family = 'default', model, reason = 'unsupported model' } = {}) {
    if (!model) return null;
    const fam = String(family || 'default');
    const mod = String(model);
    const key = `${fam}:${mod}`;
    const rec = {
      family: fam,
      model: mod,
      reason: String(reason || 'unsupported model').slice(0, 200),
      retiredAt: new Date().toISOString(),
    };
    this.retiredModels[key] = rec;
    return clone(rec);
  }

  isModelRetired(family, model) {
    if (!model) return false;
    return Boolean(this.retiredModels[`${family || 'default'}:${model}`]);
  }

  unretireModel({ family = 'default', model } = {}) {
    const key = `${family || 'default'}:${model || ''}`;
    if (!this.retiredModels[key]) return { ok: false, key };
    delete this.retiredModels[key];
    return { ok: true, key };
  }

  listRetiredModels() {
    return Object.values(this.retiredModels).map((r) => clone(r));
  }

  /**
   * Automatic memory metabolism across L2 (domain) and L3 (universal):
   *   1. Deduplicates active notes sharing the same (signatureKey, kind, normalized text)
   *   2. Auto-promotes validated L2 domain notes to L3 `universal` when seen across >=2
   *      taskKinds OR when `hits >= 3 && importance >= 0.82`
   *   3. Boosts repeatedly helpful notes and gently decays/prunes stale single-hit notes
   *   4. Enforces strict per-tier caps (`maxUniversalNotes`, `maxDomainNotesPerKind`)
   */
  runMetabolism({
    nowMs = Date.now(),
    decayFactor = 0.96,
    minImportance = 0.35,
    maxAgeDays = 30,
    forceDecay = false,
  } = {}) {
    let mergedCount = 0;
    let promotedCount = 0;
    let decayedCount = 0;
    let prunedCount = 0;

    // 1. Deduplicate active notes within (signatureKey, kind)
    const seen = new Map();
    const kept = [];
    for (const note of this.publicNotes) {
      if (note.status === 'revoked') {
        kept.push(note);
        continue;
      }
      note.tier = normalizeNoteTier(note);
      note.taskKind = inferTaskKind(note.signatureKey, note.taskKind);
      const normText = normalizeSummaryText(note.summary);
      const dedupKey = `${note.signatureKey}|${note.kind}|${normText}`;
      if (seen.has(dedupKey)) {
        const primary = seen.get(dedupKey);
        const totalHits = (primary.hits || 1) + (note.hits || 1);
        primary.score = Number(
          (((primary.score || 0) * (primary.hits || 1) + (note.score || 0) * (note.hits || 1)) / totalHits).toFixed(4),
        );
        primary.hits = totalHits;
        primary.importance = Number(Math.min(1, Math.max(primary.importance ?? 0.7, note.importance ?? 0.7)).toFixed(4));
        if (note.tier === 'universal') primary.tier = 'universal';
        primary.lastUpdated = new Date(nowMs).toISOString();
        mergedCount += 1;
      } else {
        seen.set(dedupKey, note);
        kept.push(note);
      }
    }

    // 2. Detect cross-domain validation (same normalized text across >=2 distinct taskKinds)
    const domainsByText = new Map();
    for (const note of kept) {
      if (note.status === 'revoked') continue;
      const key = `${note.kind}|${normalizeSummaryText(note.summary)}`;
      if (!domainsByText.has(key)) domainsByText.set(key, new Set());
      if (note.taskKind && note.taskKind !== 'global') {
        domainsByText.get(key).add(note.taskKind);
      }
    }

    // 3. Auto-promote L2 -> L3, boost multi-hit notes, decay/prune stale notes
    const maxAgeMs = Math.max(0, Number(maxAgeDays) || 30) * 86400 * 1000;
    const finalNotes = [];
    for (const note of kept) {
      if (note.status === 'revoked') {
        finalNotes.push(note);
        continue;
      }
      const imp = Number.isFinite(note.importance) ? note.importance : 0.7;
      const crossDomains = domainsByText.get(`${note.kind}|${normalizeSummaryText(note.summary)}`);
      const shouldPromote =
        note.tier === 'domain' &&
        ((crossDomains && crossDomains.size >= 2) || ((note.hits || 1) >= 3 && imp >= 0.82));
      if (shouldPromote) {
        note.tier = 'universal';
        promotedCount += 1;
      }

      if ((note.hits || 1) >= 2) {
        note.importance = Number(Math.min(1, imp + 0.02).toFixed(4));
        finalNotes.push(note);
        continue;
      }
      const lastMs = Date.parse(note.lastUpdated || note.createdAt || '') || nowMs;
      const isStale = forceDecay || nowMs - lastMs > maxAgeMs;
      if (isStale) {
        note.importance = Number((imp * decayFactor).toFixed(4));
        decayedCount += 1;
      }
      if (note.importance < minImportance) {
        prunedCount += 1;
      } else {
        finalNotes.push(note);
      }
    }

    this.publicNotes = finalNotes;
    this._prune();
    const active = this.publicNotes.filter((n) => n.status !== 'revoked');
    return {
      mergedCount,
      promotedCount,
      decayedCount,
      prunedCount,
      universalCount: active.filter((n) => normalizeNoteTier(n) === 'universal').length,
      domainCount: active.filter((n) => normalizeNoteTier(n) === 'domain').length,
      activeCount: active.length,
    };
  }

  /**
   * Applies human taste feedback (highest-weight reward signal), propagates discounted
   * credit backward along ancestor lineage in `transitionBuffer`, and marks credited
   * transitions with `humanCredited = true` for prioritized retention.
   */
  applyHumanFeedback({ episodeId = null, rating, comment = '', promoteLesson = true } = {}) {
    const ratingMap = { great: 1.0, good: 0.7, ok: 0.4, mixed: 0.0, bad: -0.9, terrible: -1.0 };
    let numericRating;
    if (typeof rating === 'number' && Number.isFinite(rating)) {
      numericRating = Math.max(-1, Math.min(1, rating));
    } else {
      const key = String(rating || 'good').toLowerCase().trim();
      numericRating = key in ratingMap ? ratingMap[key] : 0.0;
    }

    const target = episodeId
      ? this.replayBuffer.find((e) => e.episodeId === String(episodeId))
      : this.replayBuffer[this.replayBuffer.length - 1] || null;

    let adjustedReward = null;
    let affectedModel = null;
    let creditedTransitions = 0;
    let sigKey = 'global';
    const humanDelta = 0.8 * numericRating;

    if (target) {
      sigKey = target.signatureKey || 'global';
      const base = Number.isFinite(target.baseReward) ? target.baseReward : target.reward;
      adjustedReward = Number((base + humanDelta).toFixed(6));
      target.reward = adjustedReward;
      target.humanFeedback = {
        rating: String(rating),
        numericRating,
        comment: String(comment || '').trim(),
        at: new Date().toISOString(),
      };

      for (const tr of this.transitionBuffer) {
        if (tr.episodeId === target.episodeId && Number(tr.lineageWeight) > 0) {
          const baseTr = Number.isFinite(tr.baseReward) ? tr.baseReward : tr.reward;
          tr.baseReward = baseTr;
          tr.reward = Number((baseTr + humanDelta * Number(tr.lineageWeight)).toFixed(6));
          tr.humanCredited = true;
          creditedTransitions += 1;
        }
      }

      if (target.winnerProfile && target.winnerProfile.family && target.winnerProfile.model) {
        const wp = target.winnerProfile;
        affectedModel = `${wp.family}:${wp.model}:${wp.tier || 'eco'}`;
        this.recordModelOutcome({
          taskKind: target.taskKind || 'custom',
          family: wp.family,
          model: wp.model,
          tier: wp.tier || 'eco',
          score: Math.max(0, Math.min(1, (numericRating + 1) / 2)),
          passed: numericRating >= 0.4,
          revoked: numericRating < -0.3,
          cost: 0,
          credit: Math.max(0, Math.min(1, (numericRating + 1) / 2)),
        });
      }
    }

    let lessonAdded = null;
    const cleanComment = String(comment || '').trim();
    if (promoteLesson && cleanComment) {
      const kind = numericRating < 0 ? 'anti_pattern' : 'lesson';
      const res = this.addMemory({
        signatureKey: sigKey,
        tier: sigKey === 'global' ? 'universal' : 'domain',
        kind,
        summary: `[Taste ${numericRating >= 0 ? '+' : ''}${numericRating.toFixed(1)}] ${cleanComment}`,
        importance: 0.92,
        score: Math.max(0, Math.min(1, (numericRating + 1) / 2)),
        force: true,
      });
      if (res.accepted) lessonAdded = res.note;
    }

    return {
      ok: true,
      episodeId: target ? target.episodeId : null,
      numericRating,
      adjustedReward,
      creditedTransitions,
      affectedModel,
      lessonAdded,
    };
  }

  /**
   * Losslessly merges another memory pool JSON file (or parsed object) into this pool.
   * Ideal for migrating old project-local `.discussing-room/memory.json` files into the
   * unified global pool.
   */
  mergeFrom(sourcePathOrObject) {
    let data;
    if (typeof sourcePathOrObject === 'string') {
      assertNotInLogsDir(sourcePathOrObject);
      if (!fs.existsSync(sourcePathOrObject)) {
        return { ok: false, reason: `Source memory file not found: ${sourcePathOrObject}` };
      }
      data = JSON.parse(fs.readFileSync(sourcePathOrObject, 'utf8'));
    } else if (sourcePathOrObject && typeof sourcePathOrObject === 'object') {
      data = sourcePathOrObject;
    } else {
      return { ok: false, reason: 'mergeFrom expects a file path or parsed memory object.' };
    }

    // 1. Merge taskPriors
    let importedPriors = 0;
    for (const [k, src] of Object.entries(data.taskPriors || {})) {
      if (!this.taskPriors[k]) {
        this.taskPriors[k] = clone(src);
      } else {
        const dst = this.taskPriors[k];
        const total = (dst.visits || 0) + (src.visits || 0);
        if (total > 0) {
          dst.avgReward = Number((((dst.avgReward || 0) * (dst.visits || 0) + (src.avgReward || 0) * (src.visits || 0)) / total).toFixed(4));
          dst.avgCost = Number((((dst.avgCost || 0) * (dst.visits || 0) + (src.avgCost || 0) * (src.visits || 0)) / total).toFixed(2));
        }
        dst.visits = total;
        dst.passCount = (dst.passCount || 0) + (src.passCount || 0);
        dst.commonAntiPatterns = [...new Set([...(dst.commonAntiPatterns || []), ...(src.commonAntiPatterns || [])])].slice(-10);
      }
      importedPriors += 1;
    }

    // 2. Merge modelStats
    let importedModelProfiles = 0;
    for (const [k, src] of Object.entries(data.modelStats || {})) {
      if (!this.modelStats[k]) {
        this.modelStats[k] = clone(src);
      } else {
        const dst = this.modelStats[k];
        const total = (dst.visits || 0) + (src.visits || 0);
        if (total > 0) {
          dst.avgScore = Number((((dst.avgScore || 0) * (dst.visits || 0) + (src.avgScore || 0) * (src.visits || 0)) / total).toFixed(4));
          dst.avgCost = Number((((dst.avgCost || 0) * (dst.visits || 0) + (src.avgCost || 0) * (src.visits || 0)) / total).toFixed(2));
          dst.avgCredit = Number((((dst.avgCredit || 0) * (dst.visits || 0) + (src.avgCredit || 0) * (src.visits || 0)) / total).toFixed(4));
        }
        dst.visits = total;
        dst.passCount = (dst.passCount || 0) + (src.passCount || 0);
        dst.revokedCount = (dst.revokedCount || 0) + (src.revokedCount || 0);
        const passRate = dst.passCount / Math.max(1, total);
        const revokedRate = dst.revokedCount / Math.max(1, total);
        dst.efficiencyScore = Number(
          (dst.avgScore + 0.25 * passRate - 0.15 * revokedRate - 0.05 * Math.log10(1 + dst.avgCost / 500)).toFixed(4),
        );
      }
      importedModelProfiles += 1;
    }

    // 3. Merge retiredModels
    for (const [k, v] of Object.entries(data.retiredModels || {})) {
      if (!this.retiredModels[k]) this.retiredModels[k] = clone(v);
    }

    // 4. Merge replayBuffer (dedup by episodeId)
    const epIds = new Set(this.replayBuffer.map((e) => e.episodeId));
    let importedEpisodes = 0;
    for (const ep of data.replayBuffer || []) {
      if (!ep || (ep.episodeId && epIds.has(ep.episodeId))) continue;
      this.replayBuffer.push(clone(ep));
      if (ep.episodeId) epIds.add(ep.episodeId);
      importedEpisodes += 1;
    }
    if (this.replayBuffer.length > this.maxReplayEpisodes) {
      this.replayBuffer = this.replayBuffer.slice(-this.maxReplayEpisodes);
    }

    // 5. Merge transitionBuffer (dedup by episodeId+artifactId)
    const trKeys = new Set(this.transitionBuffer.map((t) => `${t.episodeId || ''}|${t.artifactId || ''}|${t.round || 0}`));
    let importedTransitions = 0;
    for (const tr of data.transitionBuffer || []) {
      const tk = `${tr.episodeId || ''}|${tr.artifactId || ''}|${tr.round || 0}`;
      if (trKeys.has(tk)) continue;
      this.transitionBuffer.push(clone(tr));
      trKeys.add(tk);
      importedTransitions += 1;
    }
    this._pruneTransitions();

    // 6. Merge publicNotes (dedup handled by runMetabolism)
    let importedNotes = 0;
    for (const n of data.publicNotes || []) {
      if (!n || !n.summary) continue;
      this.publicNotes.push(clone({ ...n, tier: normalizeNoteTier(n), taskKind: inferTaskKind(n.signatureKey, n.taskKind) }));
      importedNotes += 1;
    }

    // 7. Keep whichever policy state has more applied updates
    const pickNewerPolicy = (cur, incoming) => {
      if (!incoming) return cur;
      if (!cur) return clone(incoming);
      return (incoming.updatesApplied || 0) > (cur.updatesApplied || 0) ? clone(incoming) : cur;
    };
    this.policyState = pickNewerPolicy(this.policyState, data.policyState);
    this.poolPolicyState = pickNewerPolicy(this.poolPolicyState, data.poolPolicyState);
    this.peerPolicyState = pickNewerPolicy(this.peerPolicyState, data.peerPolicyState);
    this.episodeCount += Number(data.episodeCount || 0);

    const metabolism = this.runMetabolism();
    return {
      ok: true,
      importedPriors,
      importedEpisodes,
      importedNotes,
      importedModelProfiles,
      importedTransitions,
      metabolism,
      stats: this.stats(),
    };
  }

  load() {
    if (!this.storagePath) return false;
    assertNotInLogsDir(this.storagePath);
    if (!fs.existsSync(this.storagePath)) return false;
    const raw = fs.readFileSync(this.storagePath, 'utf8');
    const data = JSON.parse(raw);
    this.taskPriors = data.taskPriors && typeof data.taskPriors === 'object' ? data.taskPriors : {};
    this.policyState = data.policyState ?? null;
    this.poolPolicyState = data.poolPolicyState ?? null;
    this.peerPolicyState = data.peerPolicyState ?? null;
    this.modelStats = data.modelStats && typeof data.modelStats === 'object' ? data.modelStats : {};
    this.replayBuffer = Array.isArray(data.replayBuffer) ? data.replayBuffer : [];
    this.transitionBuffer = Array.isArray(data.transitionBuffer) ? data.transitionBuffer : [];
    this.retiredModels = data.retiredModels && typeof data.retiredModels === 'object' ? data.retiredModels : {};
    this.publicNotes = Array.isArray(data.publicNotes) ? data.publicNotes : [];
    this.episodeCount = Number(data.episodeCount ?? 0);
    return true;
  }

  save() {
    if (!this.storagePath) return false;
    assertNotInLogsDir(this.storagePath);
    const dir = path.dirname(this.storagePath);
    fs.mkdirSync(dir, { recursive: true });
    const payload = JSON.stringify(
      {
        version: '0.2.0',
        episodeCount: this.episodeCount,
        taskPriors: this.taskPriors,
        policyState: this.policyState,
        poolPolicyState: this.poolPolicyState,
        peerPolicyState: this.peerPolicyState,
        modelStats: this.modelStats,
        replayBuffer: this.replayBuffer,
        transitionBuffer: this.transitionBuffer,
        retiredModels: this.retiredModels,
        publicNotes: this.publicNotes,
        savedAt: new Date().toISOString(),
      },
      null,
      2,
    );
    const tmpPath = `${this.storagePath}.tmp`;
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, this.storagePath);
    return true;
  }

  stats() {
    const active = this.publicNotes.filter((n) => n.status !== 'revoked');
    const revokedNotes = this.publicNotes.length - active.length;
    const universalNoteCount = active.filter((n) => normalizeNoteTier(n) === 'universal').length;
    const domainNoteCount = active.length - universalNoteCount;
    return {
      episodeCount: this.episodeCount,
      priorCount: Object.keys(this.taskPriors).length,
      noteCount: this.publicNotes.length,
      activeNoteCount: active.length,
      universalNoteCount,
      domainNoteCount,
      revokedNoteCount: revokedNotes,
      modelProfileCount: Object.keys(this.modelStats).length,
      replayEpisodeCount: this.replayBuffer.length,
      transitionCount: this.transitionBuffer.length,
      retiredModelCount: Object.keys(this.retiredModels).length,
      hasPolicyState: this.policyState !== null,
      hasPoolPolicyState: this.poolPolicyState !== null,
      hasPeerPolicyState: this.peerPolicyState !== null,
    };
  }
}
