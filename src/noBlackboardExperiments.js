/**
 * Experiment 15: What Replaces a Global Blackboard When None Can Exist?
 * Output: logs/exp15_bb_alternatives.jsonl
 *
 *   15a: Compares 6 physical regimes across N = 16, 32, 64, 128 on `large_research_web` (36n, M=4, ticks=120):
 *     - agent_global_bb:     modular_clusters + global BB (upper bound for AI agents with shared memory)
 *     - local_ring_baseline: ring + local_squad BB (Exp 12 baseline that collapsed to 0%)
 *     - local_small_world:   small_world_clusters + local_squad BB (short O(log N) graph shortcuts)
 *     - local_plus_gossip:   modular_clusters + local_squad BB + periodic peer-to-peer gossip
 *     - local_plus_gwt_hub:  modular_clusters + local_squad BB + tiny GWT/thalamic relay bottleneck
 *     - zero_bb_gossip:      modular_clusters + blackboardMode='off' + peer-to-peer gossip (biological)
 *
 *   15b: Iso-compute frontier re-check separating Agent Global-BB mode from decentralized/bottlenecked modes.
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

export function runExp15() {
  console.log('=== Experiment 15: Physical Alternatives Without a Global Blackboard ===');
  const records = [];
  const ticks = 120;

  // 15a: Regime x Scale
  const regimes = [
    {
      name: 'agent_global_bb',
      cfg: { topology: 'modular_clusters', blackboardMode: 'structured', blackboardScope: 'global' },
    },
    {
      name: 'local_ring_baseline',
      cfg: { topology: 'ring', blackboardMode: 'structured', blackboardScope: 'local_squad' },
    },
    {
      name: 'local_small_world',
      cfg: { topology: 'small_world_clusters', blackboardMode: 'structured', blackboardScope: 'local_squad' },
    },
    {
      name: 'local_plus_gossip',
      cfg: { topology: 'modular_clusters', blackboardMode: 'structured', blackboardScope: 'local_squad', gossipInterval: 3 },
    },
    {
      name: 'local_plus_gwt_hub',
      cfg: { topology: 'modular_clusters', blackboardMode: 'structured', blackboardScope: 'local_squad', gwtCapacity: 4, gwtInterval: 4 },
    },
    {
      name: 'zero_bb_gossip',
      cfg: { topology: 'modular_clusters', blackboardMode: 'off', blackboardScope: 'local_squad', gossipInterval: 3 },
    },
  ];

  const sizes = [16, 32, 64, 128];
  const trials15a = 35;

  for (const reg of regimes) {
    for (const N of sizes) {
      let goals = 0;
      let disc = 0;
      let msgSum = 0;
      let falseEnd = 0;
      for (let i = 0; i < trials15a; i += 1) {
        const seed = 150000 + i;
        const res = runSimulation({
          seed,
          ticks,
          unitCount: N,
          problemGraph: 'large_research_web',
          speakingOrder: 'free_competition',
          interruptPolicy: 'immediate_interrupt',
          blackboardCap: 14,
          memoryCapacity: 4,
          recordTrace: false,
          ...reg.cfg,
        });
        if (res.metrics.goalReached) goals += 1;
        if (res.metrics.goalDiscovered) disc += 1;
        if (res.metrics.falseConsensusActiveAtEnd) falseEnd += 1;
        msgSum += res.metrics.messagesSent;
        records.push({
          exp: 'exp15a_alternatives',
          regime: reg.name,
          unitCount: N,
          seed,
          metrics: res.metrics,
        });
      }
      console.log(
        `  [15a ${reg.name.padEnd(20)}] N=${String(N).padStart(3)}: Goal=${((goals / trials15a) * 100).toFixed(1)}%, Disc=${((disc / trials15a) * 100).toFixed(1)}%, EndFalse=${((falseEnd / trials15a) * 100).toFixed(1)}%, Msgs=${(msgSum / trials15a).toFixed(0)}`,
      );
    }
  }

  // 15b: Iso-compute frontier re-check (Global-BB vs Decentralized / GWT alternatives)
  console.log('\n  --- 15b: Iso-Compute Re-Check (Global BB vs Gossip vs GWT) ---');
  const trials15b = 50;

  const runBestOfK = (label, tierName, k) => {
    const tier = CAPABILITY_TIERS[tierName];
    let goals = 0;
    let costSum = 0;
    for (let i = 0; i < trials15b; i += 1) {
      let solved = false;
      let firstTick = null;
      for (let t = 0; t < k; t += 1) {
        const res = runSimulation({
          seed: 155000 + i * 20 + t,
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
        exp: 'exp15b_iso',
        variant: label,
        category: 'solo_frontier',
        tier: tierName,
        k,
        totalComputeCost: totalCost,
        seed: 155000 + i,
        metrics: { goalReached: solved, goalConsensusTick: firstTick, messagesSent: 0, falseConsensusActiveAtEnd: false },
      });
    }
    console.log(
      `  [15b] ${label.padEnd(24)}: Goal=${((goals / trials15b) * 100).toFixed(1)}%, Cost=${(costSum / trials15b).toFixed(0)}`,
    );
  };

  const runTeam = (label, category, tierName, N, extraCfg) => {
    const tier = CAPABILITY_TIERS[tierName];
    let goals = 0;
    let costSum = 0;
    let msgSum = 0;
    for (let i = 0; i < trials15b; i += 1) {
      const res = runSimulation({
        seed: 155000 + i,
        ticks,
        unitCount: N,
        problemGraph: 'large_research_web',
        topology: 'modular_clusters',
        speakingOrder: 'free_competition',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
        blackboardCap: 14,
        memoryCapacity: tier.memoryCapacity,
        abilities: tier.abilities,
        recordTrace: false,
        ...extraCfg,
      });
      const totalCost =
        N * TIER_COST_PER_UNIT_TICK[tierName] * ticks +
        COMM_COST_PER_MSG * res.metrics.messagesSent;
      costSum += totalCost;
      msgSum += res.metrics.messagesSent;
      if (res.metrics.goalReached) goals += 1;
      records.push({
        exp: 'exp15b_iso',
        variant: label,
        category,
        tier: tierName,
        unitCount: N,
        totalComputeCost: Math.round(totalCost),
        seed: 155000 + i,
        metrics: res.metrics,
      });
    }
    console.log(
      `  [15b] ${label.padEnd(24)}: Goal=${((goals / trials15b) * 100).toFixed(1)}%, Cost=${(costSum / trials15b).toFixed(0)}, Msgs=${(msgSum / trials15b).toFixed(0)}`,
    );
  };

  runBestOfK('1x_frontier', 'frontier', 1);
  runBestOfK('best_of_4_frontier', 'frontier', 4);
  runTeam('24x_small_global_bb', 'agent_global_bb', 'small', 24, { blackboardScope: 'global' });
  runTeam('64x_small_global_bb', 'agent_global_bb', 'small', 64, { blackboardScope: 'global' });
  runTeam('32x_medium_global_bb', 'agent_global_bb', 'medium', 32, { blackboardScope: 'global' });
  runTeam('64x_small_gossip', 'no_global_gossip', 'small', 64, { blackboardScope: 'local_squad', gossipInterval: 3 });
  runTeam('64x_small_gwt', 'no_global_gwt', 'small', 64, { blackboardScope: 'local_squad', gwtCapacity: 4, gwtInterval: 4 });
  runTeam('32x_medium_gossip', 'no_global_gossip', 'medium', 32, { blackboardScope: 'local_squad', gossipInterval: 3 });
  runTeam('32x_medium_gwt', 'no_global_gwt', 'medium', 32, { blackboardScope: 'local_squad', gwtCapacity: 4, gwtInterval: 4 });

  return writeJsonl('exp15_bb_alternatives.jsonl', records);
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const t0 = Date.now();
  runExp15();
  console.log(`\nCompleted Exp 15 in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
}
