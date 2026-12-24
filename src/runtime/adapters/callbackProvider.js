/**
 * CallbackProvider bridges host agent runtimes (e.g., Antigravity subagents
 * or custom async JS harnesses) directly into DiscussingRoom Runtime v0.2.
 */

import { estimateTokens } from './openaiCompatible.js';

export class CallbackProvider {
  constructor({ name = 'callback_provider', handler } = {}) {
    if (typeof handler !== 'function') {
      throw new Error('CallbackProvider requires an async handler(request) function.');
    }
    this.name = name;
    this.handler = handler;
  }

  async call(request) {
    const t0 = Date.now();
    const res = await this.handler(request);
    const wallClockMs = Date.now() - t0;

    const reply = typeof res === 'string' ? res : String(res?.reply ?? '');
    const promptChars = String(request.systemPrompt || '').length + String(request.prompt || '').length;
    const hasExact =
      typeof res === 'object' &&
      res !== null &&
      Number.isFinite(res.inputTokens) &&
      Number.isFinite(res.outputTokens);

    return {
      reply,
      usage: {
        inputTokens: hasExact ? Math.round(res.inputTokens) : estimateTokens(promptChars),
        outputTokens: hasExact ? Math.round(res.outputTokens) : estimateTokens(reply),
        exact: hasExact,
      },
      wallClockMs: Number.isFinite(res?.wallClockMs) ? res.wallClockMs : wallClockMs,
      provider: this.name,
      model: String(res?.model || request.model || 'callback'),
    };
  }
}
