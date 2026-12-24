/**
 * Three-column Revocable Structured Blackboard for multi-agent collaboration.
 *
 * Replaces raw chat-transcript passing with compact, typed cards:
 *   - verified:   passed executable VerifierGate or hard proof check
 *   - hypotheses: open candidate claims/patches awaiting verification
 *   - revoked:    falsified claims with pinned counterexample (blocks repeats
 *                 and cascade-revokes every dependent card)
 */

export class RevocableBlackboard {
  constructor() {
    this.verified = new Map();
    this.hypotheses = new Map();
    this.revoked = new Map();
    this.events = [];
    this.totalRevocations = 0;
  }

  /**
   * Proposes a structured card into `hypotheses`.
   * Auto-rejects if the card id or any dependency is already revoked.
   */
  propose(rawCard) {
    const card = {
      id: String(rawCard.id),
      author: String(rawCard.author ?? 'unknown'),
      kind: String(rawCard.kind ?? 'claim'),
      summary: String(rawCard.summary ?? '').trim(),
      payload: rawCard.payload ?? null,
      deps: Array.isArray(rawCard.deps) ? rawCard.deps.map(String) : [],
      evidenceRefs: Array.isArray(rawCard.evidenceRefs)
        ? rawCard.evidenceRefs.map(String)
        : [],
      confidence: Number.isFinite(rawCard.confidence) ? rawCard.confidence : 0.5,
      round: Number.isFinite(rawCard.round) ? rawCard.round : 0,
      verifierResult: rawCard.verifierResult ?? null,
    };

    if (this.revoked.has(card.id)) {
      this.events.push({
        type: 'reject_revoked_id',
        id: card.id,
        author: card.author,
        round: card.round,
      });
      return { accepted: false, reason: `Card ${card.id} is already revoked.` };
    }

    const badDep = card.deps.find((depId) => this.revoked.has(depId));
    if (badDep) {
      this.events.push({
        type: 'reject_revoked_dep',
        id: card.id,
        badDep,
        author: card.author,
        round: card.round,
      });
      return {
        accepted: false,
        reason: `Dependency ${badDep} is revoked.`,
        badDep,
      };
    }

    this.hypotheses.set(card.id, card);
    this.events.push({
      type: 'propose',
      id: card.id,
      author: card.author,
      kind: card.kind,
      round: card.round,
    });
    return { accepted: true, card };
  }

  /**
   * Promotes a card to `verified` after passing VerifierGate.
   */
  verifyPass(id, verifierResult, round = 0, fallbackCard = null) {
    const key = String(id);
    const existing = this.hypotheses.get(key) || this.verified.get(key);
    const base =
      existing ||
      (fallbackCard
        ? {
            id: key,
            author: String(fallbackCard.author ?? 'verifier'),
            kind: String(fallbackCard.kind ?? 'candidate'),
            summary: String(fallbackCard.summary ?? '').trim(),
            payload: fallbackCard.payload ?? null,
            deps: Array.isArray(fallbackCard.deps) ? fallbackCard.deps.map(String) : [],
            evidenceRefs: Array.isArray(fallbackCard.evidenceRefs)
              ? fallbackCard.evidenceRefs.map(String)
              : [],
            confidence: 1.0,
            round,
          }
        : {
            id: key,
            author: 'verifier',
            kind: 'candidate',
            summary: 'Verified candidate',
            payload: null,
            deps: [],
            evidenceRefs: [],
            confidence: 1.0,
            round,
          });

    const verifiedCard = { ...base, verifierResult, confidence: 1.0, round };
    this.hypotheses.delete(key);
    this.revoked.delete(key);
    this.verified.set(key, verifiedCard);
    this.events.push({ type: 'verify_pass', id: key, round });
    return verifiedCard;
  }

  /**
   * Revokes a card, pins the counterexample, and cascade-revokes every card
   * in `hypotheses` or `verified` whose `deps` transitively include `id`.
   */
  revoke(id, reason, counterexample = '', actor = 'verifier', round = 0) {
    const rootId = String(id);
    const queue = [{ cardId: rootId, revReason: String(reason || 'failed verification'), ce: String(counterexample || '') }];
    const visited = new Set();
    const revokedIds = [];

    while (queue.length > 0) {
      const { cardId, revReason, ce } = queue.shift();
      if (visited.has(cardId)) continue;
      visited.add(cardId);

      const prior = this.hypotheses.get(cardId) || this.verified.get(cardId) || null;
      this.hypotheses.delete(cardId);
      this.verified.delete(cardId);

      const revokedCard = {
        id: cardId,
        author: prior?.author ?? actor,
        kind: prior?.kind ?? 'claim',
        summary: prior?.summary ?? '',
        deps: prior?.deps ?? [],
        revokedBy: actor,
        reason: revReason,
        counterexample: ce,
        round,
      };

      if (!this.revoked.has(cardId)) {
        this.totalRevocations += 1;
      }
      this.revoked.set(cardId, revokedCard);
      revokedIds.push(cardId);

      this.events.push({
        type: cardId === rootId ? 'revoke' : 'cascade_revoke',
        id: cardId,
        rootId,
        actor,
        reason: revReason,
        round,
      });

      // Cascade to dependents in both hypotheses and verified
      for (const map of [this.hypotheses, this.verified]) {
        for (const [otherId, otherCard] of map.entries()) {
          if (!visited.has(otherId) && otherCard.deps.includes(cardId)) {
            queue.push({
              cardId: otherId,
              revReason: `Cascade-revoked because dependency ${cardId} was revoked`,
              ce: ce ? `Root counterexample (${cardId}): ${ce}` : '',
            });
          }
        }
      }
    }

    return { revokedIds };
  }

  /**
   * Renders a compact, bounded 3-column summary (zero raw chat transcript bloat).
   */
  renderCompact(maxChars = 4000) {
    const lines = [];

    lines.push('[VERIFIED]');
    if (this.verified.size === 0) {
      lines.push('(none)');
    } else {
      for (const c of this.verified.values()) {
        const refs = c.evidenceRefs.length ? ` refs=${c.evidenceRefs.join(',')}` : '';
        lines.push(`- ${c.id} (${c.author}, ${c.kind})${refs}: ${c.summary}`);
      }
    }

    lines.push('');
    lines.push('[OPEN_HYPOTHESES]');
    if (this.hypotheses.size === 0) {
      lines.push('(none)');
    } else {
      for (const c of this.hypotheses.values()) {
        const deps = c.deps.length ? ` deps=[${c.deps.join(',')}]` : '';
        const refs = c.evidenceRefs.length ? ` refs=${c.evidenceRefs.join(',')}` : '';
        lines.push(`- ${c.id} (${c.author}, ${c.kind}, conf=${c.confidence.toFixed(2)})${deps}${refs}: ${c.summary}`);
      }
    }

    lines.push('');
    lines.push('[REVOKED_DO_NOT_REPEAT]');
    if (this.revoked.size === 0) {
      lines.push('(none)');
    } else {
      for (const c of this.revoked.values()) {
        const ce = c.counterexample ? ` | Counterexample: ${c.counterexample}` : '';
        lines.push(`- ${c.id}: ${c.reason}${ce}`);
      }
    }

    const text = lines.join('\n');
    if (text.length <= maxChars) return text;
    return `${text.slice(0, Math.max(0, maxChars - 18))}\n... [truncated]`;
  }

  stats() {
    return {
      verifiedCount: this.verified.size,
      hypothesisCount: this.hypotheses.size,
      revokedCount: this.revoked.size,
      totalRevocations: this.totalRevocations,
      eventCount: this.events.length,
    };
  }
}
