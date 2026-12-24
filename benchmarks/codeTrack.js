/**
 * Track 2: Multi-file Node.js software engineering bug-fix tasks (C1, C2, C3).
 * Loads source files and spec strictly at prompt-build time (NEVER includes
 * tests or reference solutions inside scout/solver prompts when simulating real
 * spec-driven bug audits, though VerifierGate runs tests.test.js in isolation).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODE_ROOT = path.join(__dirname, 'code_tasks');

function readTaskFiles(dir, fileList) {
  const files = {};
  for (const name of fileList) {
    files[name] = fs.readFileSync(path.join(dir, name), 'utf8');
  }
  return files;
}

function buildCodeTask({ id, title, dirName, sourceFiles, totalTests }) {
  const taskDir = path.join(CODE_ROOT, dirName);
  const spec = fs.readFileSync(path.join(taskDir, 'spec.md'), 'utf8');
  const sources = readTaskFiles(taskDir, sourceFiles);

  const bundleText = sourceFiles
    .map((f) => `--- FILE: ${f} ---\n${sources[f]}`)
    .join('\n\n');

  const fullPrompt = `Fix ALL bugs in this multi-file Node.js ESM project according to spec.md (no tools/files).
Do NOT modify tests or spec.md. Return strictly a JSON code block containing the FULL updated contents of ONLY the source file(s) you change:
\`\`\`json
{"files":{"filename.js":"full updated source code..."}}
\`\`\`

--- SPEC (spec.md) ---
${spec}

${bundleText}`;

  const compactSpec = `Fix ALL bugs in this Node.js ESM project according to spec.md and the Blackboard findings.
Return strictly a JSON code block containing the FULL updated contents of ONLY the source file(s) you change:
\`\`\`json
{"files":{"filename.js":"full updated source code..."}}
\`\`\`

--- SPEC (spec.md) ---
${spec}

${bundleText}`;

  const scoutSlices = sourceFiles.map(
    (fname) => `You are a parallel code-audit scout reviewing ONLY ONE file (\`${fname}\`) against spec.md (no tools/files).
Report every concrete bug or spec violation in \`${fname}\` (and any cross-file coupling risk). Do NOT write full files.
Return strictly JSON:
\`\`\`json
{"cards":[{"id":"${id}_${fname.replace(/[^a-z0-9]/gi, '_')}","kind":"bug_report","summary":"concise list of bugs in ${fname} with exact function names & required fixes","deps":[],"evidenceRefs":["${fname}"]}]}
\`\`\`

--- SPEC (spec.md) ---
${spec}

--- FILE: ${fname} ---
${sources[fname]}`,
  );

  return {
    id,
    track: 'code',
    verifierMode: 'code',
    title,
    taskDir,
    sourceFiles,
    testFile: 'tests.test.js',
    totalTests,
    spec,
    sources,
    fullPrompt,
    compactSpec,
    scoutSlices,
  };
}

export const CODE_TASKS = [
  buildCodeTask({
    id: 'C1_ledger_engine',
    title: 'Multi-Tenant Ledger Engine (4 coupled bugs)',
    dirName: 'c1_ledger',
    sourceFiles: ['accounts.js', 'ledger.js', 'reconcile.js'],
    totalTests: 10,
  }),
  buildCodeTask({
    id: 'C2_dag_scheduler',
    title: 'Retry-Aware DAG Task Scheduler (4 coupled bugs)',
    dirName: 'c2_scheduler',
    sourceFiles: ['graph.js', 'queue.js', 'scheduler.js'],
    totalTests: 10,
  }),
  buildCodeTask({
    id: 'C3_mini_query_engine',
    title: 'Mini SQL-like Query Engine (4 coupled bugs)',
    dirName: 'c3_query',
    sourceFiles: ['parser.js', 'planner.js', 'executor.js'],
    totalTests: 9,
  }),
  buildCodeTask({
    id: 'C4_kvstore_hidden',
    title: 'Versioned TTL KV Store with WAL & Optimistic Tx (5 subtle bugs, no spoilers)',
    dirName: 'c4_kvstore',
    sourceFiles: ['clock.js', 'wal.js', 'store.js', 'tx.js'],
    totalTests: 12,
  }),
];
