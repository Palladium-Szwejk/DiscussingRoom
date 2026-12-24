/**
 * RuntimeTelemetry & TrajectoryLogger for DiscussingRoom Runtime v0.2.
 * Records model calls, bus bandwidth (Green vs Blue), revocations, escalations,
 * and controller (observation, action, reward) transitions for protocol evolution.
 *
 * Guardrail: refuses writing trajectory JSONL inside the historical `logs/` directory.
 */

import fs from 'node:fs';
import path from 'node:path';
import { assertNotInLogsDir } from './task.js';

export class RuntimeTelemetry {
  constructor({ trajectoryPath = null } = {}) {
    if (trajectoryPath) {
      assertNotInLogsDir(trajectoryPath);
    }
    this.trajectoryPath = trajectoryPath ? String(trajectoryPath) : null;
    this.calls = [];
    this.steps = [];
  }

  recordCall(entry) {
    const rec = {
      timestamp: new Date().toISOString(),
      round: Number(entry.round ?? 1),
      role: String(entry.role ?? 'worker'),
      stage: String(entry.stage ?? 'unknown'),
      tier: String(entry.tier ?? 'fast'),
      provider: String(entry.provider ?? 'unknown'),
      model: String(entry.model ?? 'unknown'),
      inputTokens: Number(entry.inputTokens ?? 0),
      outputTokens: Number(entry.outputTokens ?? 0),
      exact: Boolean(entry.exact),
      weightedCost: Number(entry.weightedCost ?? 0),
      dollarCost: Number(entry.dollarCost ?? 0),
      wallClockMs: Number(entry.wallClockMs ?? 0),
      greenBusBytes: Number(entry.greenBusBytes ?? 0),
      blueBusBytes: Number(entry.blueBusBytes ?? 0),
      escalated: Boolean(entry.escalated),
    };
    this.calls.push(rec);
    return rec;
  }

  recordStep(step) {
    const rec = {
      timestamp: new Date().toISOString(),
      step: this.steps.length + 1,
      round: Number(step.round ?? 0),
      action: step.action,
      observation: step.observation,
      verifierPassed: step.verifierPassed ?? null,
      verifierDelta: Number(step.verifierDelta ?? 0),
      reward: step.reward ?? null,
    };
    this.steps.push(rec);
    if (this.trajectoryPath) {
      assertNotInLogsDir(this.trajectoryPath);
      fs.mkdirSync(path.dirname(this.trajectoryPath), { recursive: true });
      fs.appendFileSync(this.trajectoryPath, `${JSON.stringify(rec)}\n`, 'utf8');
    }
    return rec;
  }

  getTotalWeightedCost() {
    return Number(this.calls.reduce((acc, c) => acc + c.weightedCost, 0).toFixed(2));
  }

  getTotalBusBytes() {
    return this.calls.reduce((acc, c) => acc + c.greenBusBytes + c.blueBusBytes, 0);
  }

  summarize() {
    const totalInputTokens = this.calls.reduce((acc, c) => acc + c.inputTokens, 0);
    const totalOutputTokens = this.calls.reduce((acc, c) => acc + c.outputTokens, 0);
    const greenBusBytes = this.calls.reduce((acc, c) => acc + c.greenBusBytes, 0);
    const blueBusBytes = this.calls.reduce((acc, c) => acc + c.blueBusBytes, 0);
    const totalWeightedCost = this.getTotalWeightedCost();
    const totalDollarCost = Number(this.calls.reduce((acc, c) => acc + c.dollarCost, 0).toFixed(6));
    const totalWallClockMs = this.calls.reduce((acc, c) => acc + c.wallClockMs, 0);
    const escalations = this.calls.filter((c) => c.escalated).length;
    const exactTokenCalls = this.calls.filter((c) => c.exact).length;

    const byTier = {};
    for (const c of this.calls) {
      byTier[c.tier] = (byTier[c.tier] || 0) + 1;
    }

    return {
      callsTotal: this.calls.length,
      stepsTotal: this.steps.length,
      byTier,
      escalations,
      totalInputTokens,
      totalOutputTokens,
      totalTokens: totalInputTokens + totalOutputTokens,
      exactTokenCalls,
      estimatedTokenCalls: this.calls.length - exactTokenCalls,
      greenBusBytes,
      blueBusBytes,
      totalBusBytes: greenBusBytes + blueBusBytes,
      totalWeightedCost,
      totalDollarCost,
      totalWallClockMs,
    };
  }
}
