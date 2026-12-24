import test from 'node:test';
import assert from 'node:assert/strict';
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
  MockScriptedProvider,
  ModelRouter,
  HeuristicProtocolController,
  AdaptiveProtocolController,
  DiscussingRoomRuntime,
} from '../../src/runtime/index.js';

function createBuggyRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-e2e-'));
  fs.writeFileSync(
    path.join(dir, 'math.js'),
    'export function mul(a, b) {\n  return a + b;\n}\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(dir, 'fmt.js'),
    'export function fmt(x) {\n  return `val=${x}`;\n}\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(dir, 'math.test.js'),
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { mul } from './math.js';\ntest('mul multiplies', () => { assert.equal(mul(3, 4), 12); });\n",
    'utf8',
  );
  return dir;
}

function makeSuite() {
  return new VerifierSuite([
    new SchemaGuardVerifier(),
    new SyntaxCheckVerifier(),
    new CommandVerifier({ name: 'unit_tests', kind: 'test', command: process.execPath, args: ['--test', 'math.test.js'] }),
    new EvidenceRefVerifier(),
  ]);
}

test('Runtime E2E Path 1: fast path passes with 0 escalations', async () => {
  const dir = createBuggyRepo();
  try {
    const ws = new RepoWorkspace({ rootDir: dir });
    const mock = new MockScriptedProvider({
      handler: (req) => {
        if (req.stage.startsWith('scout')) {
          return JSON.stringify({
            cards: [{ id: `f_${req.role}`, kind: 'root_cause', summary: 'mul uses + instead of *', evidenceRefs: ['math.js:2'] }],
          });
        }
        return JSON.stringify({
          edits: [{ path: 'math.js', search: 'return a + b;', replace: 'return a * b;' }],
          evidenceRefs: ['math.js:2'],
          summary: 'Fixed mul operator',
        });
      },
    });
    const router = new ModelRouter({
      fast: { provider: mock, model: 'fast', weight: 1 },
      strong: { provider: mock, model: 'strong', weight: 10 },
    });
    const runtime = new DiscussingRoomRuntime({
      router,
      verifierSuite: makeSuite(),
      controller: new HeuristicProtocolController(),
    });
    const task = createTask({ id: 'e2e_fast', kind: 'code_debug', goal: 'Fix mul', outputSchema: { type: 'patch' } });

    const res = await runtime.run(task, ws);
    assert.equal(res.passed, true, JSON.stringify(res.verifierReport, null, 2));
    assert.equal(res.status, 'verified');
    assert.equal(res.telemetrySummary.escalations, 0);
    assert.equal(res.blackboardStats.totalRevocations, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('Runtime E2E Path 2: drift failure triggers revocation, Blue-Bus fetch, and strong escalation pass', async () => {
  const dir = createBuggyRepo();
  try {
    const ws = new RepoWorkspace({ rootDir: dir });
    let escPromptSawSource = false;
    let escPromptSawRevoked = false;

    const mock = new MockScriptedProvider({
      handler: (req) => {
        if (req.stage.startsWith('scout')) {
          return JSON.stringify({
            cards: [{ id: `c_${req.role}`, kind: 'finding', summary: 'Bug is in math.js:2', evidenceRefs: ['math.js:2'] }],
          });
        }
        if (req.stage === 'synthesize') {
          return JSON.stringify({
            edits: [{ path: 'math.js', search: 'return a + b;', replace: 'return a - b;' }],
            evidenceRefs: ['math.js:2'],
            summary: 'Wrong subtraction fix',
          });
        }
        escPromptSawSource = req.prompt.includes('BLUE_BUS_ON_DEMAND_SOURCES') && req.prompt.includes('export function mul');
        escPromptSawRevoked = req.prompt.includes('[REVOKED_DO_NOT_REPEAT]') && req.prompt.includes('cand_r2');
        return JSON.stringify({
          edits: [{ path: 'math.js', search: 'return a + b;', replace: 'return a * b;' }],
          evidenceRefs: ['math.js:2'],
          summary: 'Correct multiplication fix',
        });
      },
    });
    const router = new ModelRouter({
      fast: { provider: mock, model: 'fast', weight: 1 },
      strong: { provider: mock, model: 'strong', weight: 10 },
    });
    const runtime = new DiscussingRoomRuntime({
      router,
      verifierSuite: makeSuite(),
      controller: new HeuristicProtocolController(),
    });
    const task = createTask({ id: 'e2e_esc', kind: 'code_debug', goal: 'Fix mul', outputSchema: { type: 'patch' } });

    const res = await runtime.run(task, ws);
    assert.equal(res.passed, true);
    assert.equal(res.telemetrySummary.escalations, 1);
    assert.ok(res.blackboardStats.totalRevocations >= 1);
    assert.equal(escPromptSawSource, true);
    assert.equal(escPromptSawRevoked, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('Runtime E2E Path 3: poisoned scout hypothesis is cascade-revoked with failed candidate', async () => {
  const dir = createBuggyRepo();
  try {
    const ws = new RepoWorkspace({ rootDir: dir });
    const mock = new MockScriptedProvider({
      handler: (req) => {
        if (req.stage.startsWith('scout')) {
          return JSON.stringify({
            cards: [{ id: `poison_${req.role}`, kind: 'hypothesis', summary: 'Poisoned idea: rewrite fmt.js' }],
          });
        }
        if (req.stage === 'synthesize') {
          return JSON.stringify({
            edits: [{ path: 'fmt.js', search: 'val=', replace: 'v=' }],
            summary: 'Applied poisoned idea',
          });
        }
        return JSON.stringify({
          edits: [{ path: 'math.js', search: 'return a + b;', replace: 'return a * b;' }],
          summary: 'Fixed real root cause',
        });
      },
    });
    const router = new ModelRouter({
      fast: { provider: mock, model: 'fast', weight: 1 },
      strong: { provider: mock, model: 'strong', weight: 10 },
    });
    const runtime = new DiscussingRoomRuntime({
      router,
      verifierSuite: makeSuite(),
      controller: new HeuristicProtocolController(),
    });
    const task = createTask({ id: 'e2e_poison', kind: 'code_debug', goal: 'Fix mul', outputSchema: { type: 'patch' } });
    const res = await runtime.run(task, ws);

    assert.equal(res.passed, true);
    assert.ok(res.blackboardText.includes('cand_r2'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('Runtime E2E Path 4: budget exhaustion exits gracefully with diagnostics', async () => {
  const dir = createBuggyRepo();
  try {
    const ws = new RepoWorkspace({ rootDir: dir });
    const mock = new MockScriptedProvider({
      handler: (req) => {
        if (req.stage.startsWith('scout')) {
          return JSON.stringify({ cards: [{ id: 's1', kind: 'finding', summary: 'Checked files' }] });
        }
        return JSON.stringify({
          edits: [{ path: 'math.js', search: 'return a + b;', replace: 'return a - b;' }],
          summary: 'Still broken',
        });
      },
    });
    const router = new ModelRouter({
      fast: { provider: mock, model: 'fast', weight: 1 },
      strong: { provider: mock, model: 'strong', weight: 10 },
    });
    const runtime = new DiscussingRoomRuntime({
      router,
      verifierSuite: makeSuite(),
      controller: new HeuristicProtocolController(),
    });
    const task = createTask({
      id: 'e2e_budget',
      kind: 'code_debug',
      goal: 'Fix mul',
      outputSchema: { type: 'patch' },
      budget: { maxRounds: 2, maxCalls: 4, maxEscalations: 0 },
    });

    const res = await runtime.run(task, ws);
    assert.equal(res.passed, false);
    assert.equal(res.status, 'budget_exhausted');
    assert.ok(res.verifierReport.counterexample.length > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('Runtime E2E Path 5: cross-run self-organization via SharedMemoryPool and AdaptiveProtocolController', async () => {
  const dir = createBuggyRepo();
  const memDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-pool-'));
  const memPath = path.join(memDir, 'memory.json');
  try {
    const ws = new RepoWorkspace({ rootDir: dir });
    const makeMock = () =>
      new MockScriptedProvider({
        handler: (req) => {
          if (req.stage.startsWith('scout')) {
            return JSON.stringify({
              cards: [{ id: `f_${req.round}_${req.role}`, kind: 'root_cause', summary: 'mul uses + instead of *', evidenceRefs: ['math.js:2'] }],
            });
          }
          return JSON.stringify({
            edits: [{ path: 'math.js', search: 'return a + b;', replace: 'return a * b;' }],
            evidenceRefs: ['math.js:2'],
            summary: 'Fixed mul',
          });
        },
      });

    const task = createTask({ id: 'e2e_mem', kind: 'code_debug', goal: 'Fix mul', outputSchema: { type: 'patch' } });

    // Run 1: completely unseen task
    const pool1 = new SharedMemoryPool({ storagePath: memPath });
    const r1 = await new DiscussingRoomRuntime({
      router: new ModelRouter({ fast: { provider: makeMock(), model: 'fast', weight: 1 }, strong: { provider: makeMock(), model: 'strong', weight: 10 } }),
      verifierSuite: makeSuite(),
      controller: new AdaptiveProtocolController({ memoryPool: pool1, seed: 42 }),
      memoryPool: pool1,
    }).run(task, ws);

    assert.equal(r1.passed, true);
    assert.equal(r1.priorsUsed.novelty, 1.0);
    assert.ok(fs.existsSync(memPath));

    // Run 2: reloads SharedMemoryPool from disk, recognizes task (novelty < 1.0)
    const pool2 = new SharedMemoryPool({ storagePath: memPath });
    assert.equal(pool2.load(), true);
    const r2 = await new DiscussingRoomRuntime({
      router: new ModelRouter({ fast: { provider: makeMock(), model: 'fast', weight: 1 }, strong: { provider: makeMock(), model: 'strong', weight: 10 } }),
      verifierSuite: makeSuite(),
      controller: new AdaptiveProtocolController({ memoryPool: pool2, seed: 42 }),
      memoryPool: pool2,
    }).run(task, ws);

    assert.equal(r2.passed, true);
    assert.ok(r2.priorsUsed.novelty < 1.0);
    assert.equal(r2.priorsUsed.matchedLevel, 'exact');
    assert.equal(pool2.stats().episodeCount, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    fs.rmSync(memDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});
