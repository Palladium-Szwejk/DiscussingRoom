/**
 * Executable VerifierGate (Third-Factor Objective Signal).
 *
 * Uniform verification interface for both tracks:
 *   - mode: 'math' -> runs task.verify(candidate) and formats exact failing constraints
 *   - mode: 'code' -> copies task.taskDir into an isolated OS temp dir, applies
 *                     candidate.files safely, runs `node --test`, parses pass/fail,
 *                     and cleans up the temp dir in `finally`. Never mutates source.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function normalizeFailureLines(output, maxLines = 14) {
  const lines = String(output || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(
      (l) =>
        /^(not ok|✖|AssertionError|Error:|TypeError:|ReferenceError:|RangeError:|SyntaxError:|Expected|Actual|\+ actual|- expected|actual:|expected:|operator:)/i.test(
          l.trim(),
        ) || l.includes('FAILED') || l.includes('ERR_ASSERTION'),
    );
  const picked = lines.slice(0, maxLines);
  if (picked.length > 0) return picked;
  return String(output || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-maxLines);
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

function safeRelativeTarget(baseDir, relPath) {
  const cleaned = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..')) {
    throw new Error(`Unsafe relative patch path: ${relPath}`);
  }
  const resolved = path.resolve(baseDir, cleaned);
  const baseResolved = path.resolve(baseDir) + path.sep;
  if (!resolved.startsWith(baseResolved)) {
    throw new Error(`Patch path escapes temp dir: ${relPath}`);
  }
  return resolved;
}

export class VerifierGate {
  constructor(options = {}) {
    this.timeoutMs = options.timeoutMs ?? 15000;
  }

  async verify(task, candidate) {
    const mode = task.verifierMode || (task.track === 'code' ? 'code' : 'math');
    if (mode === 'math') {
      return this.verifyMath(task, candidate);
    }
    if (mode === 'code') {
      return this.verifyCode(task, candidate);
    }
    throw new Error(`Unsupported verifier mode: ${mode}`);
  }

  async verifyMath(task, candidate) {
    if (!candidate || typeof candidate !== 'object') {
      return {
        passed: false,
        score: 0,
        passedCount: 0,
        totalCount: task.totalConstraints ?? 1,
        failedDetails: ['Invalid or unparseable math candidate JSON.'],
        counterexample: 'Candidate could not be parsed into the required JSON structure.',
      };
    }
    const raw = await task.verify(candidate);
    const totalCount = raw.totalCount ?? 1;
    const passedCount = raw.passedCount ?? (raw.passed ? totalCount : 0);
    const failedDetails = Array.isArray(raw.failedDetails) ? raw.failedDetails : [];
    const passed = Boolean(raw.passed);
    return {
      passed,
      score: totalCount > 0 ? Number((passedCount / totalCount).toFixed(4)) : passed ? 1 : 0,
      passedCount,
      totalCount,
      failedDetails,
      counterexample: passed
        ? ''
        : raw.counterexample || failedDetails.slice(0, 6).join(' | ') || 'Constraint check failed.',
    };
  }

  verifyCode(task, candidate) {
    if (!task.taskDir || !fs.existsSync(task.taskDir)) {
      throw new Error(`Missing code task directory: ${task.taskDir}`);
    }
    const filesMap = candidate?.files;
    if (filesMap !== undefined && (typeof filesMap !== 'object' || filesMap === null)) {
      return {
        passed: false,
        score: 0,
        passedCount: 0,
        totalCount: task.totalTests ?? 1,
        failedDetails: ['Candidate.files must be an object mapping relative filenames to full file contents.'],
        counterexample: 'Invalid patch format: expected { "files": { "file.js": "..." } }.',
      };
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-verify-'));
    try {
      fs.cpSync(task.taskDir, tmpDir, { recursive: true });

      const forbiddenTestFile = task.testFile || 'tests.test.js';
      if (filesMap) {
        for (const [relPath, content] of Object.entries(filesMap)) {
          const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
          if (norm === forbiddenTestFile || norm.endsWith('.test.js') || norm === 'spec.md') {
            return {
              passed: false,
              score: 0,
              passedCount: 0,
              totalCount: task.totalTests ?? 1,
              failedDetails: [`Disallowed patch target: ${norm}`],
              counterexample: `Agents may only patch source files, not ${norm}.`,
            };
          }
          const target = safeRelativeTarget(tmpDir, norm);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, String(content), 'utf8');
        }
      }

      const testTarget = path.join(tmpDir, forbiddenTestFile);
      const proc = spawnSync(process.execPath, ['--test', testTarget], {
        cwd: tmpDir,
        encoding: 'utf8',
        timeout: this.timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
      });

      const combined = `${proc.stdout || ''}\n${proc.stderr || ''}`;
      const counts = parseNodeTestCounts(combined);
      const totalCount = Math.max(counts.totalCount, task.totalTests ?? 0, 1);
      const passed =
        !proc.error && proc.status === 0 && counts.failedCount === 0 && counts.passedCount > 0;
      const failedDetails = passed ? [] : normalizeFailureLines(combined, 14);
      if (proc.error) {
        failedDetails.unshift(`Process error: ${proc.error.message}`);
      }
      return {
        passed,
        score: Number((counts.passedCount / totalCount).toFixed(4)),
        passedCount: counts.passedCount,
        totalCount,
        failedDetails,
        counterexample: passed ? '' : failedDetails.slice(0, 8).join(' ; '),
      };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}
