/**
 * DiscussingRoom Runtime v0.2 CLI.
 *
 * Usage:
 *   node src/runtime/cli.js --help
 *   node src/runtime/cli.js --demo
 *   node src/runtime/cli.js --repo <dir> --goal "<text>" [options]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createTask,
  RepoWorkspace,
  SharedMemoryPool,
  VerifierSuite,
  SchemaGuardVerifier,
  SyntaxCheckVerifier,
  CommandVerifier,
  EvidenceRefVerifier,
  OpenAICompatibleProvider,
  CliCommandProvider,
  MockScriptedProvider,
  ModelRouter,
  AdaptiveProtocolController,
  HeuristicProtocolController,
  DiscussingRoomRuntime,
  splitCommandArgs,
} from './index.js';

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      opts[key] = true;
    } else {
      opts[key] = next;
      i += 1;
    }
  }
  return opts;
}

function printHelp() {
  console.log([
    'DiscussingRoom Runtime v0.2 CLI',
    '',
    'Commands:',
    '  --demo                    Run self-contained offline demonstration in a temp workspace',
    '  --help                    Show this help message',
    '',
    'Real Repo Mode:',
    '  --repo <dir>              Target repository directory',
    '  --goal "<text>"           Task objective',
    '  --lint-cmd "<cmd>"        Optional lint/typecheck command (run in isolated sandbox)',
    '  --test-cmd "<cmd>"        Optional unit test command (run in isolated sandbox)',
    '  --provider openai|cli     Model provider backend (default: openai)',
    '  --base-url <url>          OpenAI-compatible base URL (or OPENAI_BASE_URL)',
    '  --fast-model <name>       Fast/cheap model name (default: qwen2.5-coder:7b)',
    '  --strong-model <name>     Strong escalation model name (default: same as fast)',
    '  --cli-cmd "<cmd>"         CLI executable for subscription tools (e.g., "claude -p")',
    '  --controller <mode>       adaptive | heuristic (default: adaptive)',
    '  --memory-path <file>      SharedMemoryPool JSON path (default: .discussing-room/memory.json)',
    '  --max-rounds <n>          Max orchestrator rounds (default: 4)',
  ].join('\n'));
}

async function runDemo() {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-demo-'));
  try {
    fs.writeFileSync(
      path.join(tmpRepo, 'pricing.js'),
      [
        'export function applyDiscount(price, pct) {',
        '  // BUG: adds discount instead of subtracting',
        '  return price + (price * pct) / 100;',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(tmpRepo, 'lint.mjs'),
      [
        "import fs from 'node:fs';",
        "const src = fs.readFileSync('pricing.js', 'utf8');",
        "if (src.includes('var ')) {",
        "  console.error('LINT_ERROR pricing.js: disallow var');",
        '  process.exit(1);',
        '}',
        "console.log('lint ok');",
        '',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(tmpRepo, 'pricing.test.js'),
      [
        "import test from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import { applyDiscount } from './pricing.js';",
        '',
        "test('applyDiscount subtracts percentage', () => {",
        '  assert.equal(applyDiscount(100, 20), 80);',
        '  assert.equal(applyDiscount(50, 10), 45);',
        '});',
        '',
      ].join('\n'),
      'utf8',
    );

    const workspace = new RepoWorkspace({
      rootDir: tmpRepo,
      protectedPaths: ['logs/', '*.test.js', 'lint.mjs'],
    });

    const verifierSuite = new VerifierSuite([
      new SchemaGuardVerifier(),
      new SyntaxCheckVerifier(),
      new CommandVerifier({
        name: 'lint_check',
        kind: 'lint',
        command: process.execPath,
        args: ['lint.mjs'],
      }),
      new CommandVerifier({
        name: 'unit_tests',
        kind: 'test',
        command: process.execPath,
        args: ['--test', 'pricing.test.js'],
      }),
      new EvidenceRefVerifier(),
    ]);

    const task = createTask({
      id: 'demo_discount_bug',
      kind: 'code_debug',
      goal: 'Fix applyDiscount(price, pct) so it subtracts the percentage discount and passes lint and tests.',
      constraints: ['Do not use var', 'Do not modify pricing.test.js or lint.mjs'],
      outputSchema: { type: 'patch' },
      budget: { maxRounds: 5, maxCalls: 8, maxEscalations: 1 },
      protectedPaths: ['*.test.js', 'lint.mjs'],
      verifiers: verifierSuite.getVerifierKinds().map((k) => ({ kind: k })),
    });

    const memoryPool = new SharedMemoryPool();
    const mock = new MockScriptedProvider({
      name: 'demo_mock',
      handler: (req) => {
        if (req.stage.startsWith('scout') || req.stage.startsWith('targeted_scout')) {
          return JSON.stringify({
            cards: [
              {
                id: `finding_${req.round}`,
                kind: 'root_cause',
                summary: 'applyDiscount in pricing.js uses + instead of - on line 3.',
                evidenceRefs: ['pricing.js:3'],
                artifactRefs: ['pricing.js'],
                confidence: 0.9,
              },
            ],
            requestedRefs: ['pricing.js'],
          });
        }
        if (req.stage === 'synthesize') {
          // Simulate a weak-model buggy patch that triggers VerifierSuite + revocation
          return JSON.stringify({
            edits: [
              {
                path: 'pricing.js',
                search: 'return price + (price * pct) / 100;',
                replace: 'return price + (price * pct) / 10;',
              },
            ],
            evidenceRefs: ['pricing.js:3'],
            summary: 'Attempted discount fix (intentionally wrong to show revoke/escalate).',
          });
        }
        // Escalated strong model receives Blue-Bus source + counterexample and fixes cleanly
        return JSON.stringify({
          edits: [
            {
              path: 'pricing.js',
              search: 'return price + (price * pct) / 100;',
              replace: 'return price - (price * pct) / 100;',
            },
          ],
          evidenceRefs: ['pricing.js:3'],
          summary: 'Replaced + with - in applyDiscount.',
        });
      },
    });

    const router = new ModelRouter({
      fast: { provider: mock, model: 'demo-fast', weight: 1 },
      strong: { provider: mock, model: 'demo-strong', weight: 10 },
    });

    const controller = new AdaptiveProtocolController({ memoryPool, seed: 42 });
    const runtime = new DiscussingRoomRuntime({
      router,
      verifierSuite,
      controller,
      memoryPool,
    });

    const result = await runtime.run(task, workspace);
    console.log('=== DiscussingRoom Runtime v0.2 Demo ===');
    console.log(`Task:        ${result.taskId}`);
    console.log(`Status:      ${result.status} (passed=${result.passed}, hardPassed=${result.hardPassed})`);
    console.log(`Actions:     ${result.actionsTaken.map((a) => `R${a.round}:${a.name}`).join(' -> ')}`);
    console.log(`Verifiers:   ${result.verifierReport?.reports?.map((r) => `${r.name}=${r.passed ? 'PASS' : 'FAIL'}`).join(', ')}`);
    console.log(`Blackboard:  verified=${result.blackboardStats.verifiedCount}, revoked=${result.blackboardStats.revokedCount}, totalRevocations=${result.blackboardStats.totalRevocations}`);
    console.log(`Bus Bytes:   green=${result.telemetrySummary.greenBusBytes}B, blue=${result.telemetrySummary.blueBusBytes}B`);
    console.log(`Cost:        calls=${result.telemetrySummary.callsTotal}, escalations=${result.telemetrySummary.escalations}, weightedCost=${result.telemetrySummary.totalWeightedCost}`);
    console.log(`MemoryPool:  episodes=${memoryPool.stats().episodeCount}, priors=${memoryPool.stats().priorCount}, policyUpdated=${memoryPool.stats().hasPolicyState}`);
    console.log(`Reward:      ${result.controllerUpdate?.reward}`);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
}

async function runRepoMode(opts) {
  const repoDir = path.resolve(String(opts.repo));
  const goal = String(opts.goal || '').trim();
  if (!goal) {
    throw new Error('--repo mode requires --goal "<text>"');
  }

  const workspace = new RepoWorkspace({ rootDir: repoDir });
  const verifiers = [new SchemaGuardVerifier(), new SyntaxCheckVerifier()];

  if (opts['lint-cmd']) {
    const parts = splitCommandArgs(String(opts['lint-cmd']));
    if (parts.length > 0) {
      verifiers.push(new CommandVerifier({ name: 'lint', kind: 'lint', command: parts[0], args: parts.slice(1) }));
    }
  }
  if (opts['test-cmd']) {
    const parts = splitCommandArgs(String(opts['test-cmd']));
    if (parts.length > 0) {
      verifiers.push(new CommandVerifier({ name: 'tests', kind: 'test', command: parts[0], args: parts.slice(1) }));
    }
  }
  verifiers.push(new EvidenceRefVerifier());

  const verifierSuite = new VerifierSuite(verifiers);
  const providerKind = String(opts.provider || 'openai').toLowerCase();
  const fastModel = String(opts['fast-model'] || 'qwen2.5-coder:7b');
  const strongModel = String(opts['strong-model'] || fastModel);

  let provider;
  if (providerKind === 'cli') {
    const parts = splitCommandArgs(String(opts['cli-cmd'] || ''));
    if (parts.length === 0) {
      throw new Error('--provider cli requires --cli-cmd "<executable and args>"');
    }
    provider = new CliCommandProvider({ name: 'cli', command: parts[0], args: parts.slice(1) });
  } else {
    provider = new OpenAICompatibleProvider({
      name: 'openai',
      baseUrl: opts['base-url'] ? String(opts['base-url']) : undefined,
    });
  }

  const router = new ModelRouter({
    fast: { provider, model: fastModel, weight: 1 },
    strong: { provider, model: strongModel, weight: 10 },
  });

  const memPath = String(opts['memory-path'] || path.join(repoDir, '.discussing-room', 'memory.json'));
  const memoryPool = new SharedMemoryPool({ storagePath: memPath });
  memoryPool.load();

  const controllerMode = String(opts.controller || 'adaptive').toLowerCase();
  const controller =
    controllerMode === 'heuristic'
      ? new HeuristicProtocolController()
      : new AdaptiveProtocolController({ memoryPool });

  const task = createTask({
    kind: 'code_debug',
    goal,
    outputSchema: { type: 'patch' },
    budget: { maxRounds: Number(opts['max-rounds'] || 4) },
    verifiers: verifierSuite.getVerifierKinds().map((k) => ({ kind: k })),
  });

  const runtime = new DiscussingRoomRuntime({ router, verifierSuite, controller, memoryPool });
  const result = await runtime.run(task, workspace);
  console.log(JSON.stringify({
    taskId: result.taskId,
    status: result.status,
    passed: result.passed,
    actionsTaken: result.actionsTaken,
    blackboardStats: result.blackboardStats,
    telemetrySummary: result.telemetrySummary,
    verifierFailed: result.verifierReport?.failedVerifier ?? null,
    counterexample: result.verifierReport?.counterexample ?? '',
  }, null, 2));
  if (!result.passed) process.exitCode = 1;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help || (!opts.demo && !opts.repo)) {
  printHelp();
} else if (opts.demo) {
  await runDemo();
} else {
  await runRepoMode(opts);
}
