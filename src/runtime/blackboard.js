/**
 * RevocableBlackboardV2 for DiscussingRoom Runtime v0.2.
 *
 * Upgrades v0.1 three-column revocable blackboard with:
 *   1. Priority-budgeted rendering (REVOKED -> VERIFIED -> OPEN_HYPOTHESES)
 *      so pinned counterexamples are never dropped under tight char budgets.
 *   2. Explicit separation of Green-Bus compact card summaries and Blue-Bus
 *      on-demand artifact references (`artifactRefs` + `artifacts` index).
 *   3. Verification level tracking (`unverified` | `soft` | `hard`).
 *   4. Lossless JSON snapshot round-trip (`toJSON()` / `fromJSON()`).
 */

/**
 * Robustly extracts a JSON object from fenced ```json ... ``` or raw reply text.
 */
export function extractJsonBlock(text) {
  const s = String(text || '');
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // fall through to brace matching
    }
  }
  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(s.slice(firstBrace, lastBrace + 1));
    } catch {
      return null;
    }
  }
  return null;
}

function truncateSection(lines, maxChars) {
  if (maxChars <= 0) return '';
  const text = lines.join('\n');
  if (text.length <= maxChars) return text;
  if (maxChars <= 24) return text.slice(0, maxChars);
  // Keep header line + as many full lines as fit
  const out = [];
  let used = 0;
  const suffix = '\n... [truncated]';
  const limit = maxChars - suffix.length;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const extra = i === 0 ? line.length : line.length + 1;
    if (used + extra > limit) {
      if (out.length === 0) {
        out.push(line.slice(0, Math.max(0, limit)));
      }
      break;
    }
    out.push(line);
    used += extra;
  }
  return `${out.join('\n')}${suffix}`;
}

export class RevocableBlackboardV2 {
  constructor() {
    this.verified = new Map();
    this.hypotheses = new Map();
    this.revoked = new Map();
    this.artifacts = new Map();
    this.events = [];
    this.totalRevocations = 0;
  }

  /**
   * Registers a Blue-Bus artifact reference without copying full content into Green-Bus cards.
   */
  registerArtifact(ref, { summary = '', sizeBytes = 0 } = {}) {
    const key = String(ref || '').trim();
    if (!key) return;
    this.artifacts.set(key, {
      ref: key,
      summary: String(summary || '').trim(),
      sizeBytes: Math.max(0, Number(sizeBytes) || 0),
      bus: 'blue',
    });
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
      deps: Array.isArray(rawCard.deps) ? [...new Set(rawCard.deps.map(String))] : [],
      evidenceRefs: Array.isArray(rawCard.evidenceRefs)
        ? [...new Set(rawCard.evidenceRefs.map(String))]
        : [],
      artifactRefs: Array.isArray(rawCard.artifactRefs)
        ? [...new Set(rawCard.artifactRefs.map(String))]
        : [],
      confidence: Number.isFinite(rawCard.confidence) ? Number(rawCard.confidence) : 0.5,
      verificationLevel:
        rawCard.verificationLevel === 'hard' || rawCard.verificationLevel === 'soft'
          ? rawCard.verificationLevel
          : 'unverified',
      round: Number.isFinite(rawCard.round) ? Number(rawCard.round) : 0,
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

    for (const ref of card.artifactRefs) {
      if (!this.artifacts.has(ref)) {
        this.registerArtifact(ref, { summary: `Referenced by ${card.id}` });
      }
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
   * Promotes a card to `verified` after passing VerifierSuite.
   */
  verifyPass(id, verifierReport, round = 0, fallbackCard = null) {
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
            deps: Array.isArray(fallbackCard.deps) ? [...new Set(fallbackCard.deps.map(String))] : [],
            evidenceRefs: Array.isArray(fallbackCard.evidenceRefs)
              ? [...new Set(fallbackCard.evidenceRefs.map(String))]
              : [],
            artifactRefs: Array.isArray(fallbackCard.artifactRefs)
              ? [...new Set(fallbackCard.artifactRefs.map(String))]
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
            artifactRefs: [],
            confidence: 1.0,
            round,
          });

    const isHard =
      verifierReport && typeof verifierReport === 'object'
        ? verifierReport.hardPassed !== undefined
          ? Boolean(verifierReport.hardPassed)
          : Boolean(verifierReport.passed)
        : false;

    const verifiedCard = {
      ...base,
      verifierResult: verifierReport,
      verificationLevel: isHard ? 'hard' : 'soft',
      confidence: isHard ? 1.0 : Math.min(0.85, base.confidence ?? 0.75),
      round,
    };

    this.hypotheses.delete(key);
    this.revoked.delete(key);
    this.verified.set(key, verifiedCard);
    this.events.push({
      type: 'verify_pass',
      id: key,
      verificationLevel: verifiedCard.verificationLevel,
      round,
    });
    return verifiedCard;
  }

  /**
   * Revokes a card, pins the counterexample, and cascade-revokes every card
   * in `hypotheses` or `verified` whose `deps` transitively include `id`.
   */
  revoke(id, reason, counterexample = '', actor = 'verifier', round = 0) {
    const rootId = String(id);
    const queue = [
      {
        cardId: rootId,
        revReason: String(reason || 'failed verification'),
        ce: String(counterexample || ''),
      },
    ];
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
        evidenceRefs: prior?.evidenceRefs ?? [],
        artifactRefs: prior?.artifactRefs ?? [],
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
          if (!visited.has(otherId) && Array.isArray(otherCard.deps) && otherCard.deps.includes(cardId)) {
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
   * Lists all unique evidence references currently attached to open or verified cards.
   */
  collectEvidenceRefs() {
    const refs = new Set();
    for (const map of [this.verified, this.hypotheses]) {
      for (const card of map.values()) {
        for (const r of card.evidenceRefs || []) {
          refs.add(r);
        }
      }
    }
    return [...refs];
  }

  /**
   * Priority-budgeted rendering that ALWAYS reserves budget for:
   *   1. [REVOKED_DO_NOT_REPEAT]
   *   2. [VERIFIED]
   *   3. [OPEN_HYPOTHESES] + [BLUE_BUS_REFS]
   *
   * Unused budget from higher-priority sections rolls forward to lower-priority ones.
   */
  renderBudgeted({
    maxChars = 4000,
    reserveRevokedRatio = 0.4,
    reserveVerifiedRatio = 0.35,
  } = {}) {
    const totalMax = Math.max(120, Number(maxChars) || 4000);

    const revokedLines = ['[REVOKED_DO_NOT_REPEAT]'];
    if (this.revoked.size === 0) {
      revokedLines.push('(none)');
    } else {
      for (const c of this.revoked.values()) {
        const ce = c.counterexample ? ` | Counterexample: ${c.counterexample}` : '';
        revokedLines.push(`- ${c.id}: ${c.reason}${ce}`);
      }
    }

    const verifiedLines = ['[VERIFIED]'];
    if (this.verified.size === 0) {
      verifiedLines.push('(none)');
    } else {
      for (const c of this.verified.values()) {
        const refs = c.evidenceRefs.length ? ` refs=${c.evidenceRefs.join(',')}` : '';
        const lvl = c.verificationLevel ? `, ${c.verificationLevel}` : '';
        verifiedLines.push(`- ${c.id} (${c.author}, ${c.kind}${lvl})${refs}: ${c.summary}`);
      }
    }

    const hypLines = ['[OPEN_HYPOTHESES]'];
    if (this.hypotheses.size === 0) {
      hypLines.push('(none)');
    } else {
      for (const c of this.hypotheses.values()) {
        const deps = c.deps.length ? ` deps=[${c.deps.join(',')}]` : '';
        const refs = c.evidenceRefs.length ? ` refs=${c.evidenceRefs.join(',')}` : '';
        const art = c.artifactRefs.length ? ` blue=[${c.artifactRefs.join(',')}]` : '';
        hypLines.push(
          `- ${c.id} (${c.author}, ${c.kind}, conf=${c.confidence.toFixed(2)})${deps}${refs}${art}: ${c.summary}`,
        );
      }
    }

    const blueLines = [];
    if (this.artifacts.size > 0) {
      blueLines.push('[BLUE_BUS_REFS]');
      for (const a of this.artifacts.values()) {
        const sizeNote = a.sizeBytes > 0 ? ` (${a.sizeBytes}B)` : '';
        const sum = a.summary ? `: ${a.summary}` : '';
        blueLines.push(`- ${a.ref}${sizeNote}${sum}`);
      }
    }

    const separatorLen = blueLines.length > 0 ? 6 : 4;
    const usable = Math.max(80, totalMax - separatorLen);

    // 1. Allocate Revoked first (guaranteed floor, never starved by hypotheses)
    const revFloor = Math.floor(usable * Math.min(0.8, Math.max(0.15, reserveRevokedRatio)));
    const revText = truncateSection(revokedLines, Math.max(revFloor, Math.min(revokedLines.join('\n').length, usable - 40)));
    const remAfterRev = Math.max(0, usable - revText.length);

    // 2. Allocate Verified next
    const verFloor = Math.floor(usable * Math.min(0.7, Math.max(0.1, reserveVerifiedRatio)));
    const verCap = Math.min(remAfterRev, Math.max(verFloor, Math.min(verifiedLines.join('\n').length, remAfterRev)));
    const verText = truncateSection(verifiedLines, verCap);
    const remAfterVer = Math.max(0, remAfterRev - verText.length);

    // 3. Allocate Blue-Bus index (compact) and Hypotheses from remaining budget
    let blueText = '';
    let hypBudget = remAfterVer;
    if (blueLines.length > 0 && remAfterVer > 60) {
      const blueCap = Math.min(blueLines.join('\n').length, Math.floor(remAfterVer * 0.25));
      blueText = truncateSection(blueLines, blueCap);
      hypBudget = Math.max(0, remAfterVer - blueText.length);
    }
    const hypText = truncateSection(hypLines, hypBudget);

    const sections = [verText, hypText, revText];
    if (blueText) sections.push(blueText);
    return sections.filter(Boolean).join('\n\n');
  }

  /**
   * Compact alias for backwards compatibility with v0.1 callers.
   */
  renderCompact(maxChars = 4000) {
    return this.renderBudgeted({ maxChars });
  }

  stats() {
    return {
      verifiedCount: this.verified.size,
      hypothesisCount: this.hypotheses.size,
      revokedCount: this.revoked.size,
      artifactCount: this.artifacts.size,
      totalRevocations: this.totalRevocations,
      eventCount: this.events.length,
    };
  }

  toJSON() {
    return {
      verified: [...this.verified.entries()],
      hypotheses: [...this.hypotheses.entries()],
      revoked: [...this.revoked.entries()],
      artifacts: [...this.artifacts.entries()],
      events: [...this.events],
      totalRevocations: this.totalRevocations,
    };
  }

  static fromJSON(data) {
    const bb = new RevocableBlackboardV2();
    if (!data || typeof data !== 'object') return bb;
    if (Array.isArray(data.verified)) {
      for (const [k, v] of data.verified) bb.verified.set(String(k), v);
    }
    if (Array.isArray(data.hypotheses)) {
      for (const [k, v] of data.hypotheses) bb.hypotheses.set(String(k), v);
    }
    if (Array.isArray(data.revoked)) {
      for (const [k, v] of data.revoked) bb.revoked.set(String(k), v);
    }
    if (Array.isArray(data.artifacts)) {
      for (const [k, v] of data.artifacts) bb.artifacts.set(String(k), v);
    }
    if (Array.isArray(data.events)) {
      bb.events = [...data.events];
    }
    bb.totalRevocations = Number(data.totalRevocations ?? 0);
    return bb;
  }
}
