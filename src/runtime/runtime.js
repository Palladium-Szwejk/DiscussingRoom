/**
 * DiscussingRoomRuntime v0.2 orchestrator session.
 *
 * Couples:
 *   - Domain-agnostic Task + isolated Workspace (RepoWorkspace / MemoryWorkspace)
 *   - Parallel isolated ScoutRunner
 *   - RevocableBlackboardV2 (priority-budgeted Green Bus + Blue-Bus refs)
 *   - Composable VerifierSuite (Schema -> Syntax -> Lint/Typecheck -> Tests -> Evidence)
 *   - Pluggable ProtocolController (Heuristic or self-organizing Dr.GRPO Adaptive)
 *   - Cross-task SharedMemoryPool (novelty detection, priors, anti-patterns, RL state)
 *   - Multi-provider ModelRouter + RuntimeTelemetry/TrajectoryLogger
 */

import { computeTaskSignature } from './task.js';
import { RevocableBlackboardV2, extractJsonBlock } from './blackboard.js';
import { ScoutRunner } from './scout.js';
import { HeuristicProtocolController, computeEpisodeReward } from './controller.js';
import { RuntimeTelemetry } from './telemetry.js';
import { VerifierSuite, SchemaGuardVerifier, EvidenceRefVerifier } from './verifier.js';

function buildSynthesisPrompt({
  task,
  blackboardText,
  blueBusText,
  counterexample,
  antiPatterns,
  heuristics,
  isEscalation,
}) {
  const sections = [`TASK_GOAL:\n${task.goal}`];
  if (task.constraints?.length) {
    sections.push(`CONSTRAINTS:\n${task.constraints.map((c) => `- ${c}`).join('\n')}`);
  }
  if (task.acceptanceCriteria?.length) {
    sections.push(`ACCEPTANCE_CRITERIA:\n${task.acceptanceCriteria.map((c) => `- ${c}`).join('\n')}`);
  }
  if (antiPatterns?.length) {
    sections.push(`CROSS_TASK_ANTI_PATTERNS:\n${antiPatterns.map((a) => `- ${a}`).join('\n')}`);
  }
  if (heuristics?.length) {
    sections.push(`VERIFIED_HEURISTICS:\n${heuristics.map((h) => `- ${h}`).join('\n')}`);
  }
  sections.push(`BLACKBOARD_STATE:\n${blackboardText}`);
  if (blueBusText) {
    sections.push(`BLUE_BUS_ON_DEMAND_SOURCES:\n${blueBusText}`);
  }
  if (counterexample) {
    sections.push(
      `VERIFIER_FAILURES (${isEscalation ? 'RESOLVE ALL FAILURES' : 'DO NOT REPEAT'}):\n${counterexample}`,
    );
  }

  const outType = task.outputSchema?.type || 'json';
  if (outType === 'files' || outType === 'patch') {
    sections.push(
      [
        'OUTPUT_FORMAT (strict JSON only):',
        'Return either full files OR targeted search/replace edits:',
        '{ "files": { "path/to/file.js": "full file contents" }, "evidenceRefs": ["path:line"], "summary": "brief fix note" }',
        'OR',
        '{ "edits": [{ "path": "path/to/file.js", "search": "exact old text", "replace": "new text" }], "evidenceRefs": ["path:line"], "summary": "brief fix note" }',
      ].join('\n'),
    );
  } else {
    const reqFields = task.outputSchema?.requiredFields?.length
      ? ` Required fields: ${task.outputSchema.requiredFields.join(', ')}.`
      : '';
    sections.push(`OUTPUT_FORMAT (strict JSON only).${reqFields}`);
  }
  return sections.join('\n\n');
}

function fetchBlueBusContent(workspace, refs, maxTotalChars = 12000) {
  if (!workspace || !Array.isArray(refs) || refs.length === 0) {
    return { text: '', fetchedRefs: [], bytes: 0 };
  }
  const unique = [...new Set(refs.map((r) => String(r || '').trim()).filter(Boolean))];
  const blocks = [];
  const fetchedRefs = [];
  let used = 0;

  for (const ref of unique) {
    const remaining = maxTotalChars - used;
    if (remaining < 150) break;
    if (!workspace.hasRef(ref)) continue;
    try {
      const read = workspace.readRef(ref, { maxChars: Math.min(remaining - 60, 4500) });
      const block = `--- SOURCE: ${read.ref} (lines ${read.startLine}-${read.endLine}/${read.totalLines}) ---\n${read.content}`;
      blocks.push(block);
      fetchedRefs.push(read.ref);
      used += block.length + 2;
    } catch {
      // Ignore unreadable refs
    }
  }

  const text = blocks.join('\n\n');
  return {
    text,
    fetchedRefs,
    bytes: Buffer.byteLength(text, 'utf8'),
  };
}

export class DiscussingRoomRuntime {
  constructor({
    router,
    verifierSuite = null,
    controller = null,
    memoryPool = null,
    telemetry = null,
    scoutRunner = null,
    onEvent = null,
  } = {}) {
    if (!router || typeof router.call !== 'function') {
      throw new Error('DiscussingRoomRuntime requires a ModelRouter instance.');
    }
    this.router = router;
    this.verifierSuite =
      verifierSuite || new VerifierSuite([new SchemaGuardVerifier(), new EvidenceRefVerifier()]);
    this.controller = controller || new HeuristicProtocolController();
    this.memoryPool = memoryPool;
    this.telemetry = telemetry || new RuntimeTelemetry();
    this.scoutRunner = scoutRunner || new ScoutRunner();
    this.onEvent = typeof onEvent === 'function' ? onEvent : () => {};
  }

  async run(task, workspace) {
    const t0 = Date.now();
    const bb = new RevocableBlackboardV2();
    const wsStats = workspace && typeof workspace.getStats === 'function' ? workspace.getStats() : { fileCount: 0, refs: [] };
    const signature = computeTaskSignature(task, {
      ...wsStats,
      verifierKinds: this.verifierSuite.getVerifierKinds(),
    });

    const priors = this.memoryPool
      ? this.memoryPool.queryPriors(signature)
      : { novelty: 1.0, matchedLevel: 'none', matchedPrior: null, suggestedInitialMode: 'probe_tentative', antiPatterns: [], relevantHeuristics: [] };

    const maxRounds = task.budget?.maxRounds ?? 4;
    const maxCalls = task.budget?.maxCalls ?? 12;
    const maxEscalations = task.budget?.maxEscalations ?? 1;
    const maxBlueBusChars = task.budget?.maxBlueBusChars ?? 12000;

    let round = 0;
    let callsUsed = 0;
    let escalationsUsed = 0;
    let hasScouted = false;
    let targetedScoutDone = false;
    let hasAttemptedSynth = false;
    let blueBusFetched = false;
    let failureStreak = 0;
    let lastCandidate = null;
    let lastReport = null;
    let requestedRefs = [];
    let affectedRefs = [];
    let repeatFailures = 0;
    let prevFailedVerifier = null;
    let status = 'unresolvable';
    let initialActionName = null;
    const actionsTaken = [];
    const seenAntiPatterns = [];

    const makeObservation = () => ({
      taskId: task.id,
      round,
      maxRounds,
      novelty: priors.novelty,
      fileCount: wsStats.fileCount,
      allRefs: wsStats.refs,
      hasScouted,
      targetedScoutDone,
      hasAttemptedSynth,
      blueBusAvailable: wsStats.fileCount > 0 || bb.artifacts.size > 0,
      blueBusFetched,
      failureStreak,
      requestedRefs: [...requestedRefs],
      affectedRefs: [...affectedRefs],
      blackboardStats: bb.stats(),
      lastVerification: lastReport
        ? {
            passed: lastReport.passed,
            hardPassed: lastReport.hardPassed,
            score: lastReport.score,
            failedVerifier: lastReport.failedVerifier,
            counterexample: lastReport.counterexample,
          }
        : null,
      budgetRemaining: {
        rounds: Math.max(0, maxRounds - round),
        calls: Math.max(0, maxCalls - callsUsed),
        escalations: Math.max(0, maxEscalations - escalationsUsed),
      },
    });

    const maxLoopSafety = maxRounds + 3;
    for (let iter = 0; iter < maxLoopSafety; iter += 1) {
      const obs = makeObservation();
      const action = this.controller.decide(obs);
      actionsTaken.push({ round: round + 1, type: action.type, name: action.name });
      this.onEvent({ type: 'action', round: round + 1, action, obs });

      if (action.type === 'finish') {
        status = action.status || (lastReport?.hardPassed ? 'verified' : 'unresolvable');
        this.telemetry.recordStep({
          round,
          action: { type: action.type, name: action.name, status },
          observation: { round: obs.round, novelty: obs.novelty, failureStreak: obs.failureStreak },
          verifierPassed: lastReport?.passed ?? null,
          verifierDelta: 0,
        });
        break;
      }

      round += 1;
      if (!initialActionName) initialActionName = action.name || action.type;
      const prevScore = lastReport?.score ?? 0;

      if (action.type === 'run_scouts' || action.type === 'targeted_scout') {
        const isTargeted = action.type === 'targeted_scout';
        const maxSlices = isTargeted
          ? Math.min(2, Math.max(1, action.focusRefs?.length || 1))
          : Math.min(action.maxSlices || 3, Math.max(1, maxCalls - callsUsed));
        const focusRefs = isTargeted && action.focusRefs?.length ? action.focusRefs : null;

        const slices = workspace
          ? workspace.planSlices({ maxSlices, focusRefs })
          : [];
        const specs =
          slices.length > 0
            ? slices.map((slice, idx) => ({
                role: isTargeted ? `targeted_scout_r${round}_${idx + 1}` : `scout_r${round}_${idx + 1}`,
                tier: action.tier || 'fast',
                slice,
                targeted: isTargeted,
                counterexample: isTargeted ? action.counterexample : '',
              }))
            : [
                {
                  role: `scout_r${round}_1`,
                  tier: action.tier || 'fast',
                  slice: { id: 'slice_goal', refs: [], content: '(no workspace files)', sizeBytes: 0 },
                  targeted: isTargeted,
                  counterexample: isTargeted ? action.counterexample : '',
                },
              ];

        const scoutRes = await this.scoutRunner.runParallel(specs, {
          task,
          workspace,
          blackboard: bb,
          router: this.router,
          telemetry: this.telemetry,
          round,
          antiPatterns: priors.antiPatterns,
          counterexample: isTargeted ? action.counterexample : '',
        });
        callsUsed += specs.length;
        hasScouted = true;
        if (isTargeted) targetedScoutDone = true;
        if (scoutRes.requestedRefs.length > 0) {
          requestedRefs = [...new Set([...requestedRefs, ...scoutRes.requestedRefs])];
        }

        const stepInfo = {
          round,
          action: { type: action.type, name: action.name, sliceCount: specs.length },
          observation: { round: obs.round, novelty: obs.novelty, failureStreak: obs.failureStreak },
          verifierPassed: null,
          verifierDelta: 0,
        };
        this.telemetry.recordStep(stepInfo);
        this.controller.observeTransition(stepInfo);
        continue;
      }

      if (action.type === 'synthesize' || action.type === 'escalate') {
        const isEscalation = action.type === 'escalate';
        const blue = action.useBlueBus
          ? fetchBlueBusContent(workspace, action.blueBusRefs || [], maxBlueBusChars)
          : { text: '', fetchedRefs: [], bytes: 0 };
        if (blue.fetchedRefs.length > 0) blueBusFetched = true;

        const blackboardText = bb.renderBudgeted({ maxChars: 3800 });
        const prompt = buildSynthesisPrompt({
          task,
          blackboardText,
          blueBusText: blue.text,
          counterexample: lastReport && !lastReport.passed ? lastReport.counterexample : '',
          antiPatterns: priors.antiPatterns,
          heuristics: priors.relevantHeuristics,
          isEscalation,
        });

        const role = isEscalation ? `escalated_r${round}` : `synthesizer_r${round}`;
        const res = await this.router.call({
          role,
          tier: isEscalation ? 'strong' : action.tier || 'fast',
          stage: isEscalation ? 'escalate' : 'synthesize',
          round,
          systemPrompt: isEscalation
            ? 'You are a senior problem-solving agent escalated after a verifier failure. Resolve all counterexamples cleanly. Return strict JSON only.'
            : 'You are a synthesizer agent. Build the minimal correct solution strictly respecting [REVOKED_DO_NOT_REPEAT]. Return strict JSON only.',
          prompt,
        });

        callsUsed += 1;
        hasAttemptedSynth = true;
        if (isEscalation) escalationsUsed += 1;

        const reply = String(res.reply || '');
        const candidate = extractJsonBlock(reply);
        lastCandidate = candidate;

        const candId = `cand_r${round}`;
        const deps = isEscalation ? [] : [...bb.hypotheses.keys()];
        bb.propose({
          id: candId,
          author: role,
          kind: 'candidate',
          summary: String(candidate?.summary || `Round ${round} ${isEscalation ? 'escalated' : 'synthesized'} candidate`).slice(0, 220),
          payload: candidate,
          deps,
          evidenceRefs: Array.isArray(candidate?.evidenceRefs) ? candidate.evidenceRefs : [],
          artifactRefs: blue.fetchedRefs,
          round,
        });

        const report = await this.verifierSuite.verify({
          task,
          candidate,
          workspace,
          blackboard: bb,
        });
        lastReport = report;
        const candidateTouchedRefs = [
          ...(candidate?.files && typeof candidate.files === 'object' ? Object.keys(candidate.files) : []),
          ...(Array.isArray(candidate?.edits) ? candidate.edits.map((e) => e?.path || e?.file).filter(Boolean) : []),
        ];
        affectedRefs = report.hardPassed
          ? []
          : [...new Set([...(report.affectedRefs || []), ...candidateTouchedRefs])];

        if (report.hardPassed) {
          bb.verifyPass(candId, report, round, {
            author: role,
            kind: 'candidate',
            summary: `Verified candidate (round ${round})`,
            payload: candidate,
          });
          failureStreak = 0;
        } else {
          failureStreak += 1;
          if (prevFailedVerifier && prevFailedVerifier === report.failedVerifier) {
            repeatFailures += 1;
          }
          prevFailedVerifier = report.failedVerifier;

          const reason = `Failed ${report.failedVerifier || 'verifier'} (${report.passedCount}/${report.totalCount})`;
          bb.revoke(candId, reason, report.counterexample, 'verifier', round);
          if (report.counterexample) {
            seenAntiPatterns.push(`${report.failedVerifier || 'verifier'}: ${report.counterexample.slice(0, 140)}`);
          }
        }

        this.telemetry.recordCall({
          round,
          role,
          stage: isEscalation ? 'escalate' : 'synthesize',
          tier: res.tier,
          provider: res.provider,
          model: res.model,
          inputTokens: res.usage?.inputTokens ?? 0,
          outputTokens: res.usage?.outputTokens ?? 0,
          exact: Boolean(res.usage?.exact),
          weightedCost: res.weightedCost ?? 0,
          dollarCost: res.dollarCost ?? 0,
          wallClockMs: res.wallClockMs ?? 0,
          greenBusBytes: Buffer.byteLength(blackboardText, 'utf8'),
          blueBusBytes: blue.bytes,
          escalated: isEscalation,
        });

        const stepInfo = {
          round,
          action: {
            type: action.type,
            name: action.name,
            tier: res.tier,
            blueBusRefs: blue.fetchedRefs,
          },
          observation: { round: obs.round, novelty: obs.novelty, failureStreak: obs.failureStreak },
          verifierPassed: report.passed,
          verifierDelta: Number((report.score - prevScore).toFixed(4)),
        };
        this.telemetry.recordStep(stepInfo);
        this.controller.observeTransition(stepInfo);
        this.onEvent({ type: 'verify', round, report, escalated: isEscalation });
      }
    }

    const passed = Boolean(lastReport?.passed);
    if (status !== 'verified' && lastReport?.hardPassed) {
      status = 'verified';
    } else if (!passed && status === 'unresolvable' && (callsUsed >= maxCalls || round >= maxRounds)) {
      status = 'budget_exhausted';
    }

    const telemetrySummary = this.telemetry.summarize();
    const reward = computeEpisodeReward({
      passed,
      score: lastReport?.score ?? 0,
      weightedCost: telemetrySummary.totalWeightedCost,
      busBytes: telemetrySummary.totalBusBytes,
      repeatFailures,
    });

    const controllerUpdate = this.controller.finalizeEpisode({
      passed,
      score: lastReport?.score ?? 0,
      weightedCost: telemetrySummary.totalWeightedCost,
      busBytes: telemetrySummary.totalBusBytes,
      repeatFailures,
      reward,
    });

    if (this.memoryPool) {
      const heuristics = [];
      if (passed) {
        heuristics.push(
          `init=${initialActionName || 'unknown'}, escalations=${escalationsUsed}, verifiers=${signature.verifierKinds.join('+') || 'none'}`,
        );
      }
      this.memoryPool.recordEpisode({
        signature,
        initialAction: initialActionName || 'scout_minimal',
        passed,
        score: lastReport?.score ?? 0,
        reward,
        cost: telemetrySummary.totalWeightedCost,
        busBytes: telemetrySummary.totalBusBytes,
        revocations: bb.totalRevocations,
        antiPatterns: seenAntiPatterns.slice(0, 4),
        heuristics,
      });
      if (this.memoryPool.storagePath) {
        this.memoryPool.save();
      }
    }

    return {
      taskId: task.id,
      signature,
      status,
      passed,
      hardPassed: Boolean(lastReport?.hardPassed),
      candidate: lastCandidate,
      verifierReport: lastReport,
      blackboardStats: bb.stats(),
      blackboardText: bb.renderBudgeted({ maxChars: 3800 }),
      blackboardSnapshot: bb.toJSON(),
      telemetrySummary,
      actionsTaken,
      priorsUsed: priors,
      controllerUpdate,
      wallClockMs: Date.now() - t0,
    };
  }
}
