/**
 * Deep experiment suite runner with real per-trial JSONL logging into `logs/`.
 * Runs:
 *   Exp 1: Organization & Rhythm (logs/exp1_organization.jsonl)
 *   Exp 2: Bounded Memory x Shared Blackboard (logs/exp2_memory_blackboard.jsonl)
 *   Exp 3: False Consensus & Correction (logs/exp3_false_consensus.jsonl)
 *   Exp 4: Capability Degradation Frontier (logs/exp4_capability_degradation.jsonl)
 *   Exp 5: Cross-Task Generalization across 3 ProblemGraphs (logs/exp5_multi_graphs.jsonl)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSimulation, DEFAULT_ABILITIES } from './simulation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGS_DIR = path.resolve(__dirname, '..', 'logs');

function ensureLogsDir() {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
}

function writeJsonl(filename, records) {
  ensureLogsDir();
  const fullPath = path.join(LOGS_DIR, filename);
  const content = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(fullPath, content, 'utf8');
  return fullPath;
}

function runAndLog(exp, variant, config, trials, baseSeed, records, extra = {}) {
  let goals = 0;
  let falseEnd = 0;
  for (let i = 0; i < trials; i += 1) {
    const seed = baseSeed + i;
    const res = runSimulation({ ...config, seed, recordTrace: false });
    const m = res.metrics;
    if (m.goalReached) goals += 1;
    if (m.falseConsensusActiveAtEnd) falseEnd += 1;
    records.push({
      exp,
      variant,
      seed,
      ...extra,
      configSummary: {
        problemGraph: config.problemGraph || 'synthesis_with_trap',
        topology: config.topology,
        rhythm: config.rhythm || 'continuous',
        speakingOrder: config.speakingOrder || 'novelty_priority',
        interruptPolicy: config.interruptPolicy || 'immediate_interrupt',
        blackboardMode: config.blackboardMode || 'structured',
        memoryCapacity: config.memoryCapacity ?? 4,
        detectFalseProb: config.abilities?.detectFalseProb ?? DEFAULT_ABILITIES.detectFalseProb,
        assocScale: config.abilities?.assocScale ?? DEFAULT_ABILITIES.assocScale,
        ticks: config.ticks ?? 80,
      },
      metrics: m,
    });
  }
  console.log(
    `  [${exp}] ${variant}: Goal=${((goals / trials) * 100).toFixed(1)}%, EndFalse=${((falseEnd / trials) * 100).toFixed(1)}% (n=${trials})`,
  );
}

export function runExp1() {
  const records = [];
  const base = {
    problemGraph: 'synthesis_with_trap',
    ticks: 80,
    unitCount: 8,
    memoryCapacity: 4,
    speakingOrder: 'novelty_priority',
    interruptPolicy: 'immediate_interrupt',
    blackboardMode: 'structured',
  };
  runAndLog('exp1', 'isolated_solo', { ...base, topology: 'isolated', blackboardMode: 'off' }, 120, 1000, records);
  runAndLog('exp1', 'all_to_all_continuous', { ...base, topology: 'all_to_all', rhythm: 'continuous' }, 120, 1000, records);
  runAndLog('exp1', 'all_to_all_intermittent', { ...base, topology: 'all_to_all', rhythm: 'intermittent' }, 120, 1000, records);
  runAndLog('exp1', 'ring_continuous', { ...base, topology: 'ring', rhythm: 'continuous' }, 120, 1000, records);
  runAndLog('exp1', 'groups_bridge_continuous', { ...base, topology: 'groups_bridge', rhythm: 'continuous' }, 120, 1000, records);
  runAndLog('exp1', 'star_leader_continuous', { ...base, topology: 'star_leader', rhythm: 'continuous' }, 120, 1000, records);
  return writeJsonl('exp1_organization.jsonl', records);
}

export function runExp2() {
  const records = [];
  for (const M of [2, 3, 4, 6]) {
    for (const bb of ['off', 'structured']) {
      runAndLog(
        'exp2',
        `gb_M${M}_BB_${bb}`,
        {
          problemGraph: 'synthesis_with_trap',
          ticks: 80,
          unitCount: 8,
          topology: 'groups_bridge',
          rhythm: 'continuous',
          speakingOrder: 'novelty_priority',
          interruptPolicy: 'immediate_interrupt',
          memoryCapacity: M,
          blackboardMode: bb,
        },
        100,
        2000,
        records,
        { memoryCapacity: M, blackboardMode: bb },
      );
    }
  }
  return writeJsonl('exp2_memory_blackboard.jsonl', records);
}

export function runExp3() {
  const records = [];
  const base = {
    problemGraph: 'synthesis_with_trap',
    ticks: 80,
    unitCount: 8,
    memoryCapacity: 4,
    rhythm: 'continuous',
    speakingOrder: 'free_competition',
  };
  runAndLog(
    'exp3',
    'all_to_all_wait_consensus_only',
    { ...base, topology: 'all_to_all', interruptPolicy: 'wait_turn', blackboardMode: 'consensus_only' },
    120,
    3000,
    records,
  );
  runAndLog(
    'exp3',
    'all_to_all_immediate_structured',
    { ...base, topology: 'all_to_all', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured' },
    120,
    3000,
    records,
  );
  runAndLog(
    'exp3',
    'groups_bridge_immediate_structured',
    { ...base, topology: 'groups_bridge', interruptPolicy: 'immediate_interrupt', blackboardMode: 'structured' },
    120,
    3000,
    records,
  );
  return writeJsonl('exp3_false_consensus.jsonl', records);
}

export function runExp4() {
  const records = [];
  const trials = 80;

  // 4a: Memory phase transition M in {1, 2, 3, 4, 6}
  for (const M of [1, 2, 3, 4, 6]) {
    runAndLog(
      'exp4a_memory',
      `isolated_M${M}`,
      {
        problemGraph: 'synthesis_with_trap',
        ticks: 80,
        unitCount: 8,
        topology: 'isolated',
        blackboardMode: 'off',
        memoryCapacity: M,
      },
      trials,
      4000,
      records,
      { sweep: 'memory', param: M, regime: 'isolated_off' },
    );
    runAndLog(
      'exp4a_memory',
      `gb_off_M${M}`,
      {
        problemGraph: 'synthesis_with_trap',
        ticks: 80,
        unitCount: 8,
        topology: 'groups_bridge',
        speakingOrder: 'novelty_priority',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'off',
        memoryCapacity: M,
      },
      trials,
      4000,
      records,
      { sweep: 'memory', param: M, regime: 'gb_off' },
    );
    runAndLog(
      'exp4a_memory',
      `gb_structured_M${M}`,
      {
        problemGraph: 'synthesis_with_trap',
        ticks: 80,
        unitCount: 8,
        topology: 'groups_bridge',
        speakingOrder: 'novelty_priority',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
        memoryCapacity: M,
      },
      trials,
      4000,
      records,
      { sweep: 'memory', param: M, regime: 'gb_structured' },
    );
  }

  // 4b: Error-detection threshold sweep under free_competition
  for (const p of [0.0, 0.05, 0.12, 0.22, 0.40]) {
    runAndLog(
      'exp4b_verify',
      `a2a_cons_p${p}`,
      {
        problemGraph: 'synthesis_with_trap',
        ticks: 80,
        unitCount: 8,
        topology: 'all_to_all',
        speakingOrder: 'free_competition',
        interruptPolicy: 'wait_turn',
        blackboardMode: 'consensus_only',
        memoryCapacity: 4,
        abilities: { ...DEFAULT_ABILITIES, detectFalseProb: p },
      },
      trials,
      4500,
      records,
      { sweep: 'detectFalseProb', param: p, regime: 'a2a_wait_cons' },
    );
    runAndLog(
      'exp4b_verify',
      `gb_struct_p${p}`,
      {
        problemGraph: 'synthesis_with_trap',
        ticks: 80,
        unitCount: 8,
        topology: 'groups_bridge',
        speakingOrder: 'free_competition',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
        memoryCapacity: 4,
        abilities: { ...DEFAULT_ABILITIES, detectFalseProb: p },
      },
      trials,
      4500,
      records,
      { sweep: 'detectFalseProb', param: p, regime: 'gb_imm_struct' },
    );
  }

  // 4c: Association/reasoning speed sweep
  for (const s of [0.3, 0.5, 0.8, 1.0, 1.3]) {
    runAndLog(
      'exp4c_assoc',
      `isolated_s${s}`,
      {
        problemGraph: 'synthesis_with_trap',
        ticks: 80,
        unitCount: 8,
        topology: 'isolated',
        blackboardMode: 'off',
        memoryCapacity: 4,
        abilities: { ...DEFAULT_ABILITIES, assocScale: s },
      },
      trials,
      4900,
      records,
      { sweep: 'assocScale', param: s, regime: 'isolated_off' },
    );
    runAndLog(
      'exp4c_assoc',
      `gb_struct_s${s}`,
      {
        problemGraph: 'synthesis_with_trap',
        ticks: 80,
        unitCount: 8,
        topology: 'groups_bridge',
        speakingOrder: 'novelty_priority',
        interruptPolicy: 'immediate_interrupt',
        blackboardMode: 'structured',
        memoryCapacity: 4,
        abilities: { ...DEFAULT_ABILITIES, assocScale: s },
      },
      trials,
      4900,
      records,
      { sweep: 'assocScale', param: s, regime: 'gb_structured' },
    );
  }

  return writeJsonl('exp4_capability_degradation.jsonl', records);
}

export function runExp5() {
  const records = [];
  const trials = 80;
  const presets = ['synthesis_with_trap', 'multi_trap_maze', 'deep_serial_chain'];
  const topologies = ['isolated', 'all_to_all', 'ring', 'groups_bridge', 'star_leader'];

  for (const preset of presets) {
    for (const topo of topologies) {
      runAndLog(
        'exp5',
        `${preset}__${topo}`,
        {
          problemGraph: preset,
          ticks: 80,
          unitCount: 8,
          topology: topo,
          rhythm: 'continuous',
          speakingOrder: 'free_competition',
          interruptPolicy: 'immediate_interrupt',
          blackboardMode: topo === 'isolated' ? 'off' : 'structured',
          memoryCapacity: 4,
        },
        trials,
        5500,
        records,
        { preset, topology: topo },
      );
    }
  }
  return writeJsonl('exp5_multi_graphs.jsonl', records);
}

export function runDeepSuite(suite = 'all') {
  console.log(`=== Running Deep Experiments (suite=${suite}) ===`);
  const written = [];
  if (suite === 'all' || suite === 'base') {
    written.push(runExp1(), runExp2(), runExp3());
  }
  if (suite === 'all' || suite === 'degrade') {
    written.push(runExp4());
  }
  if (suite === 'all' || suite === 'graphs') {
    written.push(runExp5());
  }
  console.log(`Saved ${written.length} log files to ${LOGS_DIR}`);
  return written;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = process.argv.find((a) => a.startsWith('--suite='));
  const suite = arg ? arg.split('=')[1] : 'all';
  runDeepSuite(suite);
}
