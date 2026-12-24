/**
 * Runs 3 comparative verification experiments mirroring Blueprint.md §V:
 * 1. Organization & Rhythm (fixed unit capability, M=4, structured blackboard)
 * 2. Bounded Memory vs Shared Blackboard (groups_bridge, M in {2,3,4,6})
 * 3. Premature False Consensus & Correction (interrupt + structured revocation)
 */

import { runSimulation } from './simulation.js';

function parseTrialsArg() {
  const arg = process.argv.find((a) => a.startsWith('--trials='));
  if (!arg) return null;
  const n = Number.parseInt(arg.split('=')[1], 10);
  return Number.isFinite(n) && n >= 10 ? n : null;
}

function median(values) {
  if (!values || values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function pct(num, denom) {
  if (!denom) return '0.0%';
  return `${((num / denom) * 100).toFixed(1)}%`;
}

export function runBatch(label, config, trials = 100, baseSeed = 1000) {
  let goals = 0;
  let discovered = 0;
  let falseReached = 0;
  let falseCorrected = 0;
  let falseEnd = 0;
  let divSum = 0;
  let giniSum = 0;
  let msgSum = 0;
  let chalSum = 0;
  let revSum = 0;
  const goalTicks = [];

  for (let i = 0; i < trials; i += 1) {
    const res = runSimulation({ ...config, seed: baseSeed + i, recordTrace: false });
    const m = res.metrics;
    if (m.goalDiscovered) discovered += 1;
    if (m.goalReached) {
      goals += 1;
      goalTicks.push(m.goalConsensusTick);
    }
    if (m.falseConsensusReached) falseReached += 1;
    if (m.falseConsensusCorrected) falseCorrected += 1;
    if (m.falseConsensusActiveAtEnd) falseEnd += 1;
    divSum += m.avgBranchDiversity;
    giniSum += m.trustGini;
    msgSum += m.messagesSent;
    chalSum += m.challengesSent;
    revSum += m.revocations;
  }

  return {
    label,
    trials,
    goalRate: goals / trials,
    discoverRate: discovered / trials,
    medianGoalTick: median(goalTicks),
    falseRate: falseReached / trials,
    falseEndRate: falseEnd / trials,
    correctedRate: falseReached > 0 ? falseCorrected / falseReached : null,
    avgDiversity: divSum / trials,
    avgTrustGini: giniSum / trials,
    avgMessages: msgSum / trials,
    avgChallenges: chalSum / trials,
    avgRevocations: revSum / trials,
  };
}

function printTable(title, rows) {
  console.log(`\n## ${title}\n`);
  console.log(
    '| Strategy | Trials | Goal% | Disc% | MedTick | False% | EndFalse% | Correct% | BranchDiv | TrustGini | Msgs | Revokes |',
  );
  console.log(
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  );
  for (const r of rows) {
    const med = r.medianGoalTick !== null ? r.medianGoalTick.toFixed(1) : '-';
    const corr = r.correctedRate !== null ? pct(r.correctedRate, 1) : '-';
    console.log(
      `| ${r.label} | ${r.trials} | ${pct(r.goalRate, 1)} | ${pct(r.discoverRate, 1)} | ${med} | ${pct(r.falseRate, 1)} | ${pct(r.falseEndRate, 1)} | ${corr} | ${r.avgDiversity.toFixed(2)} | ${r.avgTrustGini.toFixed(3)} | ${r.avgMessages.toFixed(0)} | ${r.avgRevocations.toFixed(2)} |`,
    );
  }
}

export function runAllExperiments(trialsOverride = null) {
  const t1 = trialsOverride ?? 120;
  const t2 = trialsOverride ?? 100;
  const t3 = trialsOverride ?? 120;

  console.log('# DiscussingRoom Verification Experiments');
  console.log(
    'Fixed individual unit capabilities across topologies; only organization, rhythm, memory capacity, interruption, and blackboard policy vary.',
  );

  // Experiment 1: Organization & Rhythm
  const exp1Base = {
    ticks: 80,
    unitCount: 8,
    memoryCapacity: 4,
    speakingOrder: 'novelty_priority',
    interruptPolicy: 'immediate_interrupt',
    blackboardMode: 'structured',
  };
  const exp1Rows = [
    runBatch('isolated (solo only)', { ...exp1Base, topology: 'isolated', blackboardMode: 'off' }, t1, 1000),
    runBatch('all_to_all (continuous)', { ...exp1Base, topology: 'all_to_all', rhythm: 'continuous' }, t1, 1000),
    runBatch('all_to_all (intermittent)', { ...exp1Base, topology: 'all_to_all', rhythm: 'intermittent' }, t1, 1000),
    runBatch('ring (continuous)', { ...exp1Base, topology: 'ring', rhythm: 'continuous' }, t1, 1000),
    runBatch('groups_bridge (continuous)', { ...exp1Base, topology: 'groups_bridge', rhythm: 'continuous' }, t1, 1000),
    runBatch('star_leader (continuous)', { ...exp1Base, topology: 'star_leader', rhythm: 'continuous' }, t1, 1000),
  ];
  printTable('Experiment 1: Organization & Rhythm (M=4, structured BB, immediate_interrupt)', exp1Rows);

  // Experiment 2: Bounded Memory vs Shared Blackboard
  const exp2Rows = [];
  for (const M of [2, 3, 4, 6]) {
    exp2Rows.push(
      runBatch(
        `groups_bridge M=${M} BB=off`,
        {
          ticks: 80,
          unitCount: 8,
          topology: 'groups_bridge',
          rhythm: 'continuous',
          speakingOrder: 'novelty_priority',
          interruptPolicy: 'immediate_interrupt',
          memoryCapacity: M,
          blackboardMode: 'off',
        },
        t2,
        2000,
      ),
    );
    exp2Rows.push(
      runBatch(
        `groups_bridge M=${M} BB=structured`,
        {
          ticks: 80,
          unitCount: 8,
          topology: 'groups_bridge',
          rhythm: 'continuous',
          speakingOrder: 'novelty_priority',
          interruptPolicy: 'immediate_interrupt',
          memoryCapacity: M,
          blackboardMode: 'structured',
        },
        t2,
        2000,
      ),
    );
  }
  printTable('Experiment 2: Bounded Memory (M) vs Shared Blackboard (groups_bridge)', exp2Rows);

  // Experiment 3: Premature False Consensus & Correction
  const exp3Base = {
    ticks: 80,
    unitCount: 8,
    memoryCapacity: 4,
    rhythm: 'continuous',
    speakingOrder: 'free_competition',
  };
  const exp3Rows = [
    runBatch(
      'all_to_all + wait_turn + consensus_only',
      {
        ...exp3Base,
        topology: 'all_to_all',
        interruptPolicy: 'wait_turn',
        blackboardMode: 'consensus_only',
      },
      t3,
      3000,
    ),
    runBatch(
      'all_to_all + immediate + structured',
      {
        ...exp3Base,
        topology: 'all_to_all',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
      },
      t3,
      3000,
    ),
    runBatch(
      'groups_bridge + immediate + structured',
      {
        ...exp3Base,
        topology: 'groups_bridge',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
      },
      t3,
      3000,
    ),
  ];
  printTable('Experiment 3: Premature False Consensus & Correction (free_competition, M=4)', exp3Rows);

  console.log('\n## Key Findings');
  const iso = exp1Rows[0];
  const gb = exp1Rows[4];
  const a2a = exp1Rows[1];
  console.log(
    `- Collaboration uplift (M=4): isolated=${pct(iso.goalRate, 1)} vs groups_bridge=${pct(gb.goalRate, 1)}, all_to_all=${pct(a2a.goalRate, 1)}.`,
  );
  const m2Off = exp2Rows[0];
  const m2On = exp2Rows[1];
  const m3Off = exp2Rows[2];
  const m3On = exp2Rows[3];
  console.log(
    `- Blackboard rescue (tight memory): M=2 off=${pct(m2Off.goalRate, 1)} -> structured=${pct(m2On.goalRate, 1)}; M=3 off=${pct(m3Off.goalRate, 1)} -> structured=${pct(m3On.goalRate, 1)}.`,
  );
  const e3Bad = exp3Rows[0];
  const e3Mid = exp3Rows[1];
  const e3Good = exp3Rows[2];
  console.log(
    `- False consensus defense: all_to_all+wait_turn+consensus_only False%=${pct(e3Bad.falseRate, 1)} (Goal%=${pct(e3Bad.goalRate, 1)}) vs all_to_all+immediate+structured False%=${pct(e3Mid.falseRate, 1)} (Goal%=${pct(e3Mid.goalRate, 1)}) vs groups_bridge+immediate+structured False%=${pct(e3Good.falseRate, 1)} (Goal%=${pct(e3Good.goalRate, 1)}).`,
  );
}

// Run when invoked directly via CLI
if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  runAllExperiments(parseTrialsArg());
}
