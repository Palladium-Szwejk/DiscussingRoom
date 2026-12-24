/**
 * Domain-agnostic Task contract and structural task-signature generator
 * for DiscussingRoom Runtime v0.2.
 */

import path from 'node:path';

let taskCounter = 0;

const VALID_KINDS = new Set(['code_debug', 'reasoning', 'custom']);
const VALID_OUTPUT_TYPES = new Set(['files', 'patch', 'json', 'report']);

const DEFAULT_BUDGET = {
  maxRounds: 4,
  maxCalls: 12,
  maxEscalations: 1,
  maxBlueBusChars: 12000,
  timeoutMs: 180000,
};

/**
 * Ensures a path cannot target the protected historical `logs/` directory.
 */
export function assertNotInLogsDir(targetPath, baseDir = process.cwd()) {
  if (!targetPath) return;
  const resolved = path.resolve(baseDir, String(targetPath));
  const logsDir = path.resolve(baseDir, 'logs');
  const normResolved = resolved.replace(/\\/g, '/').toLowerCase();
  const normLogs = logsDir.replace(/\\/g, '/').toLowerCase();
  if (normResolved === normLogs || normResolved.startsWith(`${normLogs}/`)) {
    throw new Error(`Refusing to write inside protected historical logs/ directory: ${targetPath}`);
  }
  const segments = String(targetPath).replace(/\\/g, '/').split('/').filter(Boolean);
  if (segments.length > 0 && segments[0].toLowerCase() === 'logs') {
    throw new Error(`Refusing to write inside protected historical logs/ directory: ${targetPath}`);
  }
}

/**
 * Normalizes and validates a domain-agnostic Task specification.
 */
export function createTask(spec = {}) {
  if (!spec || typeof spec !== 'object') {
    throw new Error('createTask expects a task specification object.');
  }
  const id = spec.id ? String(spec.id) : `task_${Date.now()}_${++taskCounter}`;
  const kind = VALID_KINDS.has(spec.kind) ? spec.kind : 'custom';
  const goal = String(spec.goal ?? '').trim();
  if (!goal) {
    throw new Error(`Task ${id} requires a non-empty goal.`);
  }

  const rawSchema = spec.outputSchema && typeof spec.outputSchema === 'object' ? spec.outputSchema : {};
  const defaultOutputType = kind === 'code_debug' ? 'files' : 'json';
  const outputType = VALID_OUTPUT_TYPES.has(rawSchema.type) ? rawSchema.type : defaultOutputType;
  const outputSchema = {
    type: outputType,
    requiredFields: Array.isArray(rawSchema.requiredFields)
      ? rawSchema.requiredFields.map(String)
      : [],
  };

  const rawBudget = spec.budget && typeof spec.budget === 'object' ? spec.budget : {};
  const budget = {
    maxRounds: Math.max(1, Math.floor(Number(rawBudget.maxRounds ?? DEFAULT_BUDGET.maxRounds))),
    maxCalls: Math.max(1, Math.floor(Number(rawBudget.maxCalls ?? DEFAULT_BUDGET.maxCalls))),
    maxEscalations: Math.max(0, Math.floor(Number(rawBudget.maxEscalations ?? DEFAULT_BUDGET.maxEscalations))),
    maxBlueBusChars: Math.max(500, Math.floor(Number(rawBudget.maxBlueBusChars ?? DEFAULT_BUDGET.maxBlueBusChars))),
    timeoutMs: Math.max(1000, Math.floor(Number(rawBudget.timeoutMs ?? DEFAULT_BUDGET.timeoutMs))),
  };

  const protectedSet = new Set(['logs/']);
  if (Array.isArray(spec.protectedPaths)) {
    for (const p of spec.protectedPaths) {
      const s = String(p || '').trim();
      if (s) protectedSet.add(s);
    }
  }

  return {
    id,
    kind,
    goal,
    constraints: Array.isArray(spec.constraints) ? spec.constraints.map(String) : [],
    acceptanceCriteria: Array.isArray(spec.acceptanceCriteria) ? spec.acceptanceCriteria.map(String) : [],
    inputs: Array.isArray(spec.inputs)
      ? spec.inputs.map((inp) => ({
          ref: String(inp.ref),
          summary: inp.summary ? String(inp.summary) : '',
          priority: Number.isFinite(inp.priority) ? inp.priority : 1,
        }))
      : [],
    outputSchema,
    budget,
    verifiers: Array.isArray(spec.verifiers) ? [...spec.verifiers] : [],
    protectedPaths: [...protectedSet],
    metadata: spec.metadata && typeof spec.metadata === 'object' ? { ...spec.metadata } : {},
  };
}

function bucketCount(n, thresholds = [1, 3, 8, 20]) {
  for (const t of thresholds) {
    if (n <= t) return `<=${t}`;
  }
  return `>${thresholds[thresholds.length - 1]}`;
}

function inferLanguageHint(refs = []) {
  const counts = new Map();
  for (const r of refs) {
    const ext = path.extname(String(r)).toLowerCase();
    if (!ext) continue;
    counts.set(ext, (counts.get(ext) || 0) + 1);
  }
  let topExt = '';
  let topCount = 0;
  for (const [ext, count] of counts.entries()) {
    if (count > topCount) {
      topExt = ext;
      topCount = count;
    }
  }
  if (['.js', '.mjs', '.cjs'].includes(topExt)) return 'js';
  if (['.ts', '.tsx', '.mts'].includes(topExt)) return 'ts';
  if (topExt === '.py') return 'py';
  if (topExt === '.rs') return 'rs';
  if (topExt === '.go') return 'go';
  if (topExt === '.md' || topExt === '.txt') return 'doc';
  return topExt ? topExt.slice(1) : 'none';
}

/**
 * Computes a compact, deterministic structural signature used by
 * SharedMemoryPool to match cross-task priors and quantify novelty (0..1).
 */
export function computeTaskSignature(task, workspaceStats = {}) {
  const kind = task?.kind || 'custom';
  const fileCount = Number(workspaceStats.fileCount ?? task?.inputs?.length ?? 0);
  const refs = Array.isArray(workspaceStats.refs)
    ? workspaceStats.refs
    : (task?.inputs || []).map((i) => i.ref);
  const languageHint = workspaceStats.languageHint || inferLanguageHint(refs);
  const verifierKinds = Array.isArray(workspaceStats.verifierKinds)
    ? [...new Set(workspaceStats.verifierKinds.map(String))].sort()
    : [...new Set((task?.verifiers || []).map((v) => String(v.kind || v.name || v.level || 'check')))].sort();
  const fileCountBucket = bucketCount(fileCount, [1, 3, 8, 20]);
  const constraintCountBucket = bucketCount((task?.constraints || []).length, [0, 2, 5, 10]);

  const key = [
    kind,
    `lang:${languageHint}`,
    `files:${fileCountBucket}`,
    `v:${verifierKinds.join('+') || 'none'}`,
    `c:${constraintCountBucket}`,
  ].join('|');

  return {
    kind,
    languageHint,
    fileCountBucket,
    verifierKinds,
    constraintCountBucket,
    key,
  };
}
