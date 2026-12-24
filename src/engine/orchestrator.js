/**
 * DiscussingRoom Multi-Agent Orchestrator Engine.
 *
 * Couples 4 mechanisms empirically validated in Experiments 1-16:
 *   1. Three-column RevocableBlackboard (zero raw chat-transcript bloat)
 *   2. Parallel isolated lightweight scouts (breaks anchoring bias & cuts latency)
 *   3. Executable VerifierGate as third-factor objective signal (auto-revoke)
 *   4. Sparse heterogeneous escalation (Carbon High invoked ONLY on failed gate,
 *      reading only compact blackboard + counterexample)
 */

import { RevocableBlackboard } from './blackboard.js';
import { VerifierGate } from './verifier.js';
import { TelemetryLedger } from './ledger.js';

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

export class DiscussingRoomEngine {
  constructor({ adapter, verifierGate = new VerifierGate(), ledger = new TelemetryLedger(), config = {} }) {
    if (!adapter || typeof adapter.call !== 'function') {
      throw new Error('DiscussingRoomEngine requires an adapter with async call({ role, model, prompt, task, stage }).');
    }
    this.adapter = adapter;
    this.verifierGate = verifierGate;
    this.ledger = ledger;
    this.heliumModel = config.heliumModel || 'Gemini Helium (Low)';
    this.carbonModel = config.carbonModel || 'Gemini Carbon (High)';
  }

  /**
   * Executes a single task under the DiscussingRoom protocol (or baseline protocol).
   */
  async runTask(task, protocol = 'P4_discussing_room_engine') {
    const t0 = Date.now();
    const bb = new RevocableBlackboard();
    let finalResult = null;
    let serialRounds = 0;
    let escalated = false;

    if (protocol === 'P1_carbon_solo_1shot') {
      serialRounds = 1;
      const prompt = task.fullPrompt;
      const res = await this.adapter.call({ role: 'carbon_solo', model: this.carbonModel, prompt, task, stage: 'solo' });
      const candidate = extractJsonBlock(res.reply);
      finalResult = await this.verifierGate.verify(task, candidate);
      this.ledger.recordCall({
        protocol,
        taskId: task.id,
        track: task.track,
        round: 1,
        role: 'carbon_solo',
        model: this.carbonModel,
        tier: 'carbon',
        promptChars: prompt.length,
        replyChars: String(res.reply || '').length,
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        wallClockMs: res.wallClockMs ?? 0,
        verifierPassed: finalResult.passed,
      });
    } else if (protocol === 'P2_carbon_with_verifier') {
      serialRounds = 1;
      const prompt1 = task.fullPrompt;
      const res1 = await this.adapter.call({ role: 'carbon_solo', model: this.carbonModel, prompt: prompt1, task, stage: 'solo' });
      const cand1 = extractJsonBlock(res1.reply);
      finalResult = await this.verifierGate.verify(task, cand1);
      this.ledger.recordCall({
        protocol,
        taskId: task.id,
        track: task.track,
        round: 1,
        role: 'carbon_solo',
        model: this.carbonModel,
        tier: 'carbon',
        promptChars: prompt1.length,
        replyChars: String(res1.reply || '').length,
        inputTokens: res1.inputTokens,
        outputTokens: res1.outputTokens,
        wallClockMs: res1.wallClockMs ?? 0,
        verifierPassed: finalResult.passed,
      });

      if (!finalResult.passed) {
        serialRounds = 2;
        const prompt2 = `${task.fullPrompt}\n\nPREVIOUS_ATTEMPT_FAILED_VERIFIER:\n${finalResult.counterexample}\nReturn corrected JSON only.`;
        const res2 = await this.adapter.call({ role: 'carbon_repair', model: this.carbonModel, prompt: prompt2, task, stage: 'repair' });
        const cand2 = extractJsonBlock(res2.reply);
        finalResult = await this.verifierGate.verify(task, cand2);
        this.ledger.recordCall({
          protocol,
          taskId: task.id,
          track: task.track,
          round: 2,
          role: 'carbon_repair',
          model: this.carbonModel,
          tier: 'carbon',
          promptChars: prompt2.length,
          replyChars: String(res2.reply || '').length,
          inputTokens: res2.inputTokens,
          outputTokens: res2.outputTokens,
          wallClockMs: res2.wallClockMs ?? 0,
          verifierPassed: finalResult.passed,
        });
      }
    } else if (protocol === 'P3_helium_naive_swarm') {
      serialRounds = 3;
      let transcript = '';
      let lastCand = null;
      for (let r = 1; r <= 3; r += 1) {
        const prompt = `${task.fullPrompt}\n\nPRIOR_CHAT_TRANSCRIPT:\n${transcript || '(none)'}\n\nImprove or finalize the answer. Return JSON.`;
        const res = await this.adapter.call({ role: `swarm_worker_${r}`, model: this.heliumModel, prompt, task, stage: `swarm_r${r}` });
        const reply = String(res.reply || '');
        lastCand = extractJsonBlock(reply);
        transcript += `\n[Worker ${r}]: ${reply}`;
        this.ledger.recordCall({
          protocol,
          taskId: task.id,
          track: task.track,
          round: r,
          role: `swarm_worker_${r}`,
          model: this.heliumModel,
          tier: 'helium',
          promptChars: prompt.length,
          replyChars: reply.length,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          wallClockMs: res.wallClockMs ?? 0,
          verifierPassed: r === 3 ? null : null,
        });
      }
      finalResult = await this.verifierGate.verify(task, lastCand);
    } else {
      // P4_discussing_room_engine
      // Round 1: Parallel isolated lightweight scouts
      serialRounds = 1;
      const slices = Array.isArray(task.scoutSlices) && task.scoutSlices.length > 0
        ? task.scoutSlices
        : [task.fullPrompt];
      const scoutOutputs = await Promise.all(
        slices.map(async (slicePrompt, idx) => {
          const res = await this.adapter.call({
            role: `scout_${idx + 1}`,
            model: this.heliumModel,
            prompt: slicePrompt,
            task,
            stage: `scout_${idx + 1}`,
          });
          return { idx, slicePrompt, res };
        }),
      );

      for (const { idx, slicePrompt, res } of scoutOutputs) {
        const reply = String(res.reply || '');
        const parsed = extractJsonBlock(reply);
        const cards = Array.isArray(parsed?.cards)
          ? parsed.cards
          : parsed
            ? [{ id: `scout_${idx + 1}_card`, author: `scout_${idx + 1}`, kind: 'finding', summary: JSON.stringify(parsed).slice(0, 300), payload: parsed, round: 1 }]
            : [{ id: `scout_${idx + 1}_raw`, author: `scout_${idx + 1}`, kind: 'finding', summary: reply.slice(0, 300), round: 1 }];
        for (const c of cards) {
          bb.propose({ ...c, author: c.author || `scout_${idx + 1}`, round: 1 });
        }
        this.ledger.recordCall({
          protocol,
          taskId: task.id,
          track: task.track,
          round: 1,
          role: `scout_${idx + 1}`,
          model: this.heliumModel,
          tier: 'helium',
          promptChars: slicePrompt.length,
          replyChars: reply.length,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          wallClockMs: res.wallClockMs ?? 0,
        });
      }

      // Round 2: Lightweight synthesizer reads compact blackboard + submits to VerifierGate
      serialRounds = 2;
      const synthPrompt = `${task.compactSpec || task.fullPrompt}\n\nBLACKBOARD:\n${bb.renderCompact(3500)}\n\nSynthesize the final JSON candidate strictly respecting [REVOKED_DO_NOT_REPEAT].`;
      const synthRes = await this.adapter.call({
        role: 'helium_synthesizer',
        model: this.heliumModel,
        prompt: synthPrompt,
        task,
        stage: 'synthesize',
      });
      const synthReply = String(synthRes.reply || '');
      const synthCand = extractJsonBlock(synthReply);
      bb.propose({
        id: 'cand_r2',
        author: 'helium_synthesizer',
        kind: 'candidate',
        summary: 'Round 2 synthesized candidate',
        payload: synthCand,
        deps: [...bb.hypotheses.keys()],
        round: 2,
      });
      finalResult = await this.verifierGate.verify(task, synthCand);
      let revTriggered = 0;
      if (finalResult.passed) {
        bb.verifyPass('cand_r2', finalResult, 2);
      } else {
        const rev = bb.revoke(
          'cand_r2',
          `Failed VerifierGate (${finalResult.passedCount}/${finalResult.totalCount})`,
          finalResult.counterexample,
          'verifier',
          2,
        );
        revTriggered = rev.revokedIds.length;
      }

      this.ledger.recordCall({
        protocol,
        taskId: task.id,
        track: task.track,
        round: 2,
        role: 'helium_synthesizer',
        model: this.heliumModel,
        tier: 'helium',
        promptChars: synthPrompt.length,
        replyChars: synthReply.length,
        inputTokens: synthRes.inputTokens,
        outputTokens: synthRes.outputTokens,
        wallClockMs: synthRes.wallClockMs ?? 0,
        verifierPassed: finalResult.passed,
        revocationsTriggered: revTriggered,
      });

      // Round 3: Sparse targeted escalation to Carbon High ONLY on failed VerifierGate
      if (!finalResult.passed) {
        serialRounds = 3;
        escalated = true;
        const escPrompt = `${task.fullPrompt}\n\nBLACKBOARD_STATE:\n${bb.renderCompact(3800)}\n\nVERIFIER_FAILURES:\n${finalResult.counterexample}\n\nResolve all remaining failures. Return final JSON only.`;
        const escRes = await this.adapter.call({
          role: 'carbon_escalated',
          model: this.carbonModel,
          prompt: escPrompt,
          task,
          stage: 'escalate',
        });
        const escReply = String(escRes.reply || '');
        const escCand = extractJsonBlock(escReply);
        finalResult = await this.verifierGate.verify(task, escCand);
        if (finalResult.passed) {
          bb.verifyPass('cand_r3', finalResult, 3, {
            author: 'carbon_escalated',
            kind: 'candidate',
            summary: 'Round 3 escalated fix verified',
            payload: escCand,
          });
        } else {
          bb.revoke(
            'cand_r3',
            `Escalated fix failed (${finalResult.passedCount}/${finalResult.totalCount})`,
            finalResult.counterexample,
            'verifier',
            3,
          );
        }
        this.ledger.recordCall({
          protocol,
          taskId: task.id,
          track: task.track,
          round: 3,
          role: 'carbon_escalated',
          model: this.carbonModel,
          tier: 'carbon',
          promptChars: escPrompt.length,
          replyChars: escReply.length,
          inputTokens: escRes.inputTokens,
          outputTokens: escRes.outputTokens,
          wallClockMs: escRes.wallClockMs ?? 0,
          verifierPassed: finalResult.passed,
          escalated: true,
        });
      }
    }

    const wallClockMs = Date.now() - t0;
    const bbStats = bb.stats();
    this.ledger.recordOutcome({
      protocol,
      taskId: task.id,
      track: task.track,
      passed: finalResult.passed,
      score: finalResult.score,
      passedCount: finalResult.passedCount,
      totalCount: finalResult.totalCount,
      serialRounds,
      wallClockMs,
      escalated,
      revocations: bbStats.totalRevocations,
    });

    return {
      taskId: task.id,
      protocol,
      verifierResult: finalResult,
      serialRounds,
      escalated,
      blackboardStats: bbStats,
      blackboardText: bb.renderCompact(3800),
      wallClockMs,
    };
  }
}
