/**
 * Realistic physical constraint experiments:
 *   Exp 12 (logs/exp12_local_bb_noise.jsonl):
 *     12a: Removes the global free blackboard crutch -> compares `global`, `local_squad`,
 *          and `hierarchical` blackboards across N = 16, 32, 64, 128, 256 (all_to_all up to 128).
 *     12b: Whisper/transmission noise sweep (0.0, 0.20, 0.35) at N = 64.
 *
 *   Exp 13 (logs/exp13_iso_compute_byzantine.jsonl):
 *     13a: Iso-compute / iso-cost frontier (tiny/small/medium/large/frontier + best-of-K retries).
 *     13b: Byzantine stubborn hallucinators (0%, 12.5%, 25%) at N = 16.
 *     13c: Mid-run paradigm shift (GOAL invalidated -> GOAL_V2 at tick 50) at N = 16.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSimulation } from './simulation.js';
import { CAPABILITY_TIERS } from './scalingExperiments.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

const TIER_COST_PER_UNIT_TICK = {
  sub_threshold: 0.5,
  tiny: 1,
  small: 2,
  medium: 6,
  large: 16,
  frontier: 48,
};
const COMM_COST_PER_MSG = 0.15;

function writeJsonl(filename, records) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const fullPath = path.join(LOGS_DIR, filename);
  fs.writeFileSync(fullPath, records.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return fullPath;
}

export function runExp12() {
  console.log('=== Experiment 12: Local/Hierarchical Blackboards, Whisper Noise & N=16..256 ===');
  const records = [];

  // 12a: Blackboard Scope x Scale
  const scopes = ['global', 'local_squad', 'hierarchical'];
  const topologies = ['all_to_all', 'star_leader', 'ring', 'modular_clusters'];
  const trials12a = 30;

  for (const scope of scopes) {
    for (const topo of topologies) {
      const sizes = topo === 'all_to_all' ? [16, 32, 64, 128] : [16, 32, 64, 128, 256];
      for (const N of sizes) {
        let goals = 0;
        let msgSum = 0;
        for (let i = 0; i < trials12a; i += 1) {
          const seed = 120000 + i;
          const res = runSimulation({
            seed,
            ticks: 120,
            unitCount: N,
            problemGraph: 'large_research_web',
            topology: topo,
            speakingOrder: 'free_competition',
            interruptPolicy: 'immediate_interrupt',
            blackboardMode: 'structured',
            blackboardScope: scope,
            blackboardCap: 14,
            memoryCapacity: 4,
            recordTrace: false,
          });
          if (res.metrics.goalReached) goals += 1;
          msgSum += res.metrics.messagesSent;
          records.push({
            exp: 'exp12a_scope',
            blackboardScope: scope,
            topology: topo,
            unitCount: N,
            transmissionNoise: 0,
            seed,
            metrics: res.metrics,
          });
        }
        console.log(
          `  [12a ${scope.padEnd(12)}] ${topo.padEnd(16)} N=${String(N).padStart(3)}: Goal=${((goals / trials12a) * 100).toFixed(1)}%, Msgs=${(msgSum / trials12a).toFixed(0)}`,
        );
      }
    }
  }

  // 12b: Whisper / transmission noise at N = 64
  const trials12b = 40;
  for (const scope of ['local_squad', 'hierarchical']) {
    for (const topo of ['ring', 'modular_clusters']) {
      for (const noise of [0.0, 0.2, 0.35]) {
        let goals = 0;
        for (let i = 0; i < trials12b; i += 1) {
          const seed = 125000 + i;
          const res = runSimulation({
            seed,
            ticks: 120,
            unitCount: 64,
            problemGraph: 'large_research_web',
            topology: topo,
            speakingOrder: 'free_competition',
            interruptPolicy: 'immediate_interrupt',
            blackboardMode: 'structured',
            blackboardScope: scope,
            blackboardCap: 14,
            memoryCapacity: 4,
            transmissionNoise: noise,
            recordTrace: false,
          });
          if (res.metrics.goalReached) goals += 1;
          records.push({
            exp: 'exp12b_noise',
            blackboardScope: scope,
            topology: topo,
            unitCount: 64,
            transmissionNoise: noise,
            seed,
            metrics: res.metrics,
          });
        }
        console.log(
          `  [12b ${scope.padEnd(12)}] ${topo.padEnd(16)} noise=${noise.toFixed(2)}: Goal=${((goals / trials12b) * 100).toFixed(1)}%`,
        );
      }
    }
  }

  return writeJsonl('exp12_local_bb_noise.jsonl', records);
}

export function runExp13() {
  console.log('\n=== Experiment 13: Iso-Compute Frontier, Byzantine Poisoning & Paradigm Shift ===');
  const records = [];
  const trials = 60;

  // 13a: Iso-Compute / Iso-Cost comparison on large_research_web (ticks=120)
  const ticks = 120;
  const runBestOfK = (label, tierName, k) => {
    const tier = CAPABILITY_TIERS[tierName];
    let goals = 0;
    let costSum = 0;
    for (let i = 0; i < trials; i += 1) {
      let solved = false;
      let firstTick = null;
      for (let t = 0; t < k; t += 1) {
        const res = runSimulation({
          seed: 130000 + i * 20 + t,
          ticks,
          unitCount: 1,
          problemGraph: 'large_research_web',
          topology: 'isolated',
          blackboardMode: 'off',
          memoryCapacity: tier.memoryCapacity,
          abilities: tier.abilities,
          recordTrace: false,
        });
        if (res.metrics.goalReached) {
          solved = true;
          if (firstTick === null || res.metrics.goalConsensusTick < firstTick) {
            firstTick = res.metrics.goalConsensusTick;
          }
        }
      }
      const totalCost = k * TIER_COST_PER_UNIT_TICK[tierName] * ticks;
      costSum += totalCost;
      if (solved) goals += 1;
      records.push({
        exp: 'exp13a_iso',
        variant: label,
        tier: tierName,
        k,
        totalComputeCost: totalCost,
        seed: 130000 + i,
        metrics: { goalReached: solved, goalConsensusTick: firstTick, messagesSent: 0, falseConsensusActiveAtEnd: false },
      });
    }
    console.log(
      `  [13a] ${label.padEnd(24)}: Goal=${((goals / trials) * 100).toFixed(1)}%, Cost=${(costSum / trials).toFixed(0)}`,
    );
  };

  const runTeamCost = (label, tierName, N, topo, scope = 'hierarchical') => {
    const tier = CAPABILITY_TIERS[tierName];
    let goals = 0;
    let costSum = 0;
    for (let i = 0; i < trials; i += 1) {
      const res = runSimulation({
        seed: 130000 + i,
        ticks,
        unitCount: N,
        problemGraph: 'large_research_web',
        topology: topo,
        speakingOrder: 'free_competition',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
        blackboardScope: scope,
        blackboardCap: 14,
        memoryCapacity: tier.memoryCapacity,
        abilities: tier.abilities,
        recordTrace: false,
      });
      const totalCost =
        N * TIER_COST_PER_UNIT_TICK[tierName] * ticks +
        COMM_COST_PER_MSG * res.metrics.messagesSent;
      costSum += totalCost;
      if (res.metrics.goalReached) goals += 1;
      records.push({
        exp: 'exp13a_iso',
        variant: label,
        tier: tierName,
        unitCount: N,
        topology: topo,
        blackboardScope: scope,
        totalComputeCost: Math.round(totalCost),
        seed: 130000 + i,
        metrics: res.metrics,
      });
    }
    console.log(
      `  [13a] ${label.padEnd(24)}: Goal=${((goals / trials) * 100).toFixed(1)}%, Cost=${(costSum / trials).toFixed(0)}`,
    );
  };

  runBestOfK('1x_frontier', 'frontier', 1);
  runBestOfK('best_of_4_frontier', 'frontier', 4);
  runBestOfK('best_of_3_large', 'large', 3);
  runBestOfK('best_of_12_large', 'large', 12);
  runTeamCost('24x_small_ring_hier', 'small', 24, 'ring', 'hierarchical');
  runTeamCost('24x_small_mod_hier', 'small', 24, 'modular_clusters', 'hierarchical');
  runTeamCost('64x_small_ring_hier', 'small', 64, 'ring', 'hierarchical');
  runTeamCost('64x_small_mod_hier', 'small', 64, 'modular_clusters', 'hierarchical');
  runTeamCost('8x_medium_mod_hier', 'medium', 8, 'modular_clusters', 'hierarchical');
  runTeamCost('32x_medium_mod_hier', 'medium', 32, 'modular_clusters', 'hierarchical');

  // 13b: Byzantine stubborn hallucinators (N=16, synthesis_with_trap)
  const byzConfigs = [
    ['all_to_all_cons_only', { topology: 'all_to_all', interruptPolicy: 'wait_turn', blackboardMode: 'consensus_only', blackboardScope: 'global' }],
    ['all_to_all_structured', { topology: 'all_to_all', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', blackboardScope: 'global' }],
    ['star_leader_structured', { topology: 'star_leader', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', blackboardScope: 'global' }],
    ['ring_structured', { topology: 'ring', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', blackboardScope: 'global' }],
    ['modular_hierarchical', { topology: 'modular_clusters', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', blackboardScope: 'hierarchical' }],
  ];
  for (const frac of [0.0, 0.125, 0.25]) {
    for (const [label, cfg] of byzConfigs) {
      let goals = 0;
      let falseEnd = 0;
      for (let i = 0; i < trials; i += 1) {
        const res = runSimulation({
          seed: 135000 + i,
          ticks: 100,
          unitCount: 16,
          problemGraph: 'synthesis_with_trap',
          speakingOrder: 'free_competition',
          memoryCapacity: 4,
          byzantineFraction: frac,
          recordTrace: false,
          ...cfg,
        });
        if (res.metrics.goalReached) goals += 1;
        if (res.metrics.falseConsensusActiveAtEnd) falseEnd += 1;
        records.push({
          exp: 'exp13b_byzantine',
          variant: label,
          byzantineFraction: frac,
          seed: 135000 + i,
          metrics: res.metrics,
        });
      }
      console.log(
        `  [13b byz=${(frac * 100).toFixed(1).padStart(4)}%] ${label.padEnd(22)}: Goal=${((goals / trials) * 100).toFixed(1)}%, EndFalse=${((falseEnd / trials) * 100).toFixed(1)}%`,
      );
    }
  }

  // 13c: Mid-run Paradigm Shift (GOAL invalidated -> GOAL_V2 at tick 50)
  const shiftConfigs = [
    ['all_to_all_cons_only', { topology: 'all_to_all', interruptPolicy: 'wait_turn', blackboardMode: 'consensus_only', blackboardScope: 'global' }],
    ['all_to_all_structured', { topology: 'all_to_all', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', blackboardScope: 'global' }],
    ['ring_structured', { topology: 'ring', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', blackboardScope: 'global' }],
    ['modular_hierarchical', { topology: 'modular_clusters', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured', blackboardScope: 'hierarchical' }],
  ];
  for (const [label, cfg] of shiftConfigs) {
    let recov = 0;
    const recTicks = [];
    for (let i = 0; i < trials; i += 1) {
      const res = runSimulation({
        seed: 138000 + i,
        ticks: 120,
        unitCount: 16,
        problemGraph: 'shifting_goal_web',
        speakingOrder: 'free_competition',
        memoryCapacity: 4,
        paradigmShiftTick: 50,
        recordTrace: false,
        ...cfg,
      });
      if (res.metrics.shiftRecovered) {
        recov += 1;
        if (res.metrics.shiftRecoveryTicks !== null) recTicks.push(res.metrics.shiftRecoveryTicks);
      }
      records.push({
        exp: 'exp13c_shift',
        variant: label,
        seed: 138000 + i,
        metrics: res.metrics,
      });
    }
    recTicks.sort((a, b) => a - b);
    const med = recTicks.length ? recTicks[Math.floor(recTicks.length / 2)] : '-';
    console.log(
      `  [13c shift] ${label.padEnd(22)}: Recovered=${((recov / trials) * 100).toFixed(1)}%, MedRecTick=${med}`,
    );
  }

  return writeJsonl('exp13_iso_compute_byzantine.jsonl', records);
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const t0 = Date.now();
  runExp12();
  runExp13();
  console.log(`\nCompleted Exp 12 & Exp 13 in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
}
