/**
 * CliCommandProvider for subscription-backed CLI agents (e.g., claude -p, gemini, codex)
 * or any local wrapper executable reading a prompt from stdin or trailing argument.
 *
 * Uses `child_process.spawn` with `shell: false` to prevent Windows quoting bugs and injection.
 */

import { spawn } from 'node:child_process';
import { estimateTokens } from './openaiCompatible.js';

export class CliCommandProvider {
  constructor({
    name = 'cli_provider',
    command,
    args = [],
    inputMode = 'stdin',
    timeoutMs = 120000,
    env = {},
    parseOutput = (stdout) => String(stdout || '').trim(),
  } = {}) {
    if (!command) {
      throw new Error('CliCommandProvider requires a command executable.');
    }
    this.name = name;
    this.command = command;
    this.args = Array.isArray(args) ? [...args] : [];
    this.inputMode = inputMode === 'arg' ? 'arg' : 'stdin';
    this.timeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 120000;
    this.env = env && typeof env === 'object' ? { ...env } : {};
    this.parseOutput = parseOutput;
  }

  async call({ model = 'cli', systemPrompt = '', prompt = '', timeoutMs = undefined }) {
    const combinedPrompt = systemPrompt ? `${systemPrompt}\n\n${prompt}` : String(prompt ?? '');
    const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : this.timeoutMs;
    const spawnArgs = this.inputMode === 'arg' ? [...this.args, combinedPrompt] : [...this.args];
    const t0 = Date.now();

    const { stdout, stderr, exitCode, timedOut } = await new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn(this.command, spawnArgs, {
          env: { ...process.env, ...this.env },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (err) {
        reject(err);
        return;
      }

      let out = '';
      let errBuf = '';
      let didTimeout = false;
      const timer = setTimeout(() => {
        didTimeout = true;
        child.kill('SIGTERM');
      }, effectiveTimeout);

      child.stdout.on('data', (chunk) => {
        out += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        errBuf += chunk.toString('utf8');
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ stdout: out, stderr: errBuf, exitCode: code ?? 1, timedOut: didTimeout });
      });

      if (this.inputMode === 'stdin') {
        child.stdin.write(combinedPrompt, 'utf8');
      }
      child.stdin.end();
    });

    const wallClockMs = Date.now() - t0;
    if (timedOut) {
      throw new Error(`${this.name} timed out after ${effectiveTimeout}ms`);
    }
    if (exitCode !== 0) {
      throw new Error(
        `${this.name} exited with code ${exitCode}: ${String(stderr || stdout || '').replace(/\s+/g, ' ').trim().slice(0, 240)}`,
      );
    }

    const parsed = await this.parseOutput(stdout, { stderr, model });
    const reply = typeof parsed === 'string' ? parsed : String(parsed?.reply ?? '');
    const exactIn = Number.isFinite(parsed?.inputTokens) ? Math.round(parsed.inputTokens) : null;
    const exactOut = Number.isFinite(parsed?.outputTokens) ? Math.round(parsed.outputTokens) : null;
    const hasExact = exactIn !== null && exactOut !== null;

    return {
      reply,
      usage: {
        inputTokens: hasExact ? exactIn : estimateTokens(combinedPrompt),
        outputTokens: hasExact ? exactOut : estimateTokens(reply),
        exact: hasExact,
      },
      wallClockMs,
      provider: this.name,
      model: String(model || 'cli'),
    };
  }
}
