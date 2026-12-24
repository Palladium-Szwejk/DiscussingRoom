/**
 * Isolated Workspace abstractions for DiscussingRoom Runtime v0.2.
 *
 * Provides:
 *   - safeRelativePath(): path-traversal & drive-escape protection
 *   - isProtectedPath(): blocks writes to logs/, .git/, *.test.js, spec.md, etc.
 *   - applyEditsToText(): deterministic search/replace patcher with diagnostics
 *   - RepoWorkspace: read-only slicing + Blue-Bus readRef + os.tmpdir() sandbox
 *   - MemoryWorkspace: lightweight in-memory workspace for general reasoning tasks
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const DEFAULT_IGNORE_DIRS = ['.git', 'node_modules', '.discussing-room', 'logs'];
const DEFAULT_PROTECTED_PATHS = ['logs/', '.git/', '*.test.js', 'spec.md'];
const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.jsx',
  '.json', '.md', '.txt', '.py', '.rs', '.go', '.java', '.c', '.h', '.cpp',
  '.yaml', '.yml', '.toml', '.css', '.html', '.sql', '.sh', '.ps1',
]);

function normalizeRel(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

/**
 * Validates that `relPath` stays strictly inside `baseDir`.
 */
export function safeRelativePath(baseDir, relPath) {
  const raw = String(relPath || '');
  if (!raw || path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw)) {
    throw new Error(`Unsafe absolute or empty relative path: ${relPath}`);
  }
  const cleaned = normalizeRel(raw);
  if (!cleaned || cleaned.split('/').includes('..')) {
    throw new Error(`Unsafe relative path traversal: ${relPath}`);
  }
  const baseResolved = path.resolve(baseDir);
  const resolved = path.resolve(baseResolved, cleaned);
  const prefix = baseResolved.endsWith(path.sep) ? baseResolved : `${baseResolved}${path.sep}`;
  if (resolved !== baseResolved && !resolved.startsWith(prefix)) {
    throw new Error(`Path escapes workspace root: ${relPath}`);
  }
  return { rel: cleaned, abs: resolved };
}

function globToRegExp(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::DOUBLE_STAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/::DOUBLE_STAR::/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

/**
 * Checks whether a relative path matches any protected pattern.
 */
export function isProtectedPath(relPath, protectedPatterns = DEFAULT_PROTECTED_PATHS) {
  const norm = normalizeRel(relPath);
  const lower = norm.toLowerCase();
  const baseName = path.posix.basename(norm);

  for (const rawPattern of protectedPatterns || []) {
    const p = normalizeRel(rawPattern);
    if (!p) continue;
    const pLower = p.toLowerCase();

    if (p.endsWith('/')) {
      const dirPrefix = pLower;
      if (lower === dirPrefix.slice(0, -1) || lower.startsWith(dirPrefix)) {
        return true;
      }
      continue;
    }

    if (p.includes('*')) {
      const re = globToRegExp(p);
      if (re.test(norm)) return true;
      if (!p.includes('/') && re.test(baseName)) return true;
      continue;
    }

    if (lower === pLower) return true;
  }
  return false;
}

/**
 * Applies a sequence of `{ search, replace }` edits to `originalText`.
 * Fails cleanly if a `search` snippet is missing or ambiguous (matches >1 place).
 */
export function applyEditsToText(originalText, edits) {
  let content = String(originalText ?? '');
  if (!Array.isArray(edits) || edits.length === 0) {
    return { ok: true, content, appliedCount: 0 };
  }
  for (let i = 0; i < edits.length; i += 1) {
    const edit = edits[i];
    const search = edit?.search;
    const replace = edit?.replace;
    if (typeof search !== 'string' || search.length === 0) {
      return {
        ok: false,
        content: String(originalText ?? ''),
        error: `Edit #${i + 1} requires a non-empty string "search" block.`,
      };
    }
    if (typeof replace !== 'string') {
      return {
        ok: false,
        content: String(originalText ?? ''),
        error: `Edit #${i + 1} requires a string "replace" block.`,
      };
    }
    const firstIdx = content.indexOf(search);
    if (firstIdx === -1) {
      const preview = search.replace(/\s+/g, ' ').trim().slice(0, 100);
      return {
        ok: false,
        content: String(originalText ?? ''),
        error: `Edit #${i + 1} search block not found: "${preview}"`,
      };
    }
    const secondIdx = content.indexOf(search, firstIdx + search.length);
    if (secondIdx !== -1 && !edit.allowMultiple) {
      const preview = search.replace(/\s+/g, ' ').trim().slice(0, 100);
      return {
        ok: false,
        content: String(originalText ?? ''),
        error: `Edit #${i + 1} search block is ambiguous (matched multiple locations): "${preview}"`,
      };
    }
    if (edit.allowMultiple) {
      content = content.split(search).join(replace);
    } else {
      content = `${content.slice(0, firstIdx)}${replace}${content.slice(firstIdx + search.length)}`;
    }
  }
  return { ok: true, content, appliedCount: edits.length };
}

function formatWithLineNumbers(text, startLine = 1) {
  const lines = String(text || '').split(/\r?\n/);
  return lines.map((line, idx) => `${startLine + idx}: ${line}`).join('\n');
}

function walkRepo(rootDir, currentDir, ignoreSet, extensionsSet, maxFiles, results) {
  if (results.length >= maxFiles) return;
  let entries;
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (results.length >= maxFiles) break;
    const abs = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      if (ignoreSet.has(entry.name.toLowerCase())) continue;
      walkRepo(rootDir, abs, ignoreSet, extensionsSet, maxFiles, results);
    } else if (entry.isFile()) {
      const rel = normalizeRel(path.relative(rootDir, abs));
      const ext = path.extname(entry.name).toLowerCase();
      if (extensionsSet && !extensionsSet.has(ext)) continue;
      let stat;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      let lineCount = 0;
      if (TEXT_EXTENSIONS.has(ext) && stat.size <= 512 * 1024) {
        try {
          const text = fs.readFileSync(abs, 'utf8');
          lineCount = text.length === 0 ? 0 : text.split(/\r?\n/).length;
        } catch {
          lineCount = 0;
        }
      }
      results.push({ ref: rel, sizeBytes: stat.size, lineCount, ext });
    }
  }
}

export class RepoWorkspace {
  constructor({
    rootDir,
    protectedPaths = DEFAULT_PROTECTED_PATHS,
    ignoreDirs = DEFAULT_IGNORE_DIRS,
  } = {}) {
    if (!rootDir || !fs.existsSync(rootDir)) {
      throw new Error(`RepoWorkspace rootDir does not exist: ${rootDir}`);
    }
    this.rootDir = path.resolve(rootDir);
    this.kind = 'repo';
    this.protectedPaths = [...new Set(['logs/', '.git/', ...(protectedPaths || [])])];
    this.ignoreDirs = [...new Set((ignoreDirs || DEFAULT_IGNORE_DIRS).map((d) => String(d).toLowerCase()))];
  }

  listRefs({ extensions = null, maxFiles = 200 } = {}) {
    const ignoreSet = new Set(this.ignoreDirs);
    const extSet = Array.isArray(extensions)
      ? new Set(extensions.map((e) => (e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`)))
      : null;
    const results = [];
    walkRepo(this.rootDir, this.rootDir, ignoreSet, extSet, maxFiles, results);
    return results;
  }

  getStats() {
    const refs = this.listRefs({ maxFiles: 200 });
    return {
      fileCount: refs.length,
      refs: refs.map((r) => r.ref),
    };
  }

  hasRef(ref) {
    try {
      const { abs } = safeRelativePath(this.rootDir, ref);
      return fs.existsSync(abs) && fs.statSync(abs).isFile();
    } catch {
      return false;
    }
  }

  readRef(ref, { startLine = 1, endLine = null, maxChars = 6000 } = {}) {
    const { rel, abs } = safeRelativePath(this.rootDir, ref);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      throw new Error(`Workspace ref not found: ${rel}`);
    }
    const raw = fs.readFileSync(abs, 'utf8');
    const lines = raw.split(/\r?\n/);
    const totalLines = lines.length;
    const sLine = Math.max(1, Math.floor(Number(startLine) || 1));
    const eLine = endLine !== null && Number.isFinite(Number(endLine))
      ? Math.min(totalLines, Math.max(sLine, Math.floor(Number(endLine))))
      : totalLines;
    let slice = lines.slice(sLine - 1, eLine).join('\n');
    let truncated = eLine < totalLines || sLine > 1;
    if (slice.length > maxChars) {
      slice = slice.slice(0, Math.max(0, maxChars - 18)) + '\n... [truncated]';
      truncated = true;
    }
    return {
      ref: rel,
      content: slice,
      startLine: sLine,
      endLine: eLine,
      totalLines,
      sizeBytes: Buffer.byteLength(raw, 'utf8'),
      truncated,
    };
  }

  planSlices({ maxSlices = 3, maxCharsPerSlice = 6000, focusRefs = null } = {}) {
    const allRefs = this.listRefs({ maxFiles: 120 });
    let candidateRefs = allRefs;
    if (Array.isArray(focusRefs) && focusRefs.length > 0) {
      const focusNorm = new Set(focusRefs.map(normalizeRel));
      const focused = allRefs.filter((r) => focusNorm.has(r.ref));
      if (focused.length > 0) candidateRefs = focused;
    }
    // Prefer readable text source files; skip protected test files when planning slices only if enough sources exist
    const textRefs = candidateRefs.filter((r) => TEXT_EXTENSIONS.has(r.ext) && r.sizeBytes <= 256 * 1024);
    const ordered = textRefs.length > 0 ? textRefs : candidateRefs;
    if (ordered.length === 0) return [];

    const k = Math.max(1, Math.min(Number(maxSlices) || 3, ordered.length));
    const buckets = Array.from({ length: k }, (_, i) => ({
      id: `slice_${i + 1}`,
      refs: [],
      parts: [],
      usedChars: 0,
    }));

    // Round-robin balanced packing
    for (let i = 0; i < ordered.length; i += 1) {
      const item = ordered[i];
      const bucket = buckets[i % k];
      const remaining = maxCharsPerSlice - bucket.usedChars;
      if (remaining < 120) continue;
      let read;
      try {
        read = this.readRef(item.ref, { maxChars: Math.max(200, Math.min(remaining - 60, 2800)) });
      } catch {
        continue;
      }
      const block = `--- FILE: ${item.ref} (lines ${read.startLine}-${read.endLine}/${read.totalLines}) ---\n${formatWithLineNumbers(read.content, read.startLine)}`;
      bucket.refs.push(item.ref);
      bucket.parts.push(block);
      bucket.usedChars += block.length + 2;
    }

    return buckets
      .filter((b) => b.refs.length > 0)
      .map((b) => ({
        id: b.id,
        refs: b.refs,
        content: b.parts.join('\n\n'),
        sizeBytes: Buffer.byteLength(b.parts.join('\n\n'), 'utf8'),
      }));
  }

  createSandbox() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-v02-sandbox-'));
    const skipCopy = new Set(['.git', '.discussing-room', 'logs']);
    fs.cpSync(this.rootDir, tmpDir, {
      recursive: true,
      filter: (src) => {
        if (src === this.rootDir) return true;
        const rel = normalizeRel(path.relative(this.rootDir, src));
        const firstSeg = rel.split('/')[0].toLowerCase();
        return !skipCopy.has(firstSeg);
      },
    });

    const touchedFiles = new Set();
    const protectedPatterns = this.protectedPaths;

    return {
      kind: 'repo',
      dir: tmpDir,
      touchedFiles,
      applyCandidate(candidate) {
        const errors = [];
        const affectedRefs = [];
        const stagedWrites = [];

        if (!candidate || typeof candidate !== 'object') {
          return {
            ok: false,
            errors: ['Candidate must be a JSON object.'],
            counterexample: 'Candidate could not be parsed as a JSON object.',
            affectedRefs: [],
            touchedFiles: [],
          };
        }

        // Validate & stage full-file writes (`candidate.files`)
        if (candidate.files !== undefined) {
          if (typeof candidate.files !== 'object' || candidate.files === null || Array.isArray(candidate.files)) {
            return {
              ok: false,
              errors: ['candidate.files must be an object mapping relative paths to string contents.'],
              counterexample: 'Invalid candidate.files format.',
              affectedRefs: [],
              touchedFiles: [],
            };
          }
          for (const [relPath, content] of Object.entries(candidate.files)) {
            let safe;
            try {
              safe = safeRelativePath(tmpDir, relPath);
            } catch (err) {
              errors.push(err.message);
              affectedRefs.push(normalizeRel(relPath));
              continue;
            }
            if (isProtectedPath(safe.rel, protectedPatterns)) {
              errors.push(`Disallowed patch target (protected): ${safe.rel}`);
              affectedRefs.push(safe.rel);
              continue;
            }
            stagedWrites.push({ rel: safe.rel, abs: safe.abs, content: String(content) });
          }
        }

        // Validate & stage search/replace patches (`candidate.edits`)
        if (candidate.edits !== undefined) {
          if (!Array.isArray(candidate.edits)) {
            return {
              ok: false,
              errors: ['candidate.edits must be an array of { path, search, replace } objects.'],
              counterexample: 'Invalid candidate.edits format.',
              affectedRefs: [],
              touchedFiles: [],
            };
          }
          const byFile = new Map();
          for (const edit of candidate.edits) {
            const rawPath = edit?.path || edit?.file;
            let safe;
            try {
              safe = safeRelativePath(tmpDir, rawPath);
            } catch (err) {
              errors.push(err.message);
              affectedRefs.push(normalizeRel(rawPath));
              continue;
            }
            if (isProtectedPath(safe.rel, protectedPatterns)) {
              errors.push(`Disallowed edit target (protected): ${safe.rel}`);
              affectedRefs.push(safe.rel);
              continue;
            }
            if (!byFile.has(safe.rel)) {
              byFile.set(safe.rel, { rel: safe.rel, abs: safe.abs, edits: [] });
            }
            byFile.get(safe.rel).edits.push(edit);
          }

          for (const entry of byFile.values()) {
            const stagedFull = stagedWrites.find((w) => w.rel === entry.rel);
            const exists = fs.existsSync(entry.abs);
            if (!stagedFull && !exists) {
              errors.push(`Cannot apply edit to missing file: ${entry.rel}`);
              affectedRefs.push(entry.rel);
              continue;
            }
            const baseContent = stagedFull ? stagedFull.content : fs.readFileSync(entry.abs, 'utf8');
            const patched = applyEditsToText(baseContent, entry.edits);
            if (!patched.ok) {
              errors.push(`${entry.rel}: ${patched.error}`);
              affectedRefs.push(entry.rel);
              continue;
            }
            if (stagedFull) {
              stagedFull.content = patched.content;
            } else {
              stagedWrites.push({ rel: entry.rel, abs: entry.abs, content: patched.content });
            }
          }
        }

        if (errors.length > 0) {
          return {
            ok: false,
            errors,
            counterexample: errors.slice(0, 6).join(' | '),
            affectedRefs: [...new Set(affectedRefs)],
            touchedFiles: [],
          };
        }

        for (const w of stagedWrites) {
          fs.mkdirSync(path.dirname(w.abs), { recursive: true });
          fs.writeFileSync(w.abs, w.content, 'utf8');
          touchedFiles.add(w.rel);
        }

        return {
          ok: true,
          errors: [],
          counterexample: '',
          affectedRefs: [],
          touchedFiles: [...touchedFiles],
        };
      },

      exec(command, args = [], { timeoutMs = 20000, env = {} } = {}) {
        const t0 = Date.now();
        // Strip parent node:test context so nested `node --test` runs execute cleanly inside sandboxes
        const cleanEnv = { ...process.env };
        delete cleanEnv.NODE_TEST_CONTEXT;
        delete cleanEnv.NODE_TEST_IPC;
        const proc = spawnSync(command, args, {
          cwd: tmpDir,
          encoding: 'utf8',
          timeout: timeoutMs,
          maxBuffer: 4 * 1024 * 1024,
          env: { ...cleanEnv, ...env },
          windowsHide: true,
        });
        const durationMs = Date.now() - t0;
        const timedOut = Boolean(proc.error && proc.error.code === 'ETIMEDOUT');
        return {
          exitCode: proc.status ?? (proc.error ? 1 : 0),
          stdout: proc.stdout || '',
          stderr: proc.stderr || '',
          timedOut,
          error: proc.error ? proc.error.message : null,
          durationMs,
        };
      },

      cleanup() {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        } catch {
          // Best-effort cleanup on Windows transient handles
        }
      },
    };
  }
}

export class MemoryWorkspace {
  constructor({ artifacts = {}, protectedPaths = DEFAULT_PROTECTED_PATHS } = {}) {
    this.kind = 'memory';
    this.artifacts = new Map();
    for (const [k, v] of Object.entries(artifacts || {})) {
      this.artifacts.set(normalizeRel(k), String(v ?? ''));
    }
    this.protectedPaths = [...new Set(['logs/', ...(protectedPaths || [])])];
  }

  listRefs() {
    return [...this.artifacts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ref, content]) => ({
        ref,
        sizeBytes: Buffer.byteLength(content, 'utf8'),
        lineCount: content.length === 0 ? 0 : content.split(/\r?\n/).length,
        ext: path.extname(ref).toLowerCase(),
      }));
  }

  getStats() {
    const refs = this.listRefs();
    return {
      fileCount: refs.length,
      refs: refs.map((r) => r.ref),
    };
  }

  hasRef(ref) {
    return this.artifacts.has(normalizeRel(ref));
  }

  readRef(ref, { startLine = 1, endLine = null, maxChars = 6000 } = {}) {
    const norm = normalizeRel(ref);
    if (!this.artifacts.has(norm)) {
      throw new Error(`MemoryWorkspace ref not found: ${norm}`);
    }
    const raw = this.artifacts.get(norm);
    const lines = raw.split(/\r?\n/);
    const totalLines = lines.length;
    const sLine = Math.max(1, Math.floor(Number(startLine) || 1));
    const eLine = endLine !== null && Number.isFinite(Number(endLine))
      ? Math.min(totalLines, Math.max(sLine, Math.floor(Number(endLine))))
      : totalLines;
    let slice = lines.slice(sLine - 1, eLine).join('\n');
    let truncated = eLine < totalLines || sLine > 1;
    if (slice.length > maxChars) {
      slice = slice.slice(0, Math.max(0, maxChars - 18)) + '\n... [truncated]';
      truncated = true;
    }
    return {
      ref: norm,
      content: slice,
      startLine: sLine,
      endLine: eLine,
      totalLines,
      sizeBytes: Buffer.byteLength(raw, 'utf8'),
      truncated,
    };
  }

  planSlices({ maxSlices = 3, maxCharsPerSlice = 6000, focusRefs = null } = {}) {
    let refs = this.listRefs();
    if (Array.isArray(focusRefs) && focusRefs.length > 0) {
      const focusNorm = new Set(focusRefs.map(normalizeRel));
      const focused = refs.filter((r) => focusNorm.has(r.ref));
      if (focused.length > 0) refs = focused;
    }
    if (refs.length === 0) return [];
    const k = Math.max(1, Math.min(Number(maxSlices) || 3, refs.length));
    const buckets = Array.from({ length: k }, (_, i) => ({
      id: `slice_${i + 1}`,
      refs: [],
      parts: [],
      usedChars: 0,
    }));
    for (let i = 0; i < refs.length; i += 1) {
      const item = refs[i];
      const bucket = buckets[i % k];
      const remaining = maxCharsPerSlice - bucket.usedChars;
      if (remaining < 80) continue;
      const read = this.readRef(item.ref, { maxChars: Math.max(120, remaining - 40) });
      const block = `--- ARTIFACT: ${item.ref} ---\n${read.content}`;
      bucket.refs.push(item.ref);
      bucket.parts.push(block);
      bucket.usedChars += block.length + 2;
    }
    return buckets
      .filter((b) => b.refs.length > 0)
      .map((b) => ({
        id: b.id,
        refs: b.refs,
        content: b.parts.join('\n\n'),
        sizeBytes: Buffer.byteLength(b.parts.join('\n\n'), 'utf8'),
      }));
  }

  createSandbox() {
    const cloned = new Map(this.artifacts);
    const touchedFiles = new Set();
    const protectedPatterns = this.protectedPaths;
    return {
      kind: 'memory',
      dir: null,
      artifacts: cloned,
      touchedFiles,
      applyCandidate(candidate) {
        if (!candidate || typeof candidate !== 'object') {
          return {
            ok: false,
            errors: ['Candidate must be a JSON object.'],
            counterexample: 'Candidate could not be parsed as a JSON object.',
            affectedRefs: [],
            touchedFiles: [],
          };
        }
        if (candidate.files && typeof candidate.files === 'object') {
          for (const [k, v] of Object.entries(candidate.files)) {
            const norm = normalizeRel(k);
            if (isProtectedPath(norm, protectedPatterns)) {
              return {
                ok: false,
                errors: [`Disallowed target (protected): ${norm}`],
                counterexample: `Protected artifact cannot be modified: ${norm}`,
                affectedRefs: [norm],
                touchedFiles: [],
              };
            }
            cloned.set(norm, String(v));
            touchedFiles.add(norm);
          }
        }
        return {
          ok: true,
          errors: [],
          counterexample: '',
          affectedRefs: [],
          touchedFiles: [...touchedFiles],
        };
      },
      exec() {
        throw new Error('MemoryWorkspace sandbox does not support subprocess execution.');
      },
      cleanup() {},
    };
  }
}
