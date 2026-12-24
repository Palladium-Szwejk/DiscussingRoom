/**
 * One-command community reproduction runner for Exp 17 dual-track benchmark.
 *
 * Works out of the box against Ollama, vLLM, LM Studio, llama.cpp server,
 * or any OpenAI-compatible chat-completions API using zero npm dependencies.
 *
 * Examples:
 *   # Dry run (no network / no API key required):
 *   npm run reproduce:exp17 -- --dry-run --tasks=M1,C4 --protocols=P1,P4
 *
 *   # Local Ollama:
 *   npm run reproduce:exp17 -- --weak=qwen3:4b --strong=qwen3:32b --provider=ollama --tasks=M1,C4 --protocols=P1,P3,P4
 *
 *   # Remote OpenAI-compatible API:
 *   $env:OPENAI_BASE_URL="https://api.example.com/v1"
 *   $env:OPENAI_API_KEY="sk-..."
 *   npm run reproduce:exp17 -- --weak=model-small --strong=model-large --provider=custom
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { MATH_TASKS } from '../benchmarks/mathTrack.js';
import { CODE_TASKS } from '../benchmarks/codeTrack.js';
import {
  DiscussingRoomEngine,
  TelemetryLedger,
  VerifierGate,
  createOpenAICompatibleAdapter,
} from './engine/index.js';
import { validateSubmission, wilsonCi95 } from './validateResultSubmission.js';

const PROTOCOL_ALIASES = {
  P1: 'P1_carbon_solo_1shot',
  P2: 'P2_carbon_with_verifier',
  P3: 'P3_helium_naive_swarm',
  P4: 'P4_discussing_room_engine',
  P1_carbon_solo_1shot: 'P1_carbon_solo_1shot',
  P2_carbon_with_verifier: 'P2_carbon_with_verifier',
  P3_helium_naive_swarm: 'P3_helium_naive_swarm',
  P4_discussing_room_engine: 'P4_discussing_room_engine',
};

const PROTOCOL_DESCRIPTIONS = {
  P1_carbon_solo_1shot: 'Single strong model, one-shot answer verified once by VerifierGate.',
  P2_carbon_with_verifier: 'Single strong model with 1 optional VerifierGate counterexample repair round.',
  P3_helium_naive_swarm: '3-round sequential weak-model swarm sharing raw transcript.',
  P4_discussing_room_engine:
    'Parallel isolated weak scouts + 3-column RevocableBlackboard + VerifierGate + sparse strong-tier escalation.',
};

function parseArgs(argv) {
  const opts = {
    weak: '',
    strong: '',
    protocols: 'P1,P3,P4',
    tasks: 'ALL',
    provider: 'openai-compatible',
    baseUrl: process.env.OPENAI_BASE_URL || 'http://127.0.0.1:11434/v1',
    outDir: 'community_results/exp17',
    dryRun: false,
    temperature: 0,
    timeoutMs: 120000,
  };
  for (const arg of argv) {
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg.startsWith('--weak=')) opts.weak = arg.slice(7).trim();
    else if (arg.startsWith('--strong=')) opts.strong = arg.slice(9).trim();
    else if (arg.startsWith('--protocols=')) opts.protocols = arg.slice(12).trim();
    else if (arg.startsWith('--tasks=')) opts.tasks = arg.slice(8).trim();
    else if (arg.startsWith('--provider=')) opts.provider = arg.slice(11).trim();
    else if (arg.startsWith('--base-url=')) opts.baseUrl = arg.slice(11).trim();
    else if (arg.startsWith('--out-dir=')) opts.outDir = arg.slice(10).trim();
    else if (arg.startsWith('--temperature=')) opts.temperature = Number(arg.slice(14));
    else if (arg.startsWith('--timeout-ms=')) opts.timeoutMs = Number(arg.slice(13));
    else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'DiscussingRoom Community Exp 17 Reproduction Runner (zero dependencies)',
          '',
          'Flags:',
          '  --weak=<modelId>        Weak-tier model ID (required unless --dry-run)',
          '  --strong=<modelId>      Strong-tier model ID (defaults to --weak)',
          '  --protocols=P1,P3,P4    Protocols to run (aliases: P1, P2, P3, P4)',
          '  --tasks=ALL             ALL or comma-separated prefixes/IDs (e.g. M1,C4)',
          '  --provider=<label>      Provider metadata label (default: openai-compatible)',
          '  --base-url=<url>        Overrides OPENAI_BASE_URL (default: http://127.0.0.1:11434/v1)',
          '  --out-dir=<dir>         Output directory (default: community_results/exp17)',
          '  --temperature=<num>     Sampling temperature (default: 0)',
          '  --timeout-ms=<num>      Per-call request timeout in ms (default: 120000)',
          '  --dry-run               Validate flags and list planned tasks/protocols offline',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown flag: ${arg}. Run with --help for usage.`);
    }
  }
  return opts;
}

function resolveTasks(tasksFlag) {
  const all = [...MATH_TASKS, ...CODE_TASKS];
  if (!tasksFlag || tasksFlag.toUpperCase() === 'ALL') return all;
  const wanted = tasksFlag
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const selected = [];
  for (const token of wanted) {
    const tLow = token.toLowerCase();
    const matches = all.filter(
      (t) => t.id.toLowerCase() === tLow || t.id.toLowerCase().startsWith(`${tLow}_`) || t.id.toLowerCase().startsWith(tLow),
    );
    if (matches.length === 0) {
      throw new Error(`Unknown task selector "${token}". Valid IDs: ${all.map((t) => t.id).join(', ')}`);
    }
    for (const m of matches) {
      if (!selected.some((x) => x.id === m.id)) selected.push(m);
    }
  }
  return selected;
}

function resolveProtocols(protocolsFlag) {
  const tokens = protocolsFlag
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (tokens.length === 0) throw new Error('At least one protocol must be specified.');
  const resolved = [];
  for (const tok of tokens) {
    const full = PROTOCOL_ALIASES[tok] || PROTOCOL_ALIASES[tok.toUpperCase()];
    if (!full) {
      throw new Error(`Unknown protocol "${tok}". Allowed: P1, P2, P3, P4 (or full IDs).`);
    }
    if (!resolved.includes(full)) resolved.push(full);
  }
  return resolved;
}

function sanitizeId(raw) {
  return String(raw || 'run')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'run';
}

function detectGitMeta() {
  try {
    const gitCommitSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const status = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
    return {
      gitCommitSha: /^[0-9a-f]{7,40}$/.test(gitCommitSha) ? gitCommitSha : '0000000',
      repoDirty: status.length > 0,
    };
  } catch {
    return { gitCommitSha: '0000000', repoDirty: false };
  }
}

function resolveTokenMethod(calls) {
  if (calls.length === 0) return 'unavailable';
  const exact = calls.filter((c) => c.tokenCountingMethod === 'api_usage').length;
  return exact === calls.length ? 'api_billing' : 'char_estimate';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const selectedTasks = resolveTasks(opts.tasks);
  const selectedProtocols = resolveProtocols(opts.protocols);
  const weakModel = opts.weak || (opts.dryRun ? '<weak-model>' : '');
  const strongModel = opts.strong || weakModel;

  if (!weakModel) {
    throw new Error('Missing --weak=<modelId>. Example: --weak=qwen3:4b --strong=qwen3:32b (or pass --dry-run).');
  }

  console.log('=== DiscussingRoom Community Reproduction Runner (Exp 17 Dual-Track) ===');
  console.log(`Endpoint   : ${opts.baseUrl}`);
  console.log(`Provider   : ${opts.provider}`);
  console.log(`Weak tier  : ${weakModel}`);
  console.log(`Strong tier: ${strongModel}`);
  console.log(`Protocols  : ${selectedProtocols.join(', ')}`);
  console.log(`Tasks (${selectedTasks.length})  : ${selectedTasks.map((t) => t.id).join(', ')}`);
  console.log(`Output dir : ${opts.outDir}`);

  if (opts.dryRun) {
    console.log('\n[DRY RUN] Verified CLI flags, task specs, and protocols offline. Zero network calls made.');
    return;
  }

  const adapter = createOpenAICompatibleAdapter({
    baseUrl: opts.baseUrl,
    temperature: opts.temperature,
    timeoutMs: opts.timeoutMs,
  });
  const gitMeta = detectGitMeta();
  const stamp = new Date().toISOString().replace(/[:.]/g, '').replace('Z', 'z').toLowerCase();
  const outRoot = path.resolve(opts.outDir);
  const traceDir = path.join(outRoot, 'traces');
  fs.mkdirSync(traceDir, { recursive: true });

  console.log('\nRunning benchmarks (negative results are equally valuable)...\n');
  const scoreboardRows = [];

  for (const protocol of selectedProtocols) {
    const ledger = new TelemetryLedger();
    const verifierGate = new VerifierGate();
    const engine = new DiscussingRoomEngine({
      adapter,
      verifierGate,
      ledger,
      config: { heliumModel: weakModel, carbonModel: strongModel },
    });

    const taskResults = [];
    const taskScores = {};
    for (const task of selectedTasks) {
      process.stdout.write(`  [${protocol}] ${task.id} ... `);
      const res = await engine.runTask(task, protocol);
      const passed = res.verifierResult.passed;
      taskScores[task.id] = passed ? 1.0 : 0.0;
      taskResults.push({
        taskId: task.id,
        track: task.track,
        passed,
        passedCount: res.verifierResult.passedCount,
        totalCount: res.verifierResult.totalCount,
        serialRounds: res.serialRounds,
        escalated: res.escalated,
        revocations: res.blackboardStats.totalRevocations,
        wallClockMs: res.wallClockMs,
      });
      console.log(
        `${passed ? 'PASS' : 'FAIL'} (${res.verifierResult.passedCount}/${res.verifierResult.totalCount}) | ${(res.wallClockMs / 1000).toFixed(1)}s${res.escalated ? ' [ESCALATED]' : ''}`,
      );
    }

    const summary = ledger.summarizeProtocol(protocol);
    const calls = ledger.calls.filter((c) => c.protocol === protocol);
    const commBytesTotal = calls.reduce((acc, c) => acc + c.promptChars + c.replyChars, 0);
    const tokenCountingMethod = resolveTokenMethod(calls);
    const totalTokensIn = calls.reduce((acc, c) => acc + c.estInputTokens, 0);
    const totalTokensOut = calls.reduce((acc, c) => acc + c.estOutputTokens, 0);
    const protoTag =
      protocol === 'P1_carbon_solo_1shot'
        ? 'p1'
        : protocol === 'P2_carbon_with_verifier'
          ? 'p2'
          : protocol === 'P3_helium_naive_swarm'
            ? 'p3'
            : 'p4';
    const submissionId = sanitizeId(`exp17-${protoTag}-${opts.provider}-${stamp}`);

    const tracePayload = {
      submissionId,
      protocol,
      provider: opts.provider,
      baseUrlHost: (() => {
        try {
          return new URL(opts.baseUrl).host;
        } catch {
          return 'unknown';
        }
      })(),
      weakModel,
      strongModel,
      temperature: opts.temperature,
      taskResults,
      calls,
    };
    const traceJson = JSON.stringify(tracePayload, null, 2);
    const traceSha256 = crypto.createHash('sha256').update(traceJson, 'utf8').digest('hex');
    const traceRelPath = path.join(opts.outDir, 'traces', `${submissionId}.trace.json`).replace(/\\/g, '/');
    fs.writeFileSync(path.join(traceDir, `${submissionId}.trace.json`), traceJson, 'utf8');

    const ci = wilsonCi95(summary.passedTotal, summary.tasksTotal);
    const knownConfounds = [
      `Subset run (${selectedTasks.length}/8 tasks) at temperature=${opts.temperature}.`,
      tokenCountingMethod === 'api_billing'
        ? 'Token counts reported by endpoint usage metadata.'
        : 'Endpoint omitted usage metadata on one or more calls; tokens estimated via chars / 3.8.',
    ];
    if (opts.provider === 'openai-compatible') {
      knownConfounds.push('Generic provider label used; please note exact model quantization/weights hash before PR.');
    }

    const submission = {
      schemaVersion: '1.0.0',
      submissionId,
      submittedAt: new Date().toISOString(),
      experimentId: 'exp17',
      epistemicTier: 'live_llm_benchmark',
      environment: {
        os: `${os.platform()} ${os.release()}`,
        cpu: os.cpus()?.[0]?.model || 'unknown',
        gpu: null,
        vramGB: null,
        runtime: `Node.js ${process.version}`,
        gitCommitSha: gitMeta.gitCommitSha,
        repoDirty: gitMeta.repoDirty,
      },
      models: [
        {
          alias: 'weak_tier',
          provider: opts.provider,
          modelId: weakModel,
          parameterCount: null,
          quantization: null,
          openWeights: null,
          weightsHash: null,
        },
        {
          alias: 'strong_tier',
          provider: opts.provider,
          modelId: strongModel,
          parameterCount: null,
          quantization: null,
          openWeights: null,
          weightsHash: null,
        },
      ],
      protocol: {
        id: protocol,
        description: PROTOCOL_DESCRIPTIONS[protocol],
        hyperparameters: {
          temperature: opts.temperature,
          escalationRateObserved: summary.escalationRate,
          totalRevocationsObserved: summary.totalRevocations,
        },
      },
      benchmark: {
        suiteId: 'discussingroom-dual-track-v1',
        taskCount: selectedTasks.length,
        seeds: [],
        splitIntegrityNote: 'Ran via src/runCommunityBench.js; tests.test.js executed only inside isolated VerifierGate temp dir.',
      },
      metrics: {
        accuracy: summary.accuracy,
        wilsonCi95: ci,
        taskScores,
        totalTokensIn,
        totalTokensOut,
        tokenCountingMethod,
        wallClockMsTotal: summary.totalWallClockMs,
        commBytesTotal,
        peakMemoryBytes: null,
        estimatedCostUsd: null,
        escalationRate: summary.escalationRate,
      },
      audit: {
        verifierCommand: `node src/runCommunityBench.js --weak=${weakModel} --strong=${strongModel} --protocols=${protoTag.toUpperCase()} --tasks=${opts.tasks}`,
        verifierExitCode: 0,
        rawTraceSha256: traceSha256,
        rawTraceUri: traceRelPath,
        reproducibleWithoutApiKeys: false,
        knownConfounds,
      },
    };

    const validation = validateSubmission(submission);
    if (!validation.valid) {
      throw new Error(`Generated submission failed schema validation: ${validation.errors.join('; ')}`);
    }

    const outPath = path.join(outRoot, `${submissionId}.json`);
    fs.writeFileSync(outPath, `${JSON.stringify(submission, null, 2)}\n`, 'utf8');
    console.log(`  -> Saved VALID submission: ${path.relative(process.cwd(), outPath).replace(/\\/g, '/')}`);

    scoreboardRows.push(
      `| \`${protoTag.toUpperCase()}\` | \`${weakModel}\` / \`${strongModel}\` | \`${opts.provider}\` | **${summary.passedTotal}/${summary.tasksTotal}** (${(summary.accuracy * 100).toFixed(1)}%, CI \`[${ci.low}, ${ci.high}]\`) | ${(summary.totalWallClockMs / 1000).toFixed(1)}s | \`${totalTokensIn + totalTokensOut}\` (${tokenCountingMethod}) | \`${(summary.escalationRate * 100).toFixed(0)}%\` | [json](./exp17/${submissionId}.json) |`,
    );
  }

  console.log('\n=== Ready-to-Paste Scoreboard Rows (community_results/README.md) ===');
  for (const row of scoreboardRows) console.log(row);
  console.log('\nValidate anytime with: npm run validate:community');
}

main().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
});
