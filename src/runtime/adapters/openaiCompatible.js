/**
 * Zero-dependency OpenAI-compatible provider for DiscussingRoom Runtime v0.2.
 * Supports OpenAI, Ollama, vLLM, LM Studio, DeepSeek, OpenRouter, etc.
 *
 * Security guarantee: API keys are NEVER logged, returned, or embedded inside thrown errors.
 */

const DEFAULT_BASE_URL = 'http://127.0.0.1:11434/v1';

function extractFiniteNonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

export function estimateTokens(textOrChars) {
  const chars = typeof textOrChars === 'number' ? textOrChars : String(textOrChars || '').length;
  return Math.round(chars / 3.8);
}

function sanitizeSnippet(text, apiKey) {
  let s = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (apiKey && s.includes(apiKey)) {
    s = s.split(apiKey).join('[REDACTED]');
  }
  return s;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class OpenAICompatibleProvider {
  constructor(options = {}) {
    this.name = options.name || 'openai_compatible';
    this.baseUrl = String(options.baseUrl || process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this._apiKey = String(options.apiKey ?? process.env.OPENAI_API_KEY ?? '');
    this.defaultTemperature = options.temperature ?? 0;
    this.defaultTimeoutMs =
      Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 120000;
    this.maxRetries = Math.max(0, Number(options.maxRetries ?? 2));
    this.retryBaseMs = Math.max(10, Number(options.retryBaseMs ?? 250));
    this.fetchImpl = options.fetchImpl || globalThis.fetch;

    if (typeof this.fetchImpl !== 'function') {
      throw new Error('OpenAICompatibleProvider requires Node.js 20+ global fetch or a custom fetchImpl.');
    }
  }

  async call({
    model,
    systemPrompt = '',
    prompt = '',
    messages = null,
    temperature = undefined,
    responseFormat = null,
    timeoutMs = undefined,
  }) {
    const url = `${this.baseUrl}/chat/completions`;
    const headers = { 'Content-Type': 'application/json' };
    if (this._apiKey) {
      headers.Authorization = `Bearer ${this._apiKey}`;
    }

    const finalMessages = Array.isArray(messages) && messages.length > 0
      ? messages
      : [
          ...(systemPrompt ? [{ role: 'system', content: String(systemPrompt) }] : []),
          { role: 'user', content: String(prompt ?? '') },
        ];

    const bodyObj = {
      model,
      temperature: temperature ?? this.defaultTemperature,
      messages: finalMessages,
    };
    if (responseFormat) {
      bodyObj.response_format = responseFormat;
    }

    const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : this.defaultTimeoutMs;
    const totalAttempts = this.maxRetries + 1;
    let lastError = null;

    for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), effectiveTimeout);
      const t0 = Date.now();
      let res;
      let rawBody = '';

      try {
        res = await this.fetchImpl(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(bodyObj),
          signal: controller.signal,
        });
        rawBody = await res.text();
      } catch (err) {
        const isTimeout = err?.name === 'AbortError';
        lastError = new Error(
          isTimeout
            ? `${this.name} request timed out after ${effectiveTimeout}ms`
            : `${this.name} request failed: ${sanitizeSnippet(err?.message || err, this._apiKey)}`,
        );
        if (attempt < totalAttempts) {
          await sleep(this.retryBaseMs * (2 ** (attempt - 1)));
          continue;
        }
        throw lastError;
      } finally {
        clearTimeout(timer);
      }

      const wallClockMs = Date.now() - t0;
      if (!res.ok) {
        const err = new Error(`${this.name} HTTP ${res.status}: ${sanitizeSnippet(rawBody, this._apiKey)}`);
        const retryable = res.status === 429 || (res.status >= 500 && res.status <= 599);
        if (retryable && attempt < totalAttempts) {
          lastError = err;
          await sleep(this.retryBaseMs * (2 ** (attempt - 1)));
          continue;
        }
        throw err;
      }

      let data;
      try {
        data = JSON.parse(rawBody);
      } catch {
        throw new Error(`${this.name} returned invalid JSON: ${sanitizeSnippet(rawBody, this._apiKey)}`);
      }

      const choiceContent = data?.choices?.[0]?.message?.content;
      const reply = Array.isArray(choiceContent)
        ? choiceContent.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('')
        : String(choiceContent ?? '');

      const apiIn = extractFiniteNonNeg(data?.usage?.prompt_tokens);
      const apiOut = extractFiniteNonNeg(data?.usage?.completion_tokens);
      const hasUsage = apiIn !== null && apiOut !== null;
      const promptChars = finalMessages.reduce((acc, m) => acc + String(m.content || '').length, 0);

      return {
        reply,
        usage: {
          inputTokens: hasUsage ? apiIn : estimateTokens(promptChars),
          outputTokens: hasUsage ? apiOut : estimateTokens(reply),
          exact: hasUsage,
        },
        wallClockMs,
        provider: this.name,
        model: String(model || data?.model || 'unknown'),
      };
    }

    throw lastError || new Error(`${this.name} call failed.`);
  }
}
