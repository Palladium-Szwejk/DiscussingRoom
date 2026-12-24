/**
 * Local subscription CLI & browser auto-discovery, 5-rung latest-first
 * supported-model catalog resolution (version-safe merge — never downgrades newer
 * models from a stale cached manifest), and self-healing CLI wrappers.
 *
 * Reads ONLY non-secret model catalog JSONs (optional ~/.t3/userdata/model-manifest.json
 * and .discussing-room/models.json). Never reads credential/auth files or personal secrets.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { OpenAICompatibleProvider, estimateTokens } from './adapters/openaiCompatible.js';
import { ModelRouter, TIER_LADDER, DEFAULT_TIER_WEIGHTS } from './adapters/router.js';

const IS_WIN = process.platform === 'win32';

/**
 * Built-in 5-rung latest-first ladder (2026-12):
 *   eco      -> cheapest latest / low-effort starting rung
 *   fast     -> latest model, fast / low-medium effort
 *   balanced -> latest model, medium-high effort
 *   deep     -> flagship model, medium effort
 *   frontier -> flagship model, high effort
 */
const DEFAULT_MODEL_CATALOG = {
  codex: {
    eco: { model: 'gpt-6.2-sol', effort: 'low' },
    fast: { model: 'gpt-6.2-sol', effort: 'medium' },
    balanced: { model: 'gpt-6.2-sol', effort: 'high' },
    deep: { model: 'gpt-6.3-astra', effort: 'medium' },
    frontier: { model: 'gpt-6.3-astra', effort: 'high' },
  },
  claude: {
    eco: { model: 'claude-haiku-5-5', effort: 'low' },
    fast: { model: 'claude-sonnet-5-5', effort: 'low' },
    balanced: { model: 'claude-sonnet-5-5', effort: 'medium' },
    deep: { model: 'claude-opus-5-5', effort: 'medium' },
    frontier: { model: 'claude-opus-5-5', effort: 'high' },
  },
  agy: {
    eco: { model: 'gemini-4-hydrogen', effort: 'low' },
    fast: { model: 'gemini-helium', effort: 'low' },
    balanced: { model: 'gemini-helium', effort: 'medium' },
    deep: { model: 'gemini-4-neon', effort: 'medium' },
    frontier: { model: 'gemini-4-carbon', effort: 'high' },
  },
  gemini: {
    eco: { model: 'gemini-4-hydrogen', effort: 'low' },
    fast: { model: 'gemini-helium', effort: 'low' },
    balanced: { model: 'gemini-helium', effort: 'medium' },
    deep: { model: 'gemini-4-neon', effort: 'medium' },
    frontier: { model: 'gemini-4-carbon', effort: 'high' },
  },
};

function fileExistsSafe(p) {
  try {
    return Boolean(p) && fs.existsSync(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function readJsonSafe(p) {
  try {
    if (!fileExistsSafe(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function cloneCatalog(cat) {
  return JSON.parse(JSON.stringify(cat));
}

function normalizeModelSpec(spec, fallback = { model: '', effort: undefined }) {
  if (typeof spec === 'string' && spec.trim()) {
    return { model: spec.trim(), ...(fallback.effort ? { effort: fallback.effort } : {}) };
  }
  if (spec && typeof spec === 'object') {
    const model = typeof spec.model === 'string' && spec.model.trim() ? spec.model.trim() : fallback.model;
    const effort =
      typeof spec.effort === 'string' && spec.effort.trim() ? spec.effort.trim() : fallback.effort;
    return { model, ...(effort ? { effort } : {}) };
  }
  return { ...fallback };
}

/**
 * Extracts a comparable numeric version tuple from a model slug.
 * Examples:
 *   "gpt-6.2-sol"         -> [6, 2]
 *   "gpt-6.1-sol"         -> [6, 1]
 *   "gpt-6.3-astra"       -> [6, 3]
 *   "claude-opus-5-5"     -> [5, 5]
 *   "gemini-3.8-flash-low"-> [3, 8]
 *   "gemini-4-carbon"     -> [4, 0]
 */
export function extractModelVersion(slug) {
  const s = String(slug || '');
  const dotMatch = s.match(/(\d+)\.(\d+)/);
  if (dotMatch) return [Number(dotMatch[1]), Number(dotMatch[2])];
  const dashMatch = s.match(/-(\d+)-(\d+)(?:-|$)/);
  if (dashMatch) return [Number(dashMatch[1]), Number(dashMatch[2])];
  const singleMatch = s.match(/(?:^|[-_])(\d+)(?:[-_]|$)/);
  if (singleMatch) return [Number(singleMatch[1]), 0];
  return [0, 0];
}

function compareVersions(a, b) {
  if (a[0] !== b[0]) return a[0] - b[0];
  return a[1] - b[1];
}

function pickHighestVersion(slugs, pattern) {
  const matches = slugs.filter((s) => pattern.test(s));
  if (matches.length === 0) return null;
  matches.sort((a, b) => compareVersions(extractModelVersion(b), extractModelVersion(a)));
  return matches[0];
}

/**
 * Replaces `currentSpec.model` with `candidateSlug` ONLY if the candidate's
 * version is greater than or equal to the current model version (prevents a stale
 * cached manifest from downgrading newer models like `gpt-6.2-sol` -> `gpt-6.1-sol`).
 */
function upgradeIfNewerOrEqual(currentModel, candidateSlug) {
  if (!candidateSlug) return currentModel;
  const curV = extractModelVersion(currentModel);
  const candV = extractModelVersion(candidateSlug);
  return compareVersions(candV, curV) >= 0 ? candidateSlug : currentModel;
}

/**
 * Detects CLI stderr/stdout messages indicating a requested model slug is unsupported.
 */
export function isUnsupportedModelError(text) {
  return /model.{0,40}(not\s+(found|supported|available|exist)|unsupported|invalid|unknown)|unknown\s+model|invalid\s+model|does\s+not\s+exist/i.test(
    String(text || ''),
  );
}

/**
 * Resolves the 5-rung latest-first model catalog using 3 layers (highest wins):
 *   1. User override JSON (`.discussing-room/models.json`)
 *   2. Live local T3 model manifest (`~/.t3/userdata/model-manifest.json`), version-safe merge
 *   3. Built-in 2026-12 latest-first defaults (gpt-6.2-sol / gpt-6.3-astra / claude-*-5-5 / gemini-3.8-flash-* / gemini-4-*)
 */
export function resolveModelCatalog({ manifestPath = null, userCatalogPath = null } = {}) {
  const catalog = cloneCatalog(DEFAULT_MODEL_CATALOG);
  const sources = ['builtin-latest-2026-12'];
  const supportedLists = {
    codex: [],
    claude: [],
    agy: [],
    gemini: [],
  };

  // Layer 2: Version-safe merge from non-secret local model manifest
  const defaultManifestPath = path.join(os.homedir(), '.t3', 'userdata', 'model-manifest.json');
  const manifestData = readJsonSafe(manifestPath || defaultManifestPath);
  const providers = manifestData?.manifest?.providers || manifestData?.providers || null;
  if (providers && typeof providers === 'object') {
    let appliedManifest = false;
    const getCurrentSlugs = (providerKey) => {
      const models = providers[providerKey]?.models;
      if (!Array.isArray(models)) return [];
      const current = models
        .filter((m) => m && m.status === 'current' && typeof m.slug === 'string')
        .map((m) => m.slug);
      return current.length > 0
        ? current
        : models.filter((m) => m && typeof m.slug === 'string').map((m) => m.slug);
    };

    const codexSlugs = getCurrentSlugs('codex');
    if (codexSlugs.length > 0) {
      supportedLists.codex = codexSlugs;
      const latestSol = pickHighestVersion(codexSlugs, /sol/i) || pickHighestVersion(codexSlugs, /luna/i);
      const latestAstra = pickHighestVersion(codexSlugs, /astra/i) || providers.codex?.defaults?.chat;
      if (latestSol) {
        catalog.codex.eco.model = upgradeIfNewerOrEqual(catalog.codex.eco.model, latestSol);
        catalog.codex.fast.model = upgradeIfNewerOrEqual(catalog.codex.fast.model, latestSol);
        catalog.codex.balanced.model = upgradeIfNewerOrEqual(catalog.codex.balanced.model, latestSol);
      }
      if (latestAstra) {
        catalog.codex.deep.model = upgradeIfNewerOrEqual(catalog.codex.deep.model, latestAstra);
        catalog.codex.frontier.model = upgradeIfNewerOrEqual(catalog.codex.frontier.model, latestAstra);
      }
      appliedManifest = true;
    }

    const claudeSlugs = getCurrentSlugs('claudeAgent');
    if (claudeSlugs.length > 0) {
      supportedLists.claude = claudeSlugs;
      const latestHaiku = pickHighestVersion(claudeSlugs, /haiku/i);
      const latestSonnet = pickHighestVersion(claudeSlugs, /sonnet/i);
      const latestOpus = pickHighestVersion(claudeSlugs, /opus/i) || pickHighestVersion(claudeSlugs, /fable/i);
      if (latestHaiku) catalog.claude.eco.model = upgradeIfNewerOrEqual(catalog.claude.eco.model, latestHaiku);
      if (latestSonnet) {
        catalog.claude.fast.model = upgradeIfNewerOrEqual(catalog.claude.fast.model, latestSonnet);
        catalog.claude.balanced.model = upgradeIfNewerOrEqual(catalog.claude.balanced.model, latestSonnet);
      }
      if (latestOpus) {
        catalog.claude.deep.model = upgradeIfNewerOrEqual(catalog.claude.deep.model, latestOpus);
        catalog.claude.frontier.model = upgradeIfNewerOrEqual(catalog.claude.frontier.model, latestOpus);
      }
      appliedManifest = true;
    }

    const agySlugs = getCurrentSlugs('antigravity');
    if (agySlugs.length > 0) {
      supportedLists.agy = agySlugs;
      supportedLists.gemini = agySlugs;
      // Only match current real Antigravity families (hydrogen / helium / neon / carbon);
      // ignore retired argon / 3.8-flash entries inside stale cached manifests.
      const hydrogen = pickHighestVersion(agySlugs, /hydrogen/i);
      const helium = pickHighestVersion(agySlugs, /helium/i);
      const neon = pickHighestVersion(agySlugs, /neon/i);
      const carbon = pickHighestVersion(agySlugs, /carbon/i);
      if (hydrogen) catalog.agy.eco.model = upgradeIfNewerOrEqual(catalog.agy.eco.model, hydrogen);
      if (helium) {
        catalog.agy.fast.model = upgradeIfNewerOrEqual(catalog.agy.fast.model, helium);
        catalog.agy.balanced.model = upgradeIfNewerOrEqual(catalog.agy.balanced.model, helium);
      }
      if (neon) catalog.agy.deep.model = upgradeIfNewerOrEqual(catalog.agy.deep.model, neon);
      if (carbon) catalog.agy.frontier.model = upgradeIfNewerOrEqual(catalog.agy.frontier.model, carbon);
      catalog.gemini = cloneCatalog(catalog.agy);
      appliedManifest = true;
    }

    if (appliedManifest) {
      sources.push(String(manifestPath || defaultManifestPath));
    }
  }

  // Layer 1: Optional user override catalog (`.discussing-room/models.json`)
  const defaultUserPath = path.resolve(process.cwd(), '.discussing-room', 'models.json');
  const userOverrides = readJsonSafe(userCatalogPath || defaultUserPath);
  if (userOverrides && typeof userOverrides === 'object') {
    let appliedUser = false;
    const aliasMap = { mid: 'balanced', strong: 'frontier' };
    for (const fam of ['codex', 'claude', 'agy', 'gemini']) {
      if (!userOverrides[fam] || typeof userOverrides[fam] !== 'object') continue;
      for (const [rawTier, val] of Object.entries(userOverrides[fam])) {
        const tier = aliasMap[rawTier] || rawTier;
        if (TIER_LADDER.includes(tier) && val !== undefined) {
          catalog[fam][tier] = normalizeModelSpec(val, catalog[fam][tier]);
          appliedUser = true;
        }
      }
    }
    if (appliedUser) {
      sources.push(String(userCatalogPath || defaultUserPath));
    }
  }

  return { catalog, sources, supportedLists, tierLadder: [...TIER_LADDER] };
}

/**
 * Finds an executable on PATH (and common Windows locations for browsers/CLIs).
 */
export function findExecutable(name, extraCandidates = []) {
  const pathEnv = String(process.env.PATH || '');
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = IS_WIN ? ['.exe', '.cmd', '.bat', ''] : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${name}${ext}`);
      if (fileExistsSafe(candidate)) {
        return candidate;
      }
    }
  }

  for (const c of extraCandidates) {
    if (fileExistsSafe(c)) return c;
  }
  return null;
}

/**
 * Spawns a CLI tool safely without shell injection.
 * On Windows, `.cmd` / `.bat` shims are invoked via `cmd.exe /d /s /c`.
 */
export function spawnCliTool({ commandPath, args = [], stdinText = '', timeoutMs = 120000, env = {} }) {
  const isBatch = IS_WIN && /\.(cmd|bat)$/i.test(String(commandPath || ''));
  const execCmd = isBatch ? (process.env.ComSpec || 'cmd.exe') : commandPath;
  const execArgs = isBatch ? ['/d', '/s', '/c', commandPath, ...args] : [...args];

  const cleanEnv = { ...process.env, ...env };
  delete cleanEnv.NODE_TEST_CONTEXT;
  delete cleanEnv.NODE_TEST_IPC;

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(execCmd, execArgs, {
        env: cleanEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      reject(err);
      return;
    }

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, exitCode: code ?? 1, timedOut });
    });

    if (stdinText !== null && stdinText !== undefined) {
      child.stdin.write(String(stdinText), 'utf8');
    }
    child.stdin.end();
  });
}

/**
 * Scans local machine for usable AI CLI tools, browsers, and resolved 5-rung model catalog.
 */
export function discoverLocalTools({ manifestPath = null, userCatalogPath = null } = {}) {
  const agyExtras = IS_WIN
    ? [
        path.join(process.env.LOCALAPPDATA || '', 'agy', 'bin', 'agy.exe'),
        path.join(process.env.USERPROFILE || '', 'AppData', 'Local', 'agy', 'bin', 'agy.exe'),
      ]
    : [path.join(os.homedir(), '.local', 'bin', 'agy'), '/usr/local/bin/agy'];

  const clis = {
    codex: findExecutable('codex'),
    agy: findExecutable('agy', agyExtras),
    gemini: findExecutable('gemini'),
    claude: findExecutable('claude'),
    ollama: findExecutable('ollama'),
  };

  const chromeExtras = IS_WIN
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      ]
    : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

  const edgeExtras = IS_WIN
    ? [
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : ['/usr/bin/microsoft-edge'];

  const browsers = {
    chrome: findExecutable('chrome', chromeExtras),
    edge: findExecutable('msedge', edgeExtras),
  };

  const availableCliNames = Object.entries(clis)
    .filter(([, p]) => Boolean(p))
    .map(([k]) => k);

  const modelCatalog = resolveModelCatalog({ manifestPath, userCatalogPath });

  return {
    clis,
    browsers,
    availableCliNames,
    preferredBrowser: browsers.chrome || browsers.edge || null,
    modelCatalog,
    summary: `Found ${availableCliNames.length} CLI tool(s): ${availableCliNames.join(', ') || 'none'}; browser=${browsers.chrome ? 'chrome' : browsers.edge ? 'edge' : 'none'}`,
  };
}

/**
 * Wraps OpenAI Codex CLI (`codex exec`) with dynamic effort & self-healing fallback.
 */
export function createCodexProvider({
  cliPath,
  model = 'gpt-6.2-sol',
  reasoningEffort = 'low',
  timeoutMs = 120000,
  spawnImpl = spawnCliTool,
  rejectedModels = new Set(),
  onModelRejected = null,
} = {}) {
  if (!cliPath) throw new Error('createCodexProvider requires cliPath.');
  return {
    name: 'codex_cli',
    async call({ model: reqModel, effort: reqEffort, systemPrompt = '', prompt = '', timeoutMs: reqTimeout }) {
      const combined = systemPrompt ? `${systemPrompt}\n\n${prompt}` : String(prompt || '');
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-codex-'));
      const outFile = path.join(tmpDir, 'last_message.txt');
      const desiredModel = reqModel || model;
      const useEffort = reqEffort || reasoningEffort;
      const t0 = Date.now();

      const buildArgs = (modelArg) => [
        'exec',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        ...(modelArg ? ['-m', modelArg] : []),
        ...(useEffort ? ['-c', `model_reasoning_effort=${useEffort}`] : []),
        '-o',
        outFile,
        '-',
      ];

      try {
        let modelArg = desiredModel && !rejectedModels.has(desiredModel) ? desiredModel : null;
        let modelFallbackUsed = Boolean(desiredModel && !modelArg);
        let res = await spawnImpl({
          commandPath: cliPath,
          args: buildArgs(modelArg),
          stdinText: combined,
          timeoutMs: reqTimeout || timeoutMs,
        });

        if (res.timedOut) throw new Error(`codex_cli timed out after ${reqTimeout || timeoutMs}ms`);
        if (res.exitCode !== 0 && modelArg && isUnsupportedModelError(`${res.stderr}\n${res.stdout}`)) {
          rejectedModels.add(modelArg);
          if (typeof onModelRejected === 'function') {
            onModelRejected(modelArg, `${res.stderr || res.stdout}`.replace(/\s+/g, ' ').trim().slice(0, 160));
          }
          modelArg = null;
          modelFallbackUsed = true;
          res = await spawnImpl({
            commandPath: cliPath,
            args: buildArgs(null),
            stdinText: combined,
            timeoutMs: reqTimeout || timeoutMs,
          });
          if (res.timedOut) throw new Error(`codex_cli timed out after ${reqTimeout || timeoutMs}ms`);
        }

        if (res.exitCode !== 0) {
          throw new Error(`codex_cli exited ${res.exitCode}: ${(res.stderr || res.stdout).replace(/\s+/g, ' ').trim().slice(0, 220)}`);
        }
        const reply = fileExistsSafe(outFile) ? fs.readFileSync(outFile, 'utf8').trim() : res.stdout.trim();
        return {
          reply,
          usage: {
            inputTokens: estimateTokens(combined),
            outputTokens: estimateTokens(reply),
            exact: false,
          },
          wallClockMs: Date.now() - t0,
          provider: 'codex_cli',
          model: modelArg || 'cli-default',
          effort: useEffort || null,
          ...(modelFallbackUsed ? { modelFallbackUsed: true } : {}),
        };
      } finally {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        } catch {
          // ignore cleanup
        }
      }
    },
  };
}

/**
 * Wraps Antigravity headless CLI (`agy -p <prompt> --model <id> --effort <level>`)
 * per official antigravity.google docs, with self-healing fallback if `--model` or
 * `--effort` is rejected.
 */
export function createAntigravityCliProvider({
  cliPath,
  model = 'gemini-helium',
  effort = 'low',
  args = null,
  timeoutMs = 120000,
  spawnImpl = spawnCliTool,
  rejectedModels = new Set(),
  onModelRejected = null,
} = {}) {
  if (!cliPath) throw new Error('createAntigravityCliProvider requires cliPath.');
  return {
    name: 'agy_cli',
    async call({ model: reqModel, effort: reqEffort, systemPrompt = '', prompt = '', timeoutMs: reqTimeout }) {
      const combined = systemPrompt ? `${systemPrompt}\n\n${prompt}` : String(prompt || '');
      const desiredModel = reqModel || model;
      const useEffort = reqEffort || effort;
      const useArgPrompt = combined.length <= 6000;
      const promptArg = useArgPrompt ? combined : 'Follow the full instructions provided on stdin.';
      const stdinText = useArgPrompt ? '' : combined;
      const t0 = Date.now();
      const buildArgs = (modelArg, effortArg) =>
        Array.isArray(args)
          ? [...args]
          : [
              '-p',
              promptArg,
              ...(modelArg ? ['--model', modelArg] : []),
              ...(effortArg ? ['--effort', effortArg] : []),
            ];

      let modelArg = desiredModel && !rejectedModels.has(desiredModel) ? desiredModel : null;
      let effortArg = useEffort || null;
      let modelFallbackUsed = Boolean(desiredModel && !modelArg);
      let res = await spawnImpl({
        commandPath: cliPath,
        args: buildArgs(modelArg, effortArg),
        stdinText,
        timeoutMs: reqTimeout || timeoutMs,
      });

      if (res.timedOut) throw new Error(`agy_cli timed out after ${reqTimeout || timeoutMs}ms`);
      if (res.exitCode !== 0 && !Array.isArray(args)) {
        const errText = `${res.stderr}\n${res.stdout}`;
        const badModel = Boolean(modelArg && isUnsupportedModelError(errText));
        const badEffort = Boolean(effortArg && /unknown\s+(option|flag).*--effort|--effort.*not\s+supported/i.test(errText));
        if (badModel || badEffort) {
          if (badModel) {
            rejectedModels.add(modelArg);
            if (typeof onModelRejected === 'function') {
              onModelRejected(modelArg, errText.replace(/\s+/g, ' ').trim().slice(0, 160));
            }
            modelArg = null;
            modelFallbackUsed = true;
          }
          if (badEffort) {
            effortArg = null;
          }
          res = await spawnImpl({
            commandPath: cliPath,
            args: buildArgs(modelArg, effortArg),
            stdinText,
            timeoutMs: reqTimeout || timeoutMs,
          });
          if (res.timedOut) throw new Error(`agy_cli timed out after ${reqTimeout || timeoutMs}ms`);
        }
      }

      if (res.exitCode !== 0) {
        throw new Error(`agy_cli exited ${res.exitCode}: ${(res.stderr || res.stdout).replace(/\s+/g, ' ').trim().slice(0, 220)}`);
      }
      const reply = res.stdout.trim();
      return {
        reply,
        usage: {
          inputTokens: estimateTokens(combined),
          outputTokens: estimateTokens(reply),
          exact: false,
        },
        wallClockMs: Date.now() - t0,
        provider: 'agy_cli',
        model: modelArg || 'cli-default',
        effort: effortArg || null,
        ...(modelFallbackUsed ? { modelFallbackUsed: true } : {}),
      };
    },
  };
}

/**
 * Wraps Gemini CLI (`gemini`) with self-healing unsupported-model fallback.
 */
export function createGeminiCliProvider({
  cliPath,
  model = 'gemini-helium',
  effort = 'low',
  timeoutMs = 120000,
  spawnImpl = spawnCliTool,
  rejectedModels = new Set(),
  onModelRejected = null,
} = {}) {
  if (!cliPath) throw new Error('createGeminiCliProvider requires cliPath.');
  return {
    name: 'gemini_cli',
    async call({ model: reqModel, effort: reqEffort, systemPrompt = '', prompt = '', timeoutMs: reqTimeout }) {
      const combined = systemPrompt ? `${systemPrompt}\n\n${prompt}` : String(prompt || '');
      const desiredModel = reqModel || model;
      const useEffort = reqEffort || effort;
      const t0 = Date.now();
      const buildArgs = (modelArg) => [...(modelArg ? ['-m', modelArg] : []), '-p', '-'];

      let modelArg = desiredModel && !rejectedModels.has(desiredModel) ? desiredModel : null;
      let modelFallbackUsed = Boolean(desiredModel && !modelArg);
      let res = await spawnImpl({
        commandPath: cliPath,
        args: buildArgs(modelArg),
        stdinText: combined,
        timeoutMs: reqTimeout || timeoutMs,
      });

      if (res.timedOut) throw new Error(`gemini_cli timed out after ${reqTimeout || timeoutMs}ms`);
      if (res.exitCode !== 0 && modelArg && isUnsupportedModelError(`${res.stderr}\n${res.stdout}`)) {
        rejectedModels.add(modelArg);
        if (typeof onModelRejected === 'function') {
          onModelRejected(modelArg, `${res.stderr || res.stdout}`.replace(/\s+/g, ' ').trim().slice(0, 160));
        }
        modelArg = null;
        modelFallbackUsed = true;
        res = await spawnImpl({
          commandPath: cliPath,
          args: buildArgs(null),
          stdinText: combined,
          timeoutMs: reqTimeout || timeoutMs,
        });
        if (res.timedOut) throw new Error(`gemini_cli timed out after ${reqTimeout || timeoutMs}ms`);
      }

      if (res.exitCode !== 0) {
        throw new Error(`gemini_cli exited ${res.exitCode}: ${(res.stderr || res.stdout).replace(/\s+/g, ' ').trim().slice(0, 220)}`);
      }
      const reply = res.stdout.trim();
      return {
        reply,
        usage: {
          inputTokens: estimateTokens(combined),
          outputTokens: estimateTokens(reply),
          exact: false,
        },
        wallClockMs: Date.now() - t0,
        provider: 'gemini_cli',
        model: modelArg || 'cli-default',
        effort: useEffort || null,
        ...(modelFallbackUsed ? { modelFallbackUsed: true } : {}),
      };
    },
  };
}

/**
 * Wraps Claude Code CLI (`claude -p`) with dynamic `--model`, `--effort`, and self-healing fallback.
 */
export function createClaudeCliProvider({
  cliPath,
  model = 'claude-haiku-5-5',
  effort = 'low',
  timeoutMs = 120000,
  spawnImpl = spawnCliTool,
  rejectedModels = new Set(),
  onModelRejected = null,
} = {}) {
  if (!cliPath) throw new Error('createClaudeCliProvider requires cliPath.');
  return {
    name: 'claude_cli',
    async call({ model: reqModel, effort: reqEffort, systemPrompt = '', prompt = '', timeoutMs: reqTimeout }) {
      const combined = systemPrompt ? `${systemPrompt}\n\n${prompt}` : String(prompt || '');
      const desiredModel = reqModel || model;
      const useEffort = reqEffort || effort;
      const t0 = Date.now();
      const buildArgs = (modelArg) => [
        '-p',
        ...(modelArg ? ['--model', modelArg] : []),
        ...(useEffort ? ['--effort', useEffort] : []),
      ];

      let modelArg = desiredModel && !rejectedModels.has(desiredModel) ? desiredModel : null;
      let modelFallbackUsed = Boolean(desiredModel && !modelArg);
      let res = await spawnImpl({
        commandPath: cliPath,
        args: buildArgs(modelArg),
        stdinText: combined,
        timeoutMs: reqTimeout || timeoutMs,
      });

      if (res.timedOut) throw new Error(`claude_cli timed out after ${reqTimeout || timeoutMs}ms`);
      if (res.exitCode !== 0 && modelArg && isUnsupportedModelError(`${res.stderr}\n${res.stdout}`)) {
        rejectedModels.add(modelArg);
        if (typeof onModelRejected === 'function') {
          onModelRejected(modelArg, `${res.stderr || res.stdout}`.replace(/\s+/g, ' ').trim().slice(0, 160));
        }
        modelArg = null;
        modelFallbackUsed = true;
        res = await spawnImpl({
          commandPath: cliPath,
          args: buildArgs(null),
          stdinText: combined,
          timeoutMs: reqTimeout || timeoutMs,
        });
        if (res.timedOut) throw new Error(`claude_cli timed out after ${reqTimeout || timeoutMs}ms`);
      }

      if (res.exitCode !== 0) {
        throw new Error(`claude_cli exited ${res.exitCode}: ${(res.stderr || res.stdout).replace(/\s+/g, ' ').trim().slice(0, 220)}`);
      }
      const reply = res.stdout.trim();
      return {
        reply,
        usage: {
          inputTokens: estimateTokens(combined),
          outputTokens: estimateTokens(reply),
          exact: false,
        },
        wallClockMs: Date.now() - t0,
        provider: 'claude_cli',
        model: modelArg || 'cli-default',
        effort: useEffort || null,
        ...(modelFallbackUsed ? { modelFallbackUsed: true } : {}),
      };
    },
  };
}

/**
 * Builds a heterogeneous multi-family 5-rung ModelRouter (`eco -> fast -> balanced -> deep -> frontier`)
 * registering ALL discovered local subscription CLIs simultaneously.
 */
export function createAutoRouter({
  discovered = null,
  preferred = ['codex', 'agy', 'gemini', 'claude'],
  models = {},
  manifestPath = null,
  userCatalogPath = null,
  fallbackProvider = null,
  memoryPool = null,
  spawnImpl = spawnCliTool,
} = {}) {
  const info = discovered || discoverLocalTools({ manifestPath, userCatalogPath });
  const resolved = info.modelCatalog || resolveModelCatalog({ manifestPath, userCatalogPath });
  const cat = resolved.catalog;
  const router = new ModelRouter();
  const providerFamilies = [];
  const selectedNames = [];

  for (const name of preferred) {
    const cliPath = info.clis?.[name];
    if (!cliPath) continue;
    const famBase = cat[name] || {};
    const famOverride = models[name] && typeof models[name] === 'object' ? models[name] : {};
    // Pre-seed retired models from SharedMemoryPool so future runs skip them immediately
    const rejectedShared = new Set();
    if (memoryPool && typeof memoryPool.listRetiredModels === 'function') {
      for (const r of memoryPool.listRetiredModels()) {
        if (r.family === name && r.model) rejectedShared.add(r.model);
      }
    }
    const onModelRejected =
      memoryPool && typeof memoryPool.markModelRejected === 'function'
        ? (badModel, reason) => {
            memoryPool.markModelRejected({ family: name, model: badModel, reason });
            if (memoryPool.storagePath) {
              try {
                memoryPool.save();
              } catch {
                // ignore save errors during fallback
              }
            }
          }
        : null;

    const rungs = {};
    for (const rung of TIER_LADDER) {
      const spec = normalizeModelSpec(
        famOverride[rung] ?? (typeof models[rung] === 'string' ? models[rung] : undefined),
        famBase[rung] || { model: rung, effort: rung === 'frontier' ? 'high' : 'low' },
      );

      let provider;
      if (name === 'codex') {
        provider = createCodexProvider({
          cliPath,
          model: spec.model,
          reasoningEffort: spec.effort || 'low',
          spawnImpl,
          rejectedModels: rejectedShared,
          onModelRejected,
        });
      } else if (name === 'agy') {
        provider = createAntigravityCliProvider({
          cliPath,
          model: spec.model,
          effort: spec.effort || 'low',
          spawnImpl,
          rejectedModels: rejectedShared,
          onModelRejected,
        });
      } else if (name === 'gemini') {
        provider = createGeminiCliProvider({
          cliPath,
          model: spec.model,
          effort: spec.effort || 'low',
          spawnImpl,
          rejectedModels: rejectedShared,
          onModelRejected,
        });
      } else if (name === 'claude') {
        provider = createClaudeCliProvider({
          cliPath,
          model: spec.model,
          effort: spec.effort || 'low',
          spawnImpl,
          rejectedModels: rejectedShared,
          onModelRejected,
        });
      } else {
        continue;
      }

      rungs[rung] = {
        provider,
        model: spec.model,
        effort: spec.effort || null,
        weight: DEFAULT_TIER_WEIGHTS[rung],
      };
    }

    router.registerFamily(name, rungs);
    providerFamilies.push(name);
    selectedNames.push(name);
  }

  if (process.env.OPENAI_API_KEY || process.env.OPENAI_BASE_URL) {
    const prov = new OpenAICompatibleProvider();
    const rungs = {};
    for (const rung of TIER_LADDER) {
      const isHigh = rung === 'deep' || rung === 'frontier';
      rungs[rung] = {
        provider: prov,
        model: models[rung] || (isHigh ? 'gpt-6.3-astra' : 'gpt-6.2-sol'),
        weight: DEFAULT_TIER_WEIGHTS[rung],
      };
    }
    router.registerFamily('openai_compatible', rungs);
    providerFamilies.push('openai_compatible');
    selectedNames.push('openai_compatible');
  }

  if (providerFamilies.length === 0 && fallbackProvider) {
    const famName = fallbackProvider.name || 'fallback';
    const rungs = {};
    for (const rung of TIER_LADDER) {
      rungs[rung] = {
        provider: fallbackProvider,
        model: models[rung] || rung,
        weight: DEFAULT_TIER_WEIGHTS[rung],
      };
    }
    router.registerFamily(famName, rungs);
    providerFamilies.push(famName);
    selectedNames.push(famName);
  }

  if (providerFamilies.length === 0) {
    throw new Error('No usable local CLI tool (codex, agy, gemini, claude), OPENAI_* env, or fallbackProvider found.');
  }

  return {
    router,
    selectedName: selectedNames[0],
    selectedNames,
    providerFamilies,
    profiles: router.listProfiles(),
    modelCatalog: resolved,
    discovered: info,
  };
}
