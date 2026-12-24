/**
 * Real-environment evaluator for standalone HTML interactive e-cards.
 *
 * Hard technical checks (fail -> revoke on blackboard):
 *   1. Valid standalone HTML structure (<html>, <body>, balanced <style>/<script>)
 *   2. Real inline <script> JS syntax check via `node --check` on temp .mjs file
 *   3. Balanced CSS braces inside <style> blocks
 *   4. No unfinished placeholders (TODO / FIXME / Lorem ipsum)
 *
 * Physical craft & UX breakdown (0..1):
 *   - structure: viewport meta, heading, greeting body, signature/footer
 *   - visualCraft: CSS custom vars, gradients/shadows, SVG/Canvas art, typography
 *   - motionAndInteraction: @keyframes/transitions + real JS event interactivity
 *   - responsiveness: @media queries, clamp()/vw/vh, flex/grid layout
 *
 * Optional headless Chrome/Edge probe when `useBrowser: true` and browserPath exists.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function extractHtmlFromArtifact(artifact) {
  if (!artifact) return '';
  if (typeof artifact === 'string') return artifact;
  if (typeof artifact.html === 'string') return artifact.html;
  if (artifact.files && typeof artifact.files === 'object') {
    if (typeof artifact.files['index.html'] === 'string') return artifact.files['index.html'];
    const htmlKey = Object.keys(artifact.files).find((k) => k.toLowerCase().endsWith('.html'));
    if (htmlKey) return String(artifact.files[htmlKey] || '');
  }
  return '';
}

function checkInlineScriptsSyntax(html) {
  const scriptRe = /<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi;
  const errors = [];
  let match;
  let idx = 0;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-ecard-js-'));
  try {
    while ((match = scriptRe.exec(html)) !== null) {
      const code = (match[1] || '').trim();
      if (!code) continue;
      idx += 1;
      const tmpFile = path.join(tmpDir, `inline_${idx}.mjs`);
      fs.writeFileSync(tmpFile, code, 'utf8');
      const proc = spawnSync(process.execPath, ['--check', tmpFile], {
        encoding: 'utf8',
        timeout: 8000,
        windowsHide: true,
      });
      if (proc.status !== 0 || proc.error) {
        const msg = (proc.stderr || proc.stdout || proc.error?.message || 'Syntax error')
          .trim()
          .split(/\r?\n/)
          .slice(0, 3)
          .join(' ');
        errors.push(`Script #${idx} syntax error: ${msg}`);
      }
    }
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch {
      // ignore temp cleanup errors on Windows
    }
  }
  return { count: idx, errors };
}

function checkCssBraceBalance(html) {
  const styleRe = /<style(?:\s+[^>]*)?>([\s\S]*?)<\/style>/gi;
  const errors = [];
  let cssAll = '';
  let match;
  let idx = 0;
  while ((match = styleRe.exec(html)) !== null) {
    idx += 1;
    const css = match[1] || '';
    cssAll += `\n${css}`;
    let depth = 0;
    for (let i = 0; i < css.length; i += 1) {
      const ch = css[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth < 0) {
          errors.push(`Style #${idx} has extra closing brace "}"`);
          break;
        }
      }
    }
    if (depth > 0) {
      errors.push(`Style #${idx} has ${depth} unclosed brace(s) "{"`);
    }
  }
  return { count: idx, cssAll, errors };
}

function countTag(html, regex) {
  return (html.match(regex) || []).length;
}

function runOptionalBrowserProbe(html, { browserPath, screenshotPath, timeoutMs = 15000 }) {
  if (!browserPath || !fs.existsSync(browserPath)) {
    return { attempted: false, ok: false, skippedReason: 'browser executable not found' };
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-ecard-br-'));
  const htmlPath = path.join(tmpDir, 'card.html');
  try {
    fs.writeFileSync(htmlPath, html, 'utf8');
    const url = `file:///${htmlPath.replace(/\\/g, '/')}`;
    const args = ['--headless=new', '--disable-gpu', '--no-sandbox', '--virtual-time-budget=1500'];
    if (screenshotPath) {
      fs.mkdirSync(path.dirname(path.resolve(screenshotPath)), { recursive: true });
      args.push('--window-size=1280,800', `--screenshot=${path.resolve(screenshotPath)}`);
    } else {
      args.push('--dump-dom');
    }
    args.push(url);
    const proc = spawnSync(browserPath, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
    });
    const ok = !proc.error && proc.status === 0;
    return {
      attempted: true,
      ok,
      screenshotPath: ok && screenshotPath ? path.resolve(screenshotPath) : null,
      skippedReason: ok ? null : proc.error?.message || `exit ${proc.status}`,
    };
  } catch (err) {
    return { attempted: true, ok: false, skippedReason: err.message };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch {
      // ignore cleanup
    }
  }
}

export function evaluateECard(
  artifact,
  { useBrowser = false, browserPath = null, screenshotPath = null, timeoutMs = 15000 } = {},
) {
  const html = extractHtmlFromArtifact(artifact);
  const defects = [];

  if (!html || html.trim().length < 60) {
    return {
      passed: false,
      hardPassed: false,
      score: 0,
      breakdown: { structure: 0, visualCraft: 0, motionAndInteraction: 0, responsiveness: 0 },
      defects: ['Missing or empty standalone HTML e-card content.'],
      counterexample: 'Artifact must contain a complete standalone HTML document.',
      browserCheck: { attempted: false, ok: false, skippedReason: 'empty html' },
    };
  }

  // Hard technical checks
  const hasHtml = /<html[\s>]/i.test(html) && /<\/html>/i.test(html);
  const hasBody = /<body[\s>]/i.test(html) && /<\/body>/i.test(html);
  if (!hasHtml) defects.push('Missing balanced <html>...</html> tags.');
  if (!hasBody) defects.push('Missing balanced <body>...</body> tags.');

  const styleOpen = countTag(html, /<style[\s>]/gi);
  const styleClose = countTag(html, /<\/style>/gi);
  if (styleOpen !== styleClose) defects.push(`Unbalanced <style> tags (${styleOpen} open vs ${styleClose} close).`);

  const scriptOpen = countTag(html, /<script[\s>]/gi);
  const scriptClose = countTag(html, /<\/script>/gi);
  if (scriptOpen !== scriptClose) defects.push(`Unbalanced <script> tags (${scriptOpen} open vs ${scriptClose} close).`);

  if (/\b(TODO|FIXME|Lorem ipsum)\b/i.test(html)) {
    defects.push('Contains unfinished placeholder text (TODO/FIXME/Lorem ipsum).');
  }

  const cssRes = checkCssBraceBalance(html);
  defects.push(...cssRes.errors);

  const jsRes = checkInlineScriptsSyntax(html);
  defects.push(...jsRes.errors);

  const hardPassed = defects.length === 0;

  // Transparent craft & experience breakdown (0..1 each)
  const css = cssRes.cssAll;

  // 1. Structure (0..1)
  let structure = 0;
  if (/<!doctype\s+html>/i.test(html)) structure += 0.2;
  if (/<meta[^>]+name=["']viewport["']/i.test(html)) structure += 0.2;
  if (/<title>[\s\S]*?<\/title>/i.test(html)) structure += 0.15;
  if (/<h[12][\s>]/i.test(html)) structure += 0.2;
  if (/<p[\s>]/i.test(html)) structure += 0.15;
  if (/<footer[\s>]|class=["'][^"']*(sig|sign|footer|from)/i.test(html)) structure += 0.1;
  structure = Number(Math.min(1, structure).toFixed(3));

  // 2. Visual craft (0..1)
  let visualCraft = 0;
  if (/--[a-z0-9-]+\s*:/i.test(css)) visualCraft += 0.2;
  if (/gradient\(/i.test(css)) visualCraft += 0.2;
  if (/box-shadow|text-shadow|drop-shadow|backdrop-filter/i.test(css)) visualCraft += 0.2;
  if (/<svg[\s>]|<canvas[\s>]/i.test(html)) visualCraft += 0.25;
  if (/font-family\s*:/i.test(css) && /letter-spacing|line-height/i.test(css)) visualCraft += 0.15;
  visualCraft = Number(Math.min(1, visualCraft).toFixed(3));

  // 3. Motion & interaction (0..1)
  let motionAndInteraction = 0;
  if (/@keyframes\s+/i.test(css)) motionAndInteraction += 0.25;
  if (/transition\s*:/i.test(css)) motionAndInteraction += 0.15;
  if (/addEventListener\(|onclick=/i.test(html)) motionAndInteraction += 0.3;
  if (/<button[\s>]|aria-label=|role=["']button["']/i.test(html)) motionAndInteraction += 0.15;
  if (/prefers-reduced-motion|pointermove|mousemove|requestAnimationFrame|confetti|particle|envelope/i.test(html)) {
    motionAndInteraction += 0.15;
  }
  motionAndInteraction = Number(Math.min(1, motionAndInteraction).toFixed(3));

  // 4. Responsiveness (0..1)
  let responsiveness = 0;
  if (/display\s*:\s*(flex|grid)/i.test(css)) responsiveness += 0.3;
  if (/@media\s*\(/i.test(css)) responsiveness += 0.3;
  if (/clamp\(|min\(|max\(/i.test(css)) responsiveness += 0.2;
  if (/\b(vw|vh|vmin|vmax|rem|%)\b/i.test(css)) responsiveness += 0.2;
  responsiveness = Number(Math.min(1, responsiveness).toFixed(3));

  const rawScore = 0.2 * structure + 0.32 * visualCraft + 0.3 * motionAndInteraction + 0.18 * responsiveness;
  const score = hardPassed ? Number(rawScore.toFixed(4)) : Number((rawScore * 0.25).toFixed(4));

  const softDefects = [];
  if (hardPassed) {
    if (visualCraft < 0.6) softDefects.push('Visual craft can be richer (SVG/canvas art, shadows, CSS variables, typography).');
    if (motionAndInteraction < 0.5) softDefects.push('Add real interactivity and smooth CSS/JS motion (e.g., envelope reveal, particles).');
    if (responsiveness < 0.6) softDefects.push('Improve responsive layout (@media, clamp(), flex/grid).');
  }

  let browserCheck = { attempted: false, ok: false, skippedReason: 'disabled' };
  if (hardPassed && useBrowser) {
    browserCheck = runOptionalBrowserProbe(html, { browserPath, screenshotPath, timeoutMs });
  }

  return {
    passed: hardPassed && score >= 0.55,
    hardPassed,
    score,
    breakdown: {
      structure,
      visualCraft,
      motionAndInteraction,
      responsiveness,
    },
    defects: [...defects, ...softDefects],
    counterexample: hardPassed ? '' : defects.slice(0, 5).join(' | '),
    browserCheck,
  };
}
