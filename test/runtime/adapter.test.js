import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OpenAICompatibleProvider } from '../../src/runtime/adapters/openaiCompatible.js';
import { CliCommandProvider } from '../../src/runtime/adapters/cliProvider.js';
import { CallbackProvider } from '../../src/runtime/adapters/callbackProvider.js';
import { MockScriptedProvider } from '../../src/runtime/adapters/mockProvider.js';
import { ModelRouter, TIER_LADDER } from '../../src/runtime/adapters/router.js';
import { RuntimeTelemetry } from '../../src/runtime/telemetry.js';
import {
  resolveModelCatalog,
  extractModelVersion,
  isUnsupportedModelError,
  createCodexProvider,
  createAntigravityCliProvider,
  createClaudeCliProvider,
  createAutoRouter,
} from '../../src/runtime/discovery.js';
import { SharedMemoryPool } from '../../src/runtime/memoryPool.js';

test('OpenAICompatibleProvider: retries 429, extracts exact usage, redacts API keys in errors', async () => {
  let attempts = 0;
  const fakeKey = 'sk-super-secret-test-key-123';
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://example.invalid/v1',
    apiKey: fakeKey,
    maxRetries: 2,
    retryBaseMs: 10,
    fetchImpl: async () => {
      attempts += 1;
      if (attempts === 1) {
        return { ok: false, status: 429, text: async () => `rate limit for ${fakeKey}` };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' } }],
            usage: { prompt_tokens: 120, completion_tokens: 30 },
          }),
      };
    },
  });

  const res = await provider.call({ model: 'gpt-test', prompt: 'hello' });
  assert.equal(attempts, 2);
  assert.equal(res.reply, '{"ok":true}');
  assert.deepEqual(res.usage, { inputTokens: 120, outputTokens: 30, exact: true });

  const failProvider = new OpenAICompatibleProvider({
    baseUrl: 'https://example.invalid/v1',
    apiKey: fakeKey,
    maxRetries: 0,
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      text: async () => `bad key ${fakeKey}`,
    }),
  });
  await assert.rejects(
    () => failProvider.call({ model: 'gpt-test', prompt: 'hi' }),
    (err) => {
      assert.equal(err.message.includes(fakeKey), false);
      assert.ok(err.message.includes('[REDACTED]'));
      return true;
    },
  );
});

test('CliCommandProvider: executes real subprocess reading stdin cleanly', async () => {
  const provider = new CliCommandProvider({
    name: 'node_echo',
    command: process.execPath,
    args: ['-e', 'const fs=require("fs"); const inp=fs.readFileSync(0,"utf8"); process.stdout.write(JSON.stringify({echo:inp.trim()}));'],
  });
  const res = await provider.call({ model: 'sub-cli', prompt: 'ping-discussing-room' });
  assert.equal(JSON.parse(res.reply).echo, 'ping-discussing-room');
  assert.equal(res.usage.exact, false);
  assert.ok(res.usage.inputTokens > 0);
});

test('CallbackProvider + ModelRouter: routes tiers and computes weighted cost', async () => {
  const fast = new MockScriptedProvider({ responses: ['fast-reply'] });
  const strong = new CallbackProvider({
    name: 'subagent_cb',
    handler: async () => ({ reply: 'strong-reply', inputTokens: 100, outputTokens: 50 }),
  });

  const router = new ModelRouter({
    fast: { provider: fast, model: 'small', weight: 1 },
    strong: { provider: strong, model: 'large', weight: 10 },
  });

  const r1 = await router.call({ tier: 'fast', prompt: 'a' });
  const r2 = await router.call({ tier: 'strong', prompt: 'b' });
  assert.equal(r1.reply, 'fast-reply');
  assert.equal(r2.reply, 'strong-reply');
  assert.equal(r2.weightedCost, 1500);
});

test('RuntimeTelemetry: rejects trajectoryPath inside historical logs/', () => {
  assert.throws(() => new RuntimeTelemetry({ trajectoryPath: 'logs/traj.jsonl' }), /logs\//i);
});

test('ModelRouter: multi-family routing and automatic cross-family fallback on failure', async () => {
  const brokenCodex = new MockScriptedProvider({
    name: 'codex_fail',
    handler: () => {
      throw new Error('simulated CLI outage');
    },
  });
  const healthyClaude = new MockScriptedProvider({
    name: 'claude_ok',
    handler: (req) => ({ reply: `fallback:${req.model}:${req.tier}`, inputTokens: 10, outputTokens: 5 }),
  });

  const router = new ModelRouter();
  router.registerFamily('codex', {
    fast: { provider: brokenCodex, model: 'gpt-6.1-sol', weight: 1 },
    strong: { provider: brokenCodex, model: 'gpt-6.3-astra', weight: 10 },
  });
  router.registerFamily('claude', {
    fast: { provider: healthyClaude, model: 'claude-haiku-5-5', weight: 1 },
    strong: { provider: healthyClaude, model: 'claude-opus-5-5', weight: 10 },
  });

  assert.deepEqual(router.listFamilies(), ['codex', 'claude']);
  const res = await router.call({ tier: 'fast', providerFamily: 'codex', prompt: 'hi' });
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.providerFamily, 'claude');
  assert.equal(res.model, 'claude-haiku-5-5');
  assert.equal(res.reply, 'fallback:claude-haiku-5-5:fast');
});

test('resolveModelCatalog: 5-rung latest-first ladder, version-safe manifest merge (no downgrade), and user overrides', () => {
  assert.deepEqual(extractModelVersion('gpt-6.2-sol'), [6, 2]);
  assert.deepEqual(extractModelVersion('claude-opus-5-5'), [5, 5]);
  assert.deepEqual(extractModelVersion('gemini-3.8-flash-low'), [3, 8]);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-cat-'));
  const manifestPath = path.join(tmpDir, 'model-manifest.json');
  const newerManifestPath = path.join(tmpDir, 'model-manifest-newer.json');
  const userPath = path.join(tmpDir, 'models.json');
  try {
    // Older manifest containing 6.1-sol must NOT downgrade built-in 6.2-sol
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        manifest: {
          providers: {
            codex: {
              defaults: { chat: 'gpt-6.3-astra' },
              models: [
                { slug: 'gpt-6.3-astra', status: 'current' },
                { slug: 'gpt-6.1-sol', status: 'current' },
                { slug: 'gpt-5.4-mini', status: 'legacy' },
              ],
            },
            claudeAgent: {
              models: [
                { slug: 'claude-opus-5-5', status: 'current' },
                { slug: 'claude-sonnet-5-5', status: 'current' },
                { slug: 'claude-haiku-5-5', status: 'current' },
              ],
            },
            antigravity: {
              models: [
                { slug: 'gemini-4-carbon', status: 'current' },
                { slug: 'gemini-4-argon', status: 'current' },
                { slug: 'gemini-3.8-flash-high', status: 'current' },
                { slug: 'gemini-3.8-flash-medium', status: 'current' },
                { slug: 'gemini-3.8-flash-low', status: 'current' },
              ],
            },
          },
        },
      }),
      'utf8',
    );

    const fromStale = resolveModelCatalog({ manifestPath, userCatalogPath: userPath });
    assert.deepEqual(fromStale.tierLadder, TIER_LADDER);
    assert.equal(fromStale.catalog.codex.eco.model, 'gpt-6.2-sol');
    assert.equal(fromStale.catalog.codex.eco.effort, 'low');
    assert.equal(fromStale.catalog.codex.fast.effort, 'medium');
    assert.equal(fromStale.catalog.codex.balanced.effort, 'high');
    assert.equal(fromStale.catalog.codex.deep.model, 'gpt-6.3-astra');
    assert.equal(fromStale.catalog.codex.frontier.effort, 'high');
    assert.equal(fromStale.catalog.claude.eco.model, 'claude-haiku-5-5');
    assert.equal(fromStale.catalog.claude.balanced.model, 'claude-sonnet-5-5');
    assert.equal(fromStale.catalog.claude.deep.model, 'claude-opus-5-5');
    // Stale manifest listing argon / 3.8-flash MUST NOT overwrite real Hydrogen/Helium/Neon/Carbon lineup
    assert.equal(fromStale.catalog.agy.eco.model, 'gemini-4-hydrogen');
    assert.equal(fromStale.catalog.agy.fast.model, 'gemini-helium');
    assert.equal(fromStale.catalog.agy.balanced.model, 'gemini-helium');
    assert.equal(fromStale.catalog.agy.deep.model, 'gemini-4-neon');
    assert.equal(fromStale.catalog.agy.frontier.model, 'gemini-4-carbon');
    assert.ok(!JSON.stringify(fromStale.catalog).includes('gpt-5-mini'));
    assert.ok(!JSON.stringify(fromStale.catalog).includes('6.1-sol'));
    assert.ok(!JSON.stringify(fromStale.catalog).includes('argon'));
    assert.ok(!JSON.stringify(fromStale.catalog).includes('3.8-flash'));

    // Newer manifest containing 6.4-sol MUST auto-upgrade
    fs.writeFileSync(
      newerManifestPath,
      JSON.stringify({
        manifest: {
          providers: {
            codex: {
              models: [{ slug: 'gpt-6.4-sol', status: 'current' }],
            },
          },
        },
      }),
      'utf8',
    );
    const fromNewer = resolveModelCatalog({ manifestPath: newerManifestPath, userCatalogPath: userPath });
    assert.equal(fromNewer.catalog.codex.eco.model, 'gpt-6.4-sol');
    assert.equal(fromNewer.catalog.codex.balanced.model, 'gpt-6.4-sol');

    // User override pins exact model + effort cleanly (including legacy alias `mid`)
    fs.writeFileSync(
      userPath,
      JSON.stringify({
        codex: { mid: { model: 'gpt-6.2-sol', effort: 'medium' } },
        claude: { deep: { model: 'claude-opus-5-5', effort: 'medium' } },
      }),
      'utf8',
    );
    const overridden = resolveModelCatalog({ manifestPath, userCatalogPath: userPath });
    assert.equal(overridden.catalog.codex.balanced.model, 'gpt-6.2-sol');
    assert.equal(overridden.catalog.codex.balanced.effort, 'medium');
    assert.equal(overridden.catalog.claude.deep.effort, 'medium');

    // ModelRouter maps legacy aliases `mid` / `strong` onto 5-rung ladder
    const dummy = new MockScriptedProvider({ responses: ['ok'] });
    const r = new ModelRouter();
    r.registerFamily('codex', {
      eco: { provider: dummy, model: 'gpt-6.2-sol', effort: 'low' },
      balanced: { provider: dummy, model: 'gpt-6.2-sol', effort: 'high' },
      frontier: { provider: dummy, model: 'gpt-6.3-astra', effort: 'high' },
    });
    assert.equal(r.resolve('mid', 'codex').tier, 'balanced');
    assert.equal(r.resolve('strong', 'codex').tier, 'frontier');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('CLI providers: self-heal on unsupported model error by retrying once without -m/--model', async () => {
  assert.equal(isUnsupportedModelError('Error: The model `gpt-5-mini` does not exist or is not supported.'), true);

  const codexCalls = [];
  const codex = createCodexProvider({
    cliPath: 'codex',
    model: 'bad-old-model',
    reasoningEffort: 'low',
    spawnImpl: async ({ args }) => {
      codexCalls.push(args);
      if (args.includes('-m')) {
        return { exitCode: 1, stdout: '', stderr: 'Error: model bad-old-model is not supported', timedOut: false };
      }
      return { exitCode: 0, stdout: '{"ok":"codex-default"}', stderr: '', timedOut: false };
    },
  });
  const c1 = await codex.call({ prompt: 'hello' });
  assert.equal(c1.modelFallbackUsed, true);
  assert.equal(c1.model, 'cli-default');
  assert.equal(codexCalls.length, 2);
  assert.ok(codexCalls[0].includes('-m'));
  assert.equal(codexCalls[1].includes('-m'), false);

  // Subsequent call skips known rejected slug immediately (1 call, no -m)
  const c2 = await codex.call({ prompt: 'again' });
  assert.equal(c2.modelFallbackUsed, true);
  assert.equal(codexCalls.length, 3);
  assert.equal(codexCalls[2].includes('-m'), false);

  const claudeCalls = [];
  const claude = createClaudeCliProvider({
    cliPath: 'claude',
    model: 'legacy-bad-claude',
    effort: 'medium',
    spawnImpl: async ({ args }) => {
      claudeCalls.push(args);
      if (args.includes('--model')) {
        return { exitCode: 1, stdout: '', stderr: 'Invalid model: legacy-bad-claude', timedOut: false };
      }
      return { exitCode: 0, stdout: 'claude-ok', stderr: '', timedOut: false };
    },
  });
  const cl1 = await claude.call({ prompt: 'hi' });
  assert.equal(cl1.modelFallbackUsed, true);
  assert.equal(cl1.reply, 'claude-ok');
  assert.equal(claudeCalls.length, 2);
  assert.ok(claudeCalls[0].includes('--effort'));
  assert.equal(claudeCalls[1].includes('--model'), false);

  const agyCalls = [];
  const agy = createAntigravityCliProvider({
    cliPath: 'agy.exe',
    model: 'gemini-helium',
    effort: 'low',
    spawnImpl: async ({ args }) => {
      agyCalls.push(args);
      if (args.includes('--model')) {
        return { exitCode: 1, stdout: '', stderr: 'Error: unknown model gemini-helium', timedOut: false };
      }
      return { exitCode: 0, stdout: 'agy-ok', stderr: '', timedOut: false };
    },
  });
  const a1 = await agy.call({ prompt: 'hi agy' });
  assert.equal(a1.modelFallbackUsed, true);
  assert.equal(a1.reply, 'agy-ok');
  assert.equal(agyCalls.length, 2);
  assert.ok(agyCalls[0].includes('-p'));
  assert.ok(agyCalls[0].includes('--model'));
  assert.ok(agyCalls[0].includes('--effort'));
  assert.equal(agyCalls[0].includes('--headless'), false);
  assert.equal(agyCalls[1].includes('--model'), false);
});

test('createAutoRouter: persists newly retired models in SharedMemoryPool and pre-skips them next time', async () => {
  const pool = new SharedMemoryPool();
  pool.markModelRejected({ family: 'codex', model: 'gpt-6.2-sol', reason: 'pre-retired' });
  const seen = [];
  const auto = createAutoRouter({
    discovered: { clis: { codex: 'codex.cmd' }, browsers: {}, modelCatalog: resolveModelCatalog() },
    preferred: ['codex'],
    memoryPool: pool,
    spawnImpl: async ({ args }) => {
      seen.push(args);
      if (args.includes('gpt-6.3-astra')) {
        return { exitCode: 1, stdout: '', stderr: 'Error: model gpt-6.3-astra is unsupported', timedOut: false };
      }
      return { exitCode: 0, stdout: 'ok-default', stderr: '', timedOut: false };
    },
  });

  // eco uses gpt-6.2-sol which is pre-retired -> should skip -m immediately
  const r1 = await auto.router.call({ tier: 'eco', providerFamily: 'codex', prompt: 'hi' });
  assert.equal(r1.modelFallbackUsed, true);
  assert.equal(seen[0].includes('-m'), false);

  // frontier uses gpt-6.3-astra -> fails once, auto-retires into memoryPool, retries without -m
  const r2 = await auto.router.call({ tier: 'frontier', providerFamily: 'codex', prompt: 'deep' });
  assert.equal(r2.modelFallbackUsed, true);
  assert.equal(pool.isModelRetired('codex', 'gpt-6.3-astra'), true);
});
