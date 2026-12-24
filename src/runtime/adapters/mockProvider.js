/**
 * Deterministic offline MockScriptedProvider for tests, CI, and --demo mode.
 */

import { estimateTokens } from './openaiCompatible.js';

export class MockScriptedProvider {
  constructor({ name = 'mock_provider', handler = null, responses = [] } = {}) {
    this.name = name;
    this.handler = typeof handler === 'function' ? handler : null;
    this.responses = Array.isArray(responses) ? [...responses] : [];
    this.callLog = [];
    this._cursor = 0;
  }

  async call(request) {
    const t0 = Date.now();
    this.callLog.push({
      model: request.model,
      tier: request.tier,
      role: request.role,
      stage: request.stage,
      round: request.round,
      promptChars: String(request.prompt || '').length,
      systemChars: String(request.systemPrompt || '').length,
    });

    let result;
    if (this.handler) {
      result = await this.handler(request, this.callLog.length - 1);
    } else if (this._cursor < this.responses.length) {
      const next = this.responses[this._cursor++];
      result = typeof next === 'function' ? await next(request) : next;
    } else {
      throw new Error(`MockScriptedProvider exhausted scripted responses at call #${this.callLog.length}`);
    }

    if (result instanceof Error) throw result;

    const reply = typeof result === 'string' ? result : String(result?.reply ?? '');
    const promptChars = String(request.systemPrompt || '').length + String(request.prompt || '').length;
    const hasExact =
      typeof result === 'object' &&
      result !== null &&
      Number.isFinite(result.inputTokens) &&
      Number.isFinite(result.outputTokens);

    return {
      reply,
      usage: {
        inputTokens: hasExact ? Math.round(result.inputTokens) : estimateTokens(promptChars),
        outputTokens: hasExact ? Math.round(result.outputTokens) : estimateTokens(reply),
        exact: hasExact,
      },
      wallClockMs: Number.isFinite(result?.wallClockMs) ? result.wallClockMs : Date.now() - t0,
      provider: this.name,
      model: String(result?.model || request.model || 'mock'),
    };
  }
}
