/**
 * Parallel isolated ScoutRunner for DiscussingRoom Runtime v0.2.
 *
 * Each scout runs in strict isolation (sees only task goal, constraints, its own
 * assigned slice, and compact [REVOKED_DO_NOT_REPEAT] lines — NEVER sibling outputs)
 * to break anchoring bias and compress raw context into Green-Bus structured cards.
 */

import { extractJsonBlock } from './blackboard.js';

function buildScoutPrompt({ task, slice, round, revokedSummary, counterexample, antiPatterns }) {
  const sections = [
    `TASK_GOAL:\n${task.goal}`,
  ];
  if (task.constraints?.length) {
    sections.push(`CONSTRAINTS:\n${task.constraints.map((c) => `- ${c}`).join('\n')}`);
  }
  if (antiPatterns?.length) {
    sections.push(`KNOWN_ANTI_PATTERNS (from shared memory pool):\n${antiPatterns.map((a) => `- ${a}`).join('\n')}`);
  }
  if (round > 1 && revokedSummary) {
    sections.push(`REVOKED_DO_NOT_REPEAT:\n${revokedSummary}`);
  }
  if (counterexample) {
    sections.push(`VERIFIER_COUNTEREXAMPLE (focus here):\n${counterexample}`);
  }
  sections.push(`ASSIGNED_SLICE (${slice.id} | refs: ${slice.refs.join(', ')}):\n${slice.content}`);
  sections.push(
    [
      'OUTPUT_FORMAT (strict JSON only):',
      '{',
      '  "cards": [{ "id": "unique_id", "kind": "finding|hypothesis|root_cause", "summary": "concise factual claim", "deps": [], "evidenceRefs": ["path:line"], "artifactRefs": ["path"], "confidence": 0.0-1.0 }],',
      '  "requestedRefs": ["optional paths needing full read on blue bus"]',
      '}',
    ].join('\n'),
  );
  return sections.join('\n\n');
}

export class ScoutRunner {
  constructor({ systemPrompt } = {}) {
    this.systemPrompt =
      systemPrompt ||
      'You are an isolated scout agent. Analyze ONLY the assigned slice. Do not speculate beyond evidence. Return compact JSON only.';
  }

  /**
   * Executes isolated scouts in parallel and proposes returned cards to the blackboard.
   */
  async runParallel(
    scoutSpecs,
    { task, workspace, blackboard, router, telemetry, round = 1, antiPatterns = [], counterexample = '' },
  ) {
    const specs = Array.isArray(scoutSpecs) ? scoutSpecs : [];
    if (specs.length === 0) {
      return { results: [], proposedIds: [], rejectedIds: [], requestedRefs: [] };
    }

    // Build compact revoked-only reminder (never exposes sibling outputs)
    const revokedLines = [];
    if (blackboard && blackboard.revoked.size > 0) {
      for (const c of blackboard.revoked.values()) {
        revokedLines.push(`- ${c.id}: ${c.reason}${c.counterexample ? ` (${c.counterexample.slice(0, 180)})` : ''}`);
      }
    }
    const revokedSummary = revokedLines.join('\n').slice(0, 1200);

    const outcomes = await Promise.all(
      specs.map(async (spec, idx) => {
        const role = spec.role || `scout_r${round}_${idx + 1}`;
        const tier = spec.tier || 'fast';
        const slice = spec.slice;
        const prompt = buildScoutPrompt({
          task,
          slice,
          round,
          revokedSummary,
          counterexample: spec.counterexample || counterexample,
          antiPatterns,
        });

        const res = await router.call({
          role,
          tier,
          stage: spec.targeted ? `targeted_scout_r${round}` : `scout_r${round}_${idx + 1}`,
          round,
          systemPrompt: this.systemPrompt,
          prompt,
        });

        return { spec, idx, role, prompt, res };
      }),
    );

    const proposedIds = [];
    const rejectedIds = [];
    const requestedRefs = new Set();
    const results = [];

    for (const { spec, idx, role, prompt, res } of outcomes) {
      const reply = String(res.reply || '');
      const parsed = extractJsonBlock(reply);

      const rawCards = Array.isArray(parsed?.cards)
        ? parsed.cards
        : parsed && typeof parsed === 'object' && parsed.summary
          ? [parsed]
          : [
              {
                id: `${role}_note`,
                kind: 'finding',
                summary: reply.replace(/\s+/g, ' ').trim().slice(0, 260) || `Scout ${idx + 1} inspected ${spec.slice.refs.join(', ')}`,
                evidenceRefs: spec.slice.refs.slice(0, 3),
                artifactRefs: spec.slice.refs.slice(0, 3),
                confidence: parsed ? 0.55 : 0.3,
              },
            ];

      if (Array.isArray(parsed?.requestedRefs)) {
        for (const r of parsed.requestedRefs) {
          const clean = String(r || '').trim();
          if (clean) requestedRefs.add(clean);
        }
      }

      // Register inspected slice refs as Blue-Bus artifacts without bloating Green cards
      if (blackboard && workspace) {
        for (const ref of spec.slice.refs) {
          if (!blackboard.artifacts.has(ref)) {
            blackboard.registerArtifact(ref, { summary: `Inspected by ${role}`, sizeBytes: spec.slice.sizeBytes || 0 });
          }
        }
      }

      let greenBytes = 0;
      for (let ci = 0; ci < rawCards.length; ci += 1) {
        const c = rawCards[ci];
        const cardDraft = {
          id: c.id ? String(c.id) : `${role}_card_${ci + 1}`,
          author: c.author ? String(c.author) : role,
          kind: c.kind ? String(c.kind) : 'finding',
          summary: String(c.summary ?? '').trim(),
          deps: Array.isArray(c.deps) ? c.deps : [],
          evidenceRefs: Array.isArray(c.evidenceRefs) ? c.evidenceRefs : [],
          artifactRefs: Array.isArray(c.artifactRefs) ? c.artifactRefs : spec.slice.refs.slice(0, 2),
          confidence: Number.isFinite(c.confidence) ? c.confidence : 0.5,
          round,
        };
        greenBytes += Buffer.byteLength(cardDraft.summary, 'utf8');
        if (blackboard) {
          const prop = blackboard.propose(cardDraft);
          if (prop.accepted) {
            proposedIds.push(cardDraft.id);
          } else {
            rejectedIds.push({ id: cardDraft.id, reason: prop.reason });
          }
        }
      }

      const blueBytes = Buffer.byteLength(spec.slice.content || '', 'utf8');
      if (telemetry) {
        telemetry.recordCall({
          round,
          role,
          stage: spec.targeted ? 'targeted_scout' : 'scout',
          tier: res.tier,
          provider: res.provider,
          model: res.model,
          inputTokens: res.usage?.inputTokens ?? 0,
          outputTokens: res.usage?.outputTokens ?? 0,
          exact: Boolean(res.usage?.exact),
          weightedCost: res.weightedCost ?? 0,
          dollarCost: res.dollarCost ?? 0,
          wallClockMs: res.wallClockMs ?? 0,
          greenBusBytes: greenBytes,
          blueBusBytes: blueBytes,
          escalated: false,
        });
      }

      results.push({ role, sliceId: spec.slice.id, refs: spec.slice.refs, cardCount: rawCards.length });
    }

    return {
      results,
      proposedIds,
      rejectedIds,
      requestedRefs: [...requestedRefs],
    };
  }
}
