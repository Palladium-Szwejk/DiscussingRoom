import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RepoWorkspace, MemoryWorkspace, applyEditsToText } from '../../src/runtime/workspace.js';
import {
  VerifierSuite,
  SchemaGuardVerifier,
  SyntaxCheckVerifier,
  CommandVerifier,
  ConstraintCheckVerifier,
  EvidenceRefVerifier,
} from '../../src/runtime/verifier.js';
import { createTask } from '../../src/runtime/task.js';

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-repo-'));
  fs.writeFileSync(
    path.join(dir, 'calc.js'),
    'export function add(a, b) {\n  return a - b;\n}\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(dir, 'lint.mjs'),
    "import fs from 'node:fs';\nconst s = fs.readFileSync('calc.js', 'utf8');\nif (s.includes('var ')) { console.error('LINT_ERROR calc.js: avoid var'); process.exit(1); }\n",
    'utf8',
  );
  fs.writeFileSync(
    path.join(dir, 'calc.test.js'),
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from './calc.js';\ntest('add sums', () => { assert.equal(add(2, 3), 5); });\n",
    'utf8',
  );
  return dir;
}

test('applyEditsToText: applies exact match and rejects missing/ambiguous match', () => {
  const ok = applyEditsToText('const x = 1;\nconst y = 2;', [{ search: 'x = 1', replace: 'x = 10' }]);
  assert.equal(ok.ok, true);
  assert.ok(ok.content.includes('x = 10'));

  const missing = applyEditsToText('const x = 1;', [{ search: 'z = 9', replace: 'z = 0' }]);
  assert.equal(missing.ok, false);
  assert.match(missing.error, /not found/i);

  const amb = applyEditsToText('a=1; a=1;', [{ search: 'a=1', replace: 'a=2' }]);
  assert.equal(amb.ok, false);
  assert.match(amb.error, /ambiguous/i);
});

test('VerifierSuite: SchemaGuard blocks logs/, *.test.js, and traversal', async () => {
  const dir = makeTempRepo();
  try {
    const ws = new RepoWorkspace({ rootDir: dir });
    const suite = new VerifierSuite([new SchemaGuardVerifier()]);
    const task = createTask({ kind: 'code_debug', goal: 'Fix add', outputSchema: { type: 'files' } });

    const r1 = await suite.verify({ task, workspace: ws, candidate: { files: { 'logs/evil.json': '{}' } } });
    assert.equal(r1.passed, false);
    assert.equal(r1.failedVerifier, 'schema_guard');

    const r2 = await suite.verify({ task, workspace: ws, candidate: { files: { 'calc.test.js': '// wipe' } } });
    assert.equal(r2.passed, false);

    const r3 = await suite.verify({ task, workspace: ws, candidate: { files: { '../escape.js': 'x' } } });
    assert.equal(r3.passed, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('VerifierSuite: SyntaxCheck fails fast before lint/test and leaves source untouched', async () => {
  const dir = makeTempRepo();
  try {
    const ws = new RepoWorkspace({ rootDir: dir, protectedPaths: ['logs/', '*.test.js', 'lint.mjs'] });
    const suite = new VerifierSuite([
      new SchemaGuardVerifier(),
      new SyntaxCheckVerifier(),
      new CommandVerifier({ name: 'lint', kind: 'lint', command: process.execPath, args: ['lint.mjs'] }),
      new CommandVerifier({ name: 'tests', kind: 'test', command: process.execPath, args: ['--test', 'calc.test.js'] }),
    ]);
    const task = createTask({ kind: 'code_debug', goal: 'Fix add', outputSchema: { type: 'files' } });

    const bad = await suite.verify({
      task,
      workspace: ws,
      candidate: { files: { 'calc.js': 'export function add(a, b) { return a + ; }' } },
    });
    assert.equal(bad.hardPassed, false);
    assert.equal(bad.failedVerifier, 'syntax_check');
    assert.ok(bad.affectedRefs.includes('calc.js'));

    // Source repo must remain unmodified
    assert.ok(fs.readFileSync(path.join(dir, 'calc.js'), 'utf8').includes('return a - b;'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('VerifierSuite: supports edits patch, runs lint + node --test, and catches hallucinated evidenceRefs', async () => {
  const dir = makeTempRepo();
  try {
    const ws = new RepoWorkspace({ rootDir: dir, protectedPaths: ['logs/', '*.test.js', 'lint.mjs'] });
    const suite = new VerifierSuite([
      new SchemaGuardVerifier(),
      new SyntaxCheckVerifier(),
      new CommandVerifier({ name: 'lint', kind: 'lint', command: process.execPath, args: ['lint.mjs'] }),
      new CommandVerifier({ name: 'tests', kind: 'test', command: process.execPath, args: ['--test', 'calc.test.js'] }),
      new EvidenceRefVerifier(),
    ]);
    const task = createTask({ kind: 'code_debug', goal: 'Fix add', outputSchema: { type: 'patch' } });

    const lintFail = await suite.verify({
      task,
      workspace: ws,
      candidate: {
        edits: [{ path: 'calc.js', search: 'return a - b;', replace: 'var r = a + b; return r;' }],
      },
    });
    assert.equal(lintFail.hardPassed, false);
    assert.equal(lintFail.failedVerifier, 'lint');
    assert.ok(lintFail.affectedRefs.includes('calc.js'));

    const hallucinatedRef = await suite.verify({
      task,
      workspace: ws,
      candidate: {
        edits: [{ path: 'calc.js', search: 'return a - b;', replace: 'return a + b;' }],
        evidenceRefs: ['nonexistent.js:99'],
      },
    });
    assert.equal(hallucinatedRef.hardPassed, true);
    assert.equal(hallucinatedRef.passed, false);
    assert.equal(hallucinatedRef.failedVerifier, 'evidence_refs');

    const pass = await suite.verify({
      task,
      workspace: ws,
      candidate: {
        edits: [{ path: 'calc.js', search: 'return a - b;', replace: 'return a + b;' }],
        evidenceRefs: ['calc.js:2'],
      },
    });
    assert.equal(pass.passed, true, JSON.stringify(pass, null, 2));
    assert.equal(pass.hardPassed, true);
    assert.equal(pass.score, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }
});

test('ConstraintCheckVerifier: works on MemoryWorkspace for general reasoning tasks', async () => {
  const ws = new MemoryWorkspace({ artifacts: { 'brief.md': 'x + y = 10\nx - y = 2' } });
  const suite = new VerifierSuite([
    new SchemaGuardVerifier(),
    new ConstraintCheckVerifier({
      name: 'linear_eq',
      check: (c) => {
        const ok1 = c.x + c.y === 10;
        const ok2 = c.x - c.y === 2;
        return {
          passed: ok1 && ok2,
          passedCount: (ok1 ? 1 : 0) + (ok2 ? 1 : 0),
          totalCount: 2,
          failedDetails: [...(!ok1 ? ['x+y != 10'] : []), ...(!ok2 ? ['x-y != 2'] : [])],
        };
      },
    }),
    new EvidenceRefVerifier(),
  ]);
  const task = createTask({ kind: 'reasoning', goal: 'Solve x and y', outputSchema: { type: 'json', requiredFields: ['x', 'y'] } });

  const fail = await suite.verify({ task, workspace: ws, candidate: { x: 5, y: 5, evidenceRefs: ['brief.md:1'] } });
  assert.equal(fail.passed, false);
  assert.equal(fail.passedCount, 1);

  const ok = await suite.verify({ task, workspace: ws, candidate: { x: 6, y: 4, evidenceRefs: ['brief.md:1-2'] } });
  assert.equal(ok.passed, true);
});
