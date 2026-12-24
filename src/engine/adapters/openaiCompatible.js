/**
 * Zero-dependency OpenAI-compatible chat-completions adapter for
 * DiscussingRoomEngine (works with Ollama, vLLM, LM Studio, llama.cpp server,
 * and hosted OpenAI-compatible APIs using Node.js 20+ built-in fetch).
 *
 * Security guarantee: API keys are read from options or OPENAI_API_KEY and are
 * NEVER logged, returned, or embedded inside thrown error messages.
 */

const DEFAULT_BASE_URL = 'http://127.0.0.1:11434/v1';
const DEFAULT_SYSTEM_PROMPT =
  'You are a careful reasoning and software engineering agent. Follow the requested JSON output format strictly.';

function extractFiniteNonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

function sanitizeSnippet(text, apiKey) {
  let s = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  if (apiKey && s.includes(apiKey)) {
    s = s.split(apiKey).join('[REDACTED]');
  }
  return s;
}

export function createOpenAICompatibleAdapter(options = {}) {
  const baseUrl = String(options.baseUrl || process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const apiKey = String(options.apiKey ?? process.env.OPENAI_API_KEY ?? '');
  const temperature = options.temperature ?? 0;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 120000;
  const systemPrompt = String(options.systemPrompt || DEFAULT_SYSTEM_PROMPT);
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (typeof fetchImpl !== 'function') {
    throw new Error('createOpenAICompatibleAdapter requires Node.js 20+ with global fetch (or a custom fetchImpl).');
  }

  return {
    baseUrl,
    async call({ model, prompt }) {
      const url = `${baseUrl}/chat/completions`;
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const t0 = Date.now();
      let res;
      let rawBody = '';
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            temperature,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: String(prompt ?? '') },
            ],
          }),
          signal: controller.signal,
        });
        rawBody = await res.text();
      } catch (err) {
        const msg = err?.name === 'AbortError'
          ? `OpenAI-compatible request timed out after ${timeoutMs}ms`
          : `OpenAI-compatible request failed: ${sanitizeSnippet(err?.message || err, apiKey)}`;
        throw new Error(msg);
      } finally {
        clearTimeout(timer);
      }

      const wallClockMs = Date.now() - t0;
      if (!res.ok) {
        throw new Error(`OpenAI-compatible API HTTP ${res.status}: ${sanitizeSnippet(rawBody, apiKey)}`);
      }

      let data;
      try {
        data = JSON.parse(rawBody);
      } catch {
        throw new Error(`OpenAI-compatible API returned invalid JSON: ${sanitizeSnippet(rawBody, apiKey)}`);
      }

      const choiceContent = data?.choices?.[0]?.message?.content;
      const reply = Array.isArray(choiceContent)
        ? choiceContent.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('')
        : String(choiceContent ?? '');

      const inputTokens = extractFiniteNonNeg(data?.usage?.prompt_tokens);
      const outputTokens = extractFiniteNonNeg(data?.usage?.completion_tokens);
      const hasUsage = inputTokens !== null && outputTokens !== null;

      return {
        reply,
        wallClockMs,
        ...(hasUsage ? { inputTokens, outputTokens } : {}),
        tokenCountingMethod: hasUsage ? 'api_usage' : 'char_estimate',
      };
    },
  };
}
