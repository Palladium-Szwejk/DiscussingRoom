/**
 * Large-scale experiments:
 *   Exp 10 (logs/exp10_scaling_law.jsonl):
 *     Size N = 1 -> 64 vs collective intelligence across 5 topologies on `large_research_web` (36 nodes).
 *   Exp 11 (logs/exp11_small_vs_large.jsonl):
 *     Organized small models vs single large/frontier model across:
 *       - Task A: `large_research_web` (decomposable pairwise tree + 3 traps)
 *       - Task B: `high_arity_bottleneck` (non-decomposable 4-way simultaneous synthesis)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSimulation } from './simulation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

function writeJsonl(filename, records) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const fullPath = path.join(LOGS_DIR, filename);
  fs.writeFileSync(fullPath, records.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return fullPath;
}

export const CAPABILITY_TIERS = Object.freeze({
  sub_threshold: {
    memoryCapacity: 1,
    abilities: { assocScale: 0.50, detectFalseProb: 0.05, falseRejectProb: 0.14, speakThreshold: 0.38, blackboardReadProb: 0.45 },
  },
  tiny: {
    memoryCapacity: 2,
    abilities: { assocScale: 0.55, detectFalseProb: 0.08, falseRejectProb: 0.12, speakThreshold: 0.38, blackboardReadProb: 0.45 },
  },
  small: {
    memoryCapacity: 3,
    abilities: { assocScale: 0.75, detectFalseProb: 0.16, falseRejectProb: 0.08, speakThreshold: 0.38, blackboardReadProb: 0.45 },
  },
  medium: {
    memoryCapacity: 5,
    abilities: { assocScale: 1.05, detectFalseProb: 0.28, falseRejectProb: 0.05, speakThreshold: 0.36, blackboardReadProb: 0.45 },
  },
  large: {
    memoryCapacity: 8,
    abilities: { assocScale: 1.45, detectFalseProb: 0.45, falseRejectProb: 0.02, speakThreshold: 0.34, blackboardReadProb: 0.45 },
  },
  frontier: {
    memoryCapacity: 12,
    abilities: { assocScale: 1.90, detectFalseProb: 0.65, falseRejectProb: 0.01, speakThreshold: 0.32, blackboardReadProb: 0.45 },
  },
});

export function runExp10() {
  console.log('=== Experiment 10: Scaling Law (N = 1..64) on large_research_web (36 nodes) ===');
  const sizes = [1, 2, 4, 8, 12, 16, 24, 32, 48, 64];
  const topologies = ['isolated', 'all_to_all', 'star_leader', 'ring', 'modular_clusters'];
  const trials = 50;
  const records = [];

  for (const topo of topologies) {
    for (const N of sizes) {
      let goals = 0;
      let discs = 0;
      let msgSum = 0;
      let falseEnd = 0;
      for (let i = 0; i < trials; i += 1) {
        const seed = 100000 + i;
        const res = runSimulation({
          seed,
          ticks: 120,
          unitCount: N,
          problemGraph: 'large_research_web',
          topology: topo,
          speakingOrder: 'free_competition',
          interruptPolicy: 'immediate_interrupt',
          blackboardMode: topo === 'isolated' ? 'off' : 'structured',
          blackboardCap: 14,
          memoryCapacity: 4,
          recordTrace: false,
        });
        const m = res.metrics;
        if (m.goalReached) goals += 1;
        if (m.goalDiscovered) discs += 1;
        if (m.falseConsensusActiveAtEnd) falseEnd += 1;
        msgSum += m.messagesSent;
        records.push({
          exp: 'exp10',
          topology: topo,
          unitCount: N,
          seed,
          metrics: m,
        });
      }
      console.log(
        `  [${topo.padEnd(16)}] N=${String(N).padStart(2)}: Goal=${((goals / trials) * 100).toFixed(1)}%, Disc=${((discs / trials) * 100).toFixed(1)}%, EndFalse=${((falseEnd / trials) * 100).toFixed(1)}%, Msgs=${(msgSum / trials).toFixed(0)}`,
      );
    }
  }

  return writeJsonl('exp10_scaling_law.jsonl', records);
}

export function runExp11() {
  console.log('\n=== Experiment 11: Organized Small Models vs Single Large/Frontier Model ===');
  const trials = 80;
  const records = [];

  const runVariant = (task, label, tierName, cfg) => {
    const tier = CAPABILITY_TIERS[tierName];
    let goals = 0;
    let discs = 0;
    let falseEnd = 0;
    let msgSum = 0;
    for (let i = 0; i < trials; i += 1) {
      const seed = 110000 + i;
      const res = runSimulation({
        seed,
        ticks: 120,
        problemGraph: task,
        memoryCapacity: tier.memoryCapacity,
        abilities: tier.abilities,
        recordTrace: false,
        ...cfg,
      });
      const m = res.metrics;
      if (m.goalReached) goals += 1;
      if (m.goalDiscovered) discs += 1;
      if (m.falseConsensusActiveAtEnd) falseEnd += 1;
      msgSum += m.messagesSent;
      records.push({
        exp: 'exp11',
        task,
        variant: label,
        tier: tierName,
        unitCount: cfg.unitCount,
        memoryCapacity: tier.memoryCapacity,
        topology: cfg.topology,
        blackboardMode: cfg.blackboardMode,
        seed,
        metrics: m,
      });
    }
    console.log(
      `  [${task}] ${label.padEnd(26)}: Goal=${((goals / trials) * 100).toFixed(1)}%, Disc=${((discs / trials) * 100).toFixed(1)}%, EndFalse=${((falseEnd / trials) * 100).toFixed(1)}%, Msgs=${(msgSum / trials).toFixed(0)}`,
    );
  };

  // Task A: Decomposable 36-node research web
  const bbA = { blackboardCap: 14 };
  runVariant('large_research_web', '1x_tiny', 'tiny', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbA });
  runVariant('large_research_web', '1x_small', 'small', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbA });
  runVariant('large_research_web', '1x_medium', 'medium', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbA });
  runVariant('large_research_web', '1x_large', 'large', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbA });
  runVariant('large_research_web', '1x_frontier', 'frontier', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbA });

  const goodOrg = { topology: 'modular_clusters', speakingOrder: 'free_competition', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', ...bbA };
  runVariant('large_research_web', '4x_small_organized', 'small', { unitCount: 4, ...goodOrg });
  runVariant('large_research_web', '8x_small_organized', 'small', { unitCount: 8, ...goodOrg });
  runVariant('large_research_web', '16x_small_organized', 'small', { unitCount: 16, ...goodOrg });
  runVariant('large_research_web', '32x_small_organized', 'small', { unitCount: 32, ...goodOrg });
  runVariant('large_research_web', '16x_tiny_organized', 'tiny', { unitCount: 16, ...goodOrg });
  runVariant('large_research_web', '32x_tiny_organized', 'tiny', { unitCount: 32, ...goodOrg });

  const ringOrg = { topology: 'ring', speakingOrder: 'free_competition', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', ...bbA };
  runVariant('large_research_web', '16x_small_ring', 'small', { unitCount: 16, ...ringOrg });
  runVariant('large_research_web', '32x_small_ring', 'small', { unitCount: 32, ...ringOrg });
  runVariant('large_research_web', '64x_small_ring', 'small', { unitCount: 64, ...ringOrg });
  runVariant('large_research_web', '32x_tiny_ring', 'tiny', { unitCount: 32, ...ringOrg });

  runVariant('large_research_web', '16x_small_bad_org', 'small', {
    unitCount: 16,
    topology: 'all_to_all',
    speakingOrder: 'free_competition',
    interruptPolicy: 'wait_turn',
    blackboardMode: 'consensus_only',
    ...bbA,
  });
  runVariant('large_research_web', '32x_sub_threshold_M1', 'sub_threshold', { unitCount: 32, ...goodOrg });

  // Task B: Non-decomposable 4-way simultaneous synthesis (requires M >= 4 in ONE step!)
  const bbB = { blackboardCap: 8 };
  runVariant('high_arity_bottleneck', '1x_small', 'small', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbB });
  runVariant('high_arity_bottleneck', '1x_medium', 'medium', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbB });
  runVariant('high_arity_bottleneck', '1x_large', 'large', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbB });
  runVariant('high_arity_bottleneck', '1x_frontier', 'frontier', { unitCount: 1, topology: 'isolated', blackboardMode: 'off', ...bbB });

  const goodOrgB = { topology: 'modular_clusters', speakingOrder: 'free_competition', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', ...bbB };
  runVariant('high_arity_bottleneck', '16x_small_organized', 'small', { unitCount: 16, ...goodOrgB });
  runVariant('high_arity_bottleneck', '32x_small_organized', 'small', { unitCount: 32, ...goodOrgB });
  runVariant('high_arity_bottleneck', '16x_medium_organized', 'medium', { unitCount: 16, ...goodOrgB });

  return writeJsonl('exp11_small_vs_large.jsonl', records);
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const t0 = Date.now();
  runExp10();
  runExp11();
  console.log(`\nCompleted Exp 10 & Exp 11 in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
}
