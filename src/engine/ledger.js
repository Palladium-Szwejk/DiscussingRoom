/**
 * Cost, token, latency, revocation, and escalation TelemetryLedger.
 * Estimates tokens from exact prompt/reply character lengths (chars / 3.8)
 * because subagent APIs do not expose billing token counters.
 */

export function estimateTokens(textOrChars) {
  const chars = typeof textOrChars === 'number' ? textOrChars : String(textOrChars || '').length;
  return Math.round(chars / 3.8);
}

export function isCarbonModel(modelName) {
  return /carbon|high|frontier|pro/i.test(String(modelName || ''));
}

export class TelemetryLedger {
  constructor() {
    this.calls = [];
    this.outcomes = []; // { protocol, taskId, track, passed, score, passedCount, totalCount, serialRounds, wallClockMs, escalated, revocations }
  }

  recordCall(entry) {
    const promptChars = Number(entry.promptChars ?? 0);
    const replyChars = Number(entry.replyChars ?? 0);
    const model = String(entry.model ?? 'unknown');
    const tier =
      entry.tier === 'carbon' || entry.tier === 'helium'
        ? entry.tier
        : isCarbonModel(model)
          ? 'carbon'
          : 'helium';
    const hasExactTokens =
      typeof entry.inputTokens === 'number' &&
      Number.isFinite(entry.inputTokens) &&
      entry.inputTokens >= 0 &&
      typeof entry.outputTokens === 'number' &&
      Number.isFinite(entry.outputTokens) &&
      entry.outputTokens >= 0;
    const estInputTokens = hasExactTokens ? Math.round(entry.inputTokens) : estimateTokens(promptChars);
    const estOutputTokens = hasExactTokens ? Math.round(entry.outputTokens) : estimateTokens(replyChars);
    const tokenCountingMethod = hasExactTokens ? 'api_usage' : 'char_estimate';
    this.calls.push({
      protocol: String(entry.protocol),
      taskId: String(entry.taskId),
      track: String(entry.track),
      round: Number(entry.round ?? 1),
      role: String(entry.role ?? 'worker'),
      model,
      tier,
      promptChars,
      replyChars,
      ...(hasExactTokens ? { inputTokens: estInputTokens, outputTokens: estOutputTokens } : {}),
      tokenCountingMethod,
      estInputTokens,
      estOutputTokens,
      estTotalTokens: estInputTokens + estOutputTokens,
      wallClockMs: Number(entry.wallClockMs ?? 0),
      verifierPassed: entry.verifierPassed ?? null,
      revocationsTriggered: Number(entry.revocationsTriggered ?? 0),
      escalated: Boolean(entry.escalated),
    });
  }

  recordOutcome(outcome) {
    this.outcomes.push({
      protocol: String(outcome.protocol),
      taskId: String(outcome.taskId),
      track: String(outcome.track),
      passed: Boolean(outcome.passed),
      score: Number(outcome.score ?? (outcome.passed ? 1 : 0)),
      passedCount: Number(outcome.passedCount ?? 0),
      totalCount: Number(outcome.totalCount ?? 1),
      serialRounds: Number(outcome.serialRounds ?? 1),
      wallClockMs: Number(outcome.wallClockMs ?? 0),
      escalated: Boolean(outcome.escalated),
      revocations: Number(outcome.revocations ?? 0),
    });
  }

  summarizeProtocol(protocol, baselineCarbonTokens = null, priceRatios = [5, 10, 15]) {
    const pCalls = this.calls.filter((c) => c.protocol === protocol);
    const pOutcomes = this.outcomes.filter((o) => o.protocol === protocol);
    const nTasks = pOutcomes.length;
    const mathOut = pOutcomes.filter((o) => o.track === 'math');
    const codeOut = pOutcomes.filter((o) => o.track === 'code');

    const heliumTokens = pCalls
      .filter((c) => c.tier === 'helium')
      .reduce((acc, c) => acc + c.estTotalTokens, 0);
    const carbonTokens = pCalls
      .filter((c) => c.tier === 'carbon')
      .reduce((acc, c) => acc + c.estTotalTokens, 0);
    const totalTokens = heliumTokens + carbonTokens;
    const exactTokenCalls = pCalls.filter((c) => c.tokenCountingMethod === 'api_usage').length;
    const estimatedTokenCalls = pCalls.length - exactTokenCalls;

    const passedTotal = pOutcomes.filter((o) => o.passed).length;
    const passedMath = mathOut.filter((o) => o.passed).length;
    const passedCode = codeOut.filter((o) => o.passed).length;
    const escalatedTasks = pOutcomes.filter((o) => o.escalated).length;
    const totalRevocations = pOutcomes.reduce((acc, o) => acc + o.revocations, 0);
    const meanSerialRounds =
      nTasks > 0 ? pOutcomes.reduce((acc, o) => acc + o.serialRounds, 0) / nTasks : 0;
    const totalWallClockMs = pOutcomes.reduce((acc, o) => acc + o.wallClockMs, 0);

    const weightedCostByRatio = {};
    for (const r of priceRatios) {
      weightedCostByRatio[`${r}x`] = heliumTokens + r * carbonTokens;
    }

    // Break-even Carbon/Helium price multiplier X against baseline pure-Carbon protocol:
    //   heliumTokens + X * carbonTokens <= X * baselineCarbonTokens
    //   => X >= heliumTokens / (baselineCarbonTokens - carbonTokens)
    let breakEvenVsBaselineX = null;
    if (baselineCarbonTokens !== null && baselineCarbonTokens > carbonTokens && heliumTokens > 0) {
      breakEvenVsBaselineX = Number(
        (heliumTokens / (baselineCarbonTokens - carbonTokens)).toFixed(2),
      );
    }

    return {
      protocol,
      tasksTotal: nTasks,
      passedTotal,
      accuracy: nTasks > 0 ? Number((passedTotal / nTasks).toFixed(4)) : 0,
      avgScore:
        nTasks > 0
          ? Number((pOutcomes.reduce((acc, o) => acc + o.score, 0) / nTasks).toFixed(4))
          : 0,
      mathPassed: passedMath,
      mathTotal: mathOut.length,
      codePassed: passedCode,
      codeTotal: codeOut.length,
      callsTotal: pCalls.length,
      callsPerTask: nTasks > 0 ? Number((pCalls.length / nTasks).toFixed(2)) : 0,
      meanSerialRounds: Number(meanSerialRounds.toFixed(2)),
      totalWallClockMs: Math.round(totalWallClockMs),
      meanWallClockMs: nTasks > 0 ? Math.round(totalWallClockMs / nTasks) : 0,
      escalationCount: escalatedTasks,
      escalationRate: nTasks > 0 ? Number((escalatedTasks / nTasks).toFixed(4)) : 0,
      totalRevocations,
      heliumTokens,
      carbonTokens,
      totalTokens,
      exactTokenCalls,
      estimatedTokenCalls,
      weightedCostByRatio,
      breakEvenVsBaselineX,
    };
  }

  summarizeAll(priceRatios = [5, 10, 15]) {
    const protocols = [...new Set(this.outcomes.map((o) => o.protocol))];
    const raw = {};
    for (const p of protocols) {
      raw[p] = this.summarizeProtocol(p, null, priceRatios);
    }
    const p1Carbon = raw.P1_carbon_solo_1shot?.carbonTokens ?? null;
    const p2Carbon = raw.P2_carbon_with_verifier?.carbonTokens ?? null;
    const summaries = {};
    for (const p of protocols) {
      const s = this.summarizeProtocol(p, p1Carbon, priceRatios);
      s.breakEvenVsP1X = s.breakEvenVsBaselineX;
      delete s.breakEvenVsBaselineX;
      if (p2Carbon !== null && p2Carbon > s.carbonTokens && s.heliumTokens > 0) {
        s.breakEvenVsP2X = Number((s.heliumTokens / (p2Carbon - s.carbonTokens)).toFixed(2));
      } else {
        s.breakEvenVsP2X = null;
      }
      summaries[p] = s;
    }
    return summaries;
  }
}
