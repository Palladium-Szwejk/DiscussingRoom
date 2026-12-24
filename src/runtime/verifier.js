/**
 * Composable Verification Spectrum (VerifierSuite) for DiscussingRoom Runtime v0.2.
 *
 * Orders deterministic checks cheapest/hardest first:
 *   1. hard_invariant -> SchemaGuardVerifier (structure + protected paths)
 *   2. hard_exec      -> SyntaxCheckVerifier (node --check / JSON.parse)
 *                     -> CommandVerifier (lint, typecheck, unit tests in sandbox)
 *                     -> ConstraintCheckVerifier (math/logic/general assertions)
 *   3. structural     -> EvidenceRefVerifier (checks cited file/line refs exist)
 *   4. soft_critic    -> advisory signals only (never overrides hard failures)
 */

import fs from 'node:fs';
import path from 'node:path';
import { isProtectedPath, safeRelativePath } from './workspace.js';

const LEVEL_PRIORITY = {
  hard_invariant: 0,
  hard_exec: 1,
  structural: 2,
  soft_critic: 3,
};

function normalizeRel(ref) {
  return String(ref || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function normalizeFailureLines(output, maxLines = 14) {
  const rawLines = String(output || '').split(/\r?\n/).map((l) => l.trimEnd());
  const picked = rawLines.filter(
    (l) =>
      /^(not ok|✖|AssertionError|Error:|TypeError:|ReferenceError:|RangeError:|SyntaxError:|Expected|Actual|\+ actual|- expected|actual:|expected:|operator:|\s+error\b)/i.test(
        l.trim(),
      ) ||
      l.includes('FAILED') ||
      l.includes('ERR_ASSERTION') ||
      /LINT_ERROR|TYPE_ERROR/i.test(l),
  );
  if (picked.length > 0) return picked.slice(0, maxLines);
  return rawLines.map((l) => l.trim()).filter(Boolean).slice(-maxLines);
}

function parseNodeTestCounts(output) {
  const passMatch = output.match(/^[#ℹ]\s*pass\s+(\d+)/m);
  const failMatch = output.match(/^[#ℹ]\s*fail\s+(\d+)/m);
  const totalMatch = output.match(/^[#ℹ]\s*tests\s+(\d+)/m);
  if (passMatch || failMatch || totalMatch) {
    const passedCount = passMatch ? Number(passMatch[1]) : 0;
    const failedCount = failMatch ? Number(failMatch[1]) : 0;
    const totalCount = totalMatch ? Number(totalMatch[1]) : passedCount + failedCount;
    return { passedCount, failedCount, totalCount };
  }
  const tapOk = (output.match(/^ok \d+/gm) || []).length;
  const tapNotOk = (output.match(/^not ok \d+/gm) || []).length;
  return {
    passedCount: tapOk,
    failedCount: tapNotOk,
    totalCount: tapOk + tapNotOk,
  };
}

/**
 * Scans tool output (lint/syntax/test errors) for workspace filenames so
 * the controller knows exactly which refs to fetch via Blue-Bus on failure.
 */
export function extractAffectedRefs(text, knownRefs = []) {
  const normText = String(text || '').replace(/\\/g, '/');
  if (!normText || !Array.isArray(knownRefs) || knownRefs.length === 0) return [];
  const found = [];
  for (const rawRef of knownRefs) {
    const ref = normalizeRel(rawRef);
    if (!ref) continue;
    const base = path.posix.basename(ref);
    if (normText.includes(ref)) {
      found.push(ref);
    } else if (base.length >= 4 && normText.includes(base)) {
      const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^a-zA-Z0-9_.-])${escaped}([:\\s)'"\`,]|$)`);
      if (re.test(normText)) {
        found.push(ref);
      }
    }
  }
  return [...new Set(found)];
}

/**
 * Splits a shell-style command string respecting simple single/double quotes (no shell execution).
 */
export function splitCommandArgs(cmdString) {
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(cmdString || ''))) !== null) {
    tokens.push(m[1] ?? m[2] ?? m[3]);
  }
  return tokens;
}

export class SchemaGuardVerifier {
  constructor({ name = 'schema_guard', costWeight = 1 } = {}) {
    this.name = name;
    this.level = 'hard_invariant';
    this.kind = 'schema';
    this.costWeight = costWeight;
  }

  async verify({ task, candidate, workspace }) {
    const t0 = Date.now();
    const failedDetails = [];
    const affectedRefs = [];
    const protectedPatterns = task?.protectedPaths || workspace?.protectedPaths || ['logs/', '*.test.js', 'spec.md'];

    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return {
        name: this.name,
        level: this.level,
        passed: false,
        score: 0,
        passedCount: 0,
        totalCount: 1,
        failedDetails: ['Candidate must be a valid JSON object.'],
        counterexample: 'Candidate could not be parsed into a JSON object.',
        affectedRefs: [],
        durationMs: Date.now() - t0,
      };
    }

    const outType = task?.outputSchema?.type || 'json';
    if (outType === 'files' || outType === 'patch') {
      const hasFiles = candidate.files && typeof candidate.files === 'object' && !Array.isArray(candidate.files);
      const hasEdits = Array.isArray(candidate.edits);
      if (!hasFiles && !hasEdits) {
        failedDetails.push('Code candidate must include either "files" object or "edits" array.');
      }
      if (hasFiles) {
        for (const rel of Object.keys(candidate.files)) {
          const norm = normalizeRel(rel);
          if (!norm || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel) || norm.split('/').includes('..')) {
            failedDetails.push(`Unsafe patch path: ${rel}`);
            affectedRefs.push(norm || rel);
          } else if (isProtectedPath(norm, protectedPatterns)) {
            failedDetails.push(`Disallowed write to protected path: ${norm}`);
            affectedRefs.push(norm);
          }
        }
      }
      if (hasEdits) {
        for (const edit of candidate.edits) {
          const rawPath = edit?.path || edit?.file || '';
          const norm = normalizeRel(rawPath);
          if (!norm || path.isAbsolute(rawPath) || /^[a-zA-Z]:/.test(rawPath) || norm.split('/').includes('..')) {
            failedDetails.push(`Unsafe edit path: ${rawPath}`);
            affectedRefs.push(norm || rawPath);
          } else if (isProtectedPath(norm, protectedPatterns)) {
            failedDetails.push(`Disallowed edit to protected path: ${norm}`);
            affectedRefs.push(norm);
          }
        }
      }
    }

    for (const field of task?.outputSchema?.requiredFields || []) {
      if (!(field in candidate) || candidate[field] === undefined) {
        failedDetails.push(`Missing required field: ${field}`);
      }
    }

    const passed = failedDetails.length === 0;
    return {
      name: this.name,
      level: this.level,
      passed,
      score: passed ? 1 : 0,
      passedCount: passed ? 1 : 0,
      totalCount: 1,
      failedDetails,
      counterexample: passed ? '' : failedDetails.slice(0, 6).join(' | '),
      affectedRefs: [...new Set(affectedRefs)],
      durationMs: Date.now() - t0,
    };
  }
}

export class SyntaxCheckVerifier {
  constructor({ name = 'syntax_check', costWeight = 2 } = {}) {
    this.name = name;
    this.level = 'hard_exec';
    this.kind = 'syntax';
    this.costWeight = costWeight;
  }

  async verify({ sandbox }) {
    const t0 = Date.now();
    if (!sandbox || sandbox.kind !== 'repo' || !sandbox.dir) {
      return {
        name: this.name,
        level: this.level,
        passed: true,
        score: 1,
        passedCount: 1,
        totalCount: 1,
        failedDetails: [],
        counterexample: '',
        affectedRefs: [],
        durationMs: Date.now() - t0,
      };
    }

    const touched = [...(sandbox.touchedFiles || [])];
    if (touched.length === 0) {
      return {
        name: this.name,
        level: this.level,
        passed: true,
        score: 1,
        passedCount: 0,
        totalCount: 0,
        failedDetails: [],
        counterexample: '',
        affectedRefs: [],
        durationMs: Date.now() - t0,
      };
    }

    let checked = 0;
    let passedCount = 0;
    const failedDetails = [];
    const affectedRefs = [];

    for (const rel of touched) {
      const ext = path.extname(rel).toLowerCase();
      let abs;
      try {
        abs = safeRelativePath(sandbox.dir, rel).abs;
      } catch (err) {
        checked += 1;
        failedDetails.push(`${rel}: ${err.message}`);
        affectedRefs.push(rel);
        continue;
      }
      if (!fs.existsSync(abs)) continue;

      if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
        checked += 1;
        const srcText = fs.readFileSync(abs, 'utf8');
        const looksEsm = ext === '.mjs' || (ext === '.js' && /(^|\r?\n)\s*(import|export)\b/.test(srcText));
        let proc;
        if (looksEsm && ext === '.js') {
          // Node.js 24+ `node --check file.js` can exit 0 silently for invalid ESM syntax
          // when no package.json declares "type":"module"; check via temp .mjs instead.
          const tmpMjs = `${abs}.dr-syntax-check.mjs`;
          fs.writeFileSync(tmpMjs, srcText, 'utf8');
          try {
            proc = sandbox.exec(process.execPath, ['--check', tmpMjs], { timeoutMs: 10000 });
          } finally {
            try {
              fs.rmSync(tmpMjs, { force: true });
            } catch {
              // ignore cleanup failure inside sandbox
            }
          }
        } else {
          proc = sandbox.exec(process.execPath, ['--check', abs], { timeoutMs: 10000 });
        }
        if (proc.exitCode === 0 && !proc.error) {
          passedCount += 1;
        } else {
          const msg = (proc.stderr || proc.stdout || proc.error || 'Syntax error').trim().split(/\r?\n/).slice(0, 4).join(' ');
          failedDetails.push(`Syntax error in ${rel}: ${msg}`);
          affectedRefs.push(rel);
        }
      } else if (ext === '.json') {
        checked += 1;
        try {
          JSON.parse(fs.readFileSync(abs, 'utf8'));
          passedCount += 1;
        } catch (err) {
          failedDetails.push(`Invalid JSON in ${rel}: ${err.message}`);
          affectedRefs.push(rel);
        }
      }
    }

    const passed = failedDetails.length === 0;
    return {
      name: this.name,
      level: this.level,
      passed,
      score: checked > 0 ? Number((passedCount / checked).toFixed(4)) : 1,
      passedCount,
      totalCount: checked,
      failedDetails,
      counterexample: passed ? '' : failedDetails.slice(0, 6).join(' | '),
      affectedRefs: [...new Set(affectedRefs)],
      durationMs: Date.now() - t0,
    };
  }
}

export class CommandVerifier {
  constructor({
    name = 'command_check',
    command,
    args = [],
    kind = 'test',
    parser = 'auto',
    timeoutMs = 20000,
    costWeight = null,
    expectedTotal = null,
  } = {}) {
    if (!command) {
      throw new Error('CommandVerifier requires a command.');
    }
    this.name = name;
    this.level = 'hard_exec';
    this.kind = kind;
    this.command = command;
    this.args = Array.isArray(args) ? [...args] : [];
    this.parser = parser;
    this.timeoutMs = timeoutMs;
    this.expectedTotal = expectedTotal;
    this.costWeight = costWeight ?? (kind === 'lint' || kind === 'typecheck' ? 3 : 5);
  }

  async verify({ sandbox, workspace }) {
    const t0 = Date.now();
    if (!sandbox || sandbox.kind !== 'repo') {
      return {
        name: this.name,
        level: this.level,
        passed: false,
        score: 0,
        passedCount: 0,
        totalCount: 1,
        failedDetails: [`CommandVerifier "${this.name}" requires a RepoWorkspace sandbox.`],
        counterexample: 'Subprocess verifier cannot run without a repo sandbox.',
        affectedRefs: [],
        durationMs: Date.now() - t0,
      };
    }

    const proc = sandbox.exec(this.command, this.args, { timeoutMs: this.timeoutMs });
    const combined = `${proc.stdout || ''}\n${proc.stderr || ''}`;
    const knownRefs = workspace ? workspace.listRefs({ maxFiles: 200 }).map((r) => r.ref) : [];
    const affectedRefs = extractAffectedRefs(combined, knownRefs);

    let passedCount = 0;
    let totalCount = 1;
    let passed = false;

    const useNodeTestParser =
      this.parser === 'node_test' ||
      (this.parser === 'auto' &&
        (this.args.includes('--test') || /^[#ℹ]\s*(pass|fail|tests)\s+\d+/m.test(combined)));

    if (useNodeTestParser) {
      const counts = parseNodeTestCounts(combined);
      totalCount = Math.max(counts.totalCount, this.expectedTotal ?? 0, 1);
      passedCount = counts.passedCount;
      passed = !proc.error && !proc.timedOut && proc.exitCode === 0 && counts.failedCount === 0 && counts.passedCount > 0;
    } else {
      passed = !proc.error && !proc.timedOut && proc.exitCode === 0;
      passedCount = passed ? 1 : 0;
      totalCount = 1;
    }

    const failedDetails = passed ? [] : normalizeFailureLines(combined, 14);
    if (proc.timedOut) {
      failedDetails.unshift(`Command timed out after ${this.timeoutMs}ms: ${this.command}`);
    } else if (proc.error) {
      failedDetails.unshift(`Process error: ${proc.error}`);
    }

    return {
      name: this.name,
      level: this.level,
      passed,
      score: totalCount > 0 ? Number((passedCount / totalCount).toFixed(4)) : passed ? 1 : 0,
      passedCount,
      totalCount,
      failedDetails,
      counterexample: passed ? '' : failedDetails.slice(0, 8).join(' ; ') || `Command exited with code ${proc.exitCode}`,
      affectedRefs,
      durationMs: Date.now() - t0,
    };
  }
}

export class ConstraintCheckVerifier {
  constructor({ name = 'constraint_check', check, costWeight = 2 } = {}) {
    if (typeof check !== 'function') {
      throw new Error('ConstraintCheckVerifier requires a check(candidate, ctx) function.');
    }
    this.name = name;
    this.level = 'hard_exec';
    this.kind = 'constraint';
    this.check = check;
    this.costWeight = costWeight;
  }

  async verify({ task, candidate, workspace, blackboard }) {
    const t0 = Date.now();
    const raw = await this.check(candidate, { task, workspace, blackboard });
    const totalCount = Math.max(1, Number(raw?.totalCount ?? 1));
    const passed = Boolean(raw?.passed);
    const passedCount = raw?.passedCount !== undefined ? Number(raw.passedCount) : passed ? totalCount : 0;
    const failedDetails = Array.isArray(raw?.failedDetails) ? raw.failedDetails.map(String) : [];
    const affectedRefs = Array.isArray(raw?.affectedRefs) ? raw.affectedRefs.map(String) : [];
    return {
      name: this.name,
      level: this.level,
      passed,
      score: totalCount > 0 ? Number((passedCount / totalCount).toFixed(4)) : passed ? 1 : 0,
      passedCount,
      totalCount,
      failedDetails,
      counterexample: passed
        ? ''
        : String(raw?.counterexample || failedDetails.slice(0, 6).join(' | ') || 'Constraint check failed.'),
      affectedRefs,
      durationMs: Date.now() - t0,
    };
  }
}

export class EvidenceRefVerifier {
  constructor({ name = 'evidence_refs', costWeight = 2 } = {}) {
    this.name = name;
    this.level = 'structural';
    this.kind = 'evidence';
    this.costWeight = costWeight;
  }

  async verify({ candidate, workspace, blackboard }) {
    const t0 = Date.now();
    const refsToCheck = new Set();
    if (Array.isArray(candidate?.evidenceRefs)) {
      for (const r of candidate.evidenceRefs) refsToCheck.add(String(r));
    }
    if (blackboard && typeof blackboard.collectEvidenceRefs === 'function') {
      for (const r of blackboard.collectEvidenceRefs()) refsToCheck.add(String(r));
    }

    if (refsToCheck.size === 0) {
      return {
        name: this.name,
        level: this.level,
        passed: true,
        score: 1,
        passedCount: 0,
        totalCount: 0,
        failedDetails: [],
        counterexample: '',
        affectedRefs: [],
        durationMs: Date.now() - t0,
      };
    }

    let validCount = 0;
    const failedDetails = [];
    const affectedRefs = [];

    for (const rawRef of refsToCheck) {
      // Supports "path/file.js", "path/file.js:12", "path/file.js:12-20"
      const match = rawRef.match(/^(.+?)(?::(\d+)(?:-(\d+))?)?$/);
      const refPath = normalizeRel(match ? match[1] : rawRef);
      const lineStart = match && match[2] ? Number(match[2]) : null;
      const lineEnd = match && match[3] ? Number(match[3]) : lineStart;

      if (!workspace || !workspace.hasRef(refPath)) {
        failedDetails.push(`Hallucinated or missing evidenceRef: ${rawRef}`);
        affectedRefs.push(refPath);
        continue;
      }

      if (lineStart !== null) {
        try {
          const meta = workspace.readRef(refPath, { startLine: 1, endLine: 1, maxChars: 100 });
          if (lineStart < 1 || lineEnd > meta.totalLines || lineEnd < lineStart) {
            failedDetails.push(
              `EvidenceRef line range out of bounds: ${rawRef} (file has ${meta.totalLines} lines)`,
            );
            affectedRefs.push(refPath);
            continue;
          }
        } catch (err) {
          failedDetails.push(`Failed reading evidenceRef ${rawRef}: ${err.message}`);
          affectedRefs.push(refPath);
          continue;
        }
      }
      validCount += 1;
    }

    const totalCount = refsToCheck.size;
    const passed = failedDetails.length === 0;
    return {
      name: this.name,
      level: this.level,
      passed,
      score: totalCount > 0 ? Number((validCount / totalCount).toFixed(4)) : 1,
      passedCount: validCount,
      totalCount,
      failedDetails,
      counterexample: passed ? '' : failedDetails.slice(0, 6).join(' | '),
      affectedRefs: [...new Set(affectedRefs)],
      durationMs: Date.now() - t0,
    };
  }
}

export class VerifierSuite {
  constructor(verifiers = []) {
    this.verifiers = [...verifiers].sort((a, b) => {
      const pa = LEVEL_PRIORITY[a.level] ?? 9;
      const pb = LEVEL_PRIORITY[b.level] ?? 9;
      if (pa !== pb) return pa - pb;
      return (a.costWeight ?? 5) - (b.costWeight ?? 5);
    });
  }

  getVerifierKinds() {
    return this.verifiers.map((v) => v.kind || v.name || v.level);
  }

  async verify({ task, candidate, workspace, blackboard = null }) {
    const t0 = Date.now();
    const reports = [];
    const softSignals = [];
    const allAffected = new Set();
    let sandbox = null;

    try {
      // Run schema guard before creating a sandbox if present
      const schemaGuard = this.verifiers.find((v) => v.level === 'hard_invariant');
      if (schemaGuard) {
        const rep = await schemaGuard.verify({ task, candidate, workspace, sandbox: null, blackboard });
        reports.push(rep);
        for (const r of rep.affectedRefs || []) allAffected.add(r);
        if (!rep.passed) {
          return {
            passed: false,
            hardPassed: false,
            score: rep.score ?? 0,
            passedCount: rep.passedCount ?? 0,
            totalCount: rep.totalCount ?? 1,
            failedVerifier: rep.name,
            counterexample: rep.counterexample,
            failedDetails: rep.failedDetails,
            affectedRefs: [...allAffected],
            reports,
            softSignals,
            durationMs: Date.now() - t0,
          };
        }
      }

      if (workspace) {
        sandbox = workspace.createSandbox();
        const applyRes = sandbox.applyCandidate(candidate);
        if (!applyRes.ok) {
          for (const r of applyRes.affectedRefs || []) allAffected.add(r);
          return {
            passed: false,
            hardPassed: false,
            score: 0,
            passedCount: 0,
            totalCount: 1,
            failedVerifier: 'sandbox_apply',
            counterexample: applyRes.counterexample,
            failedDetails: applyRes.errors,
            affectedRefs: [...allAffected],
            reports: [
              ...reports,
              {
                name: 'sandbox_apply',
                level: 'hard_invariant',
                passed: false,
                score: 0,
                passedCount: 0,
                totalCount: 1,
                failedDetails: applyRes.errors,
                counterexample: applyRes.counterexample,
                affectedRefs: applyRes.affectedRefs,
                durationMs: 0,
              },
            ],
            softSignals,
            durationMs: Date.now() - t0,
          };
        }
      }

      let hardPassed = true;
      let failedVerifier = null;
      let counterexample = '';
      let failedDetails = [];
      let totalWeight = 0;
      let weightedPassed = 0;
      let primaryPassedCount = 0;
      let primaryTotalCount = 0;

      for (const verifier of this.verifiers) {
        if (verifier === schemaGuard) continue;
        const rep = await verifier.verify({ task, candidate, workspace, sandbox, blackboard });
        reports.push(rep);
        for (const r of rep.affectedRefs || []) allAffected.add(r);

        if (verifier.level === 'soft_critic') {
          softSignals.push(rep);
          continue;
        }

        const w = verifier.level === 'hard_exec' ? 2 : 1;
        totalWeight += w;
        weightedPassed += w * (rep.score ?? (rep.passed ? 1 : 0));
        primaryPassedCount += rep.passedCount ?? (rep.passed ? 1 : 0);
        primaryTotalCount += Math.max(rep.totalCount ?? 0, rep.passed ? 0 : 1);

        if (!rep.passed) {
          if (verifier.level === 'hard_exec' || verifier.level === 'hard_invariant') {
            hardPassed = false;
            failedVerifier = rep.name;
            counterexample = rep.counterexample;
            failedDetails = rep.failedDetails || [];
            break; // Fail-fast on hard failure
          }
          if (!failedVerifier) {
            failedVerifier = rep.name;
            counterexample = rep.counterexample;
            failedDetails = rep.failedDetails || [];
          }
        }
      }

      const allPassed = hardPassed && reports.every((r) => r.level === 'soft_critic' || r.passed);
      const score = totalWeight > 0 ? Number((weightedPassed / totalWeight).toFixed(4)) : allPassed ? 1 : 0;

      return {
        passed: allPassed,
        hardPassed,
        score,
        passedCount: primaryPassedCount,
        totalCount: Math.max(1, primaryTotalCount),
        failedVerifier: allPassed ? null : failedVerifier,
        counterexample: allPassed ? '' : counterexample,
        failedDetails: allPassed ? [] : failedDetails,
        affectedRefs: [...allAffected],
        reports,
        softSignals,
        durationMs: Date.now() - t0,
      };
    } finally {
      if (sandbox) sandbox.cleanup();
    }
  }
}
