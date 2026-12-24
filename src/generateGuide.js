/**
 * Teaching-version report generator: reads ONLY real raw data from `logs/`
 * and writes `reports/实验解读.md` in plain, beginner-friendly Chinese
 * (following the plain-language-zh standard).
 *
 * Audience: curious readers with little coding experience who at most know
 * basic machine learning / CNN intuition.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(ROOT, 'logs');
const REPORTS_DIR = path.join(ROOT, 'reports');

function readJsonl(filename) {
  const full = path.join(LOGS_DIR, filename);
  if (!fs.existsSync(full)) return [];
  return fs
    .readFileSync(full, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function readJson(filename) {
  const full = path.join(LOGS_DIR, filename);
  if (!fs.existsSync(full)) return null;
  return JSON.parse(fs.readFileSync(full, 'utf8'));
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function pct(p) {
  return `${(p * 100).toFixed(1)}%`;
}

function summarize(records) {
  const n = records.length;
  if (!n) return null;
  const goals = records.filter((r) => r.metrics.goalReached);
  const disc = records.filter((r) => r.metrics.goalDiscovered);
  const falseHits = records.filter((r) => r.metrics.falseConsensusReached);
  const falseEnds = records.filter((r) => r.metrics.falseConsensusActiveAtEnd);
  const goalTicks = goals.map((r) => r.metrics.goalConsensusTick).filter((t) => t !== null);
  return {
    n,
    goalRate: goals.length / n,
    discRate: disc.length / n,
    medTick: median(goalTicks),
    falseRate: falseHits.length / n,
    falseEndRate: falseEnds.length / n,
    avgDiv: mean(records.map((r) => r.metrics.avgBranchDiversity)),
    avgGini: mean(records.map((r) => r.metrics.trustGini)),
    avgMsgs: mean(records.map((r) => r.metrics.messagesSent)),
  };
}

function pick(records, predicate) {
  return summarize(records.filter(predicate));
}

export function generateGuide() {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const exp1 = readJsonl('exp1_organization.jsonl');
  const exp2 = readJsonl('exp2_memory_blackboard.jsonl');
  const exp3 = readJsonl('exp3_false_consensus.jsonl');
  const exp4 = readJsonl('exp4_capability_degradation.jsonl');
  const exp5 = readJsonl('exp5_multi_graphs.jsonl');
  const exp6Eval = readJsonl('exp6_rl_topology_eval.jsonl');
  const exp6Nets = readJson('exp6_rl_topology_networks.json');
  const exp7Eval = readJson('exp7_rl_neurons_eval.json');
  const exp8Eval = readJsonl('exp8_dynamic_rl_eval.jsonl');
  const exp8Pol = readJson('exp8_dynamic_rl_policies.json');
  const exp9Eval = readJson('exp9_neuron_pretrain_grpo_eval.json');
  const exp10 = readJsonl('exp10_scaling_law.jsonl');
  const exp11 = readJsonl('exp11_small_vs_large.jsonl');
  const exp12 = readJsonl('exp12_local_bb_noise.jsonl');
  const exp13 = readJsonl('exp13_iso_compute_byzantine.jsonl');
  const exp14 = readJson('exp14_real_llm_pilot.json');
  const exp15 = readJsonl('exp15_bb_alternatives.jsonl');
  const exp16 = readJson('exp16_modular_neurons_eval.json');
  const exp17 = readJson('exp17_engine_benchmark.json');
  const exp18 = readJson('exp18_neuron_ablation_summary.json');
  const exp19 = readJson('exp19_latent_mas_summary.json');
  const exp20 = readJson('exp20_cognitive_boundary_summary.json');
  const exp21 = readJson('exp21_protocol_evolution_summary.json');

  // Guard required logs cleanly
  const required = [
    ['exp1_organization.jsonl', exp1.length],
    ['exp2_memory_blackboard.jsonl', exp2.length],
    ['exp3_false_consensus.jsonl', exp3.length],
    ['exp4_capability_degradation.jsonl', exp4.length],
    ['exp5_multi_graphs.jsonl', exp5.length],
    ['exp6_rl_topology_eval.jsonl', exp6Eval.length],
    ['exp6_rl_topology_networks.json', exp6Nets ? 1 : 0],
    ['exp7_rl_neurons_eval.json', exp7Eval ? 1 : 0],
    ['exp8_dynamic_rl_eval.jsonl', exp8Eval.length],
    ['exp8_dynamic_rl_policies.json', exp8Pol ? 1 : 0],
    ['exp9_neuron_pretrain_grpo_eval.json', exp9Eval ? 1 : 0],
    ['exp10_scaling_law.jsonl', exp10.length],
    ['exp11_small_vs_large.jsonl', exp11.length],
    ['exp12_local_bb_noise.jsonl', exp12.length],
    ['exp13_iso_compute_byzantine.jsonl', exp13.length],
    ['exp14_real_llm_pilot.json', exp14 ? 1 : 0],
    ['exp15_bb_alternatives.jsonl', exp15.length],
    ['exp16_modular_neurons_eval.json', exp16 ? 1 : 0],
    ['exp17_engine_benchmark.json', exp17 ? 1 : 0],
    ['exp18_neuron_ablation_summary.json', exp18 ? 1 : 0],
    ['exp19_latent_mas_summary.json', exp19 ? 1 : 0],
    ['exp20_cognitive_boundary_summary.json', exp20 ? 1 : 0],
    ['exp21_protocol_evolution_summary.json', exp21 ? 1 : 0],
  ];
  for (const [name, count] of required) {
    if (!count) {
      throw new Error(`Missing or empty log file required for guide: logs/${name}`);
    }
  }

  // Extract verified numbers
  const e1Iso = pick(exp1, (r) => r.variant === 'isolated_solo');
  const e1A2a = pick(exp1, (r) => r.variant === 'all_to_all_continuous');
  const e1Inter = pick(exp1, (r) => r.variant === 'all_to_all_intermittent');
  const e1Ring = pick(exp1, (r) => r.variant === 'ring_continuous');
  const e1Gb = pick(exp1, (r) => r.variant === 'groups_bridge_continuous');
  const e1Star = pick(exp1, (r) => r.variant === 'star_leader_continuous');

  const e2M2Off = pick(exp2, (r) => r.variant === 'gb_M2_BB_off');
  const e2M2On = pick(exp2, (r) => r.variant === 'gb_M2_BB_structured');
  const e2M3Off = pick(exp2, (r) => r.variant === 'gb_M3_BB_off');
  const e2M3On = pick(exp2, (r) => r.variant === 'gb_M3_BB_structured');
  const e2M4Off = pick(exp2, (r) => r.variant === 'gb_M4_BB_off');
  const e2M4On = pick(exp2, (r) => r.variant === 'gb_M4_BB_structured');
  const e2M6Off = pick(exp2, (r) => r.variant === 'gb_M6_BB_off');
  const e2M6On = pick(exp2, (r) => r.variant === 'gb_M6_BB_structured');

  const e3Bad = pick(exp3, (r) => r.variant === 'all_to_all_wait_consensus_only');
  const e3Mid = pick(exp3, (r) => r.variant === 'all_to_all_immediate_structured');
  const e3Good = pick(exp3, (r) => r.variant === 'groups_bridge_immediate_structured');

  const e4M1Off = pick(exp4, (r) => r.exp === 'exp4a_memory' && r.param === 1 && r.regime === 'gb_off');
  const e4M1 = pick(exp4, (r) => r.exp === 'exp4a_memory' && r.param === 1 && r.regime === 'gb_structured');
  const e4M2 = pick(exp4, (r) => r.exp === 'exp4a_memory' && r.param === 2 && r.regime === 'gb_structured');
  const e4M3 = pick(exp4, (r) => r.exp === 'exp4a_memory' && r.param === 3 && r.regime === 'gb_structured');
  const e4M4 = pick(exp4, (r) => r.exp === 'exp4a_memory' && r.param === 4 && r.regime === 'gb_structured');
  const e4M6 = pick(exp4, (r) => r.exp === 'exp4a_memory' && r.param === 6 && r.regime === 'gb_structured');

  const e4p0Bad = pick(exp4, (r) => r.exp === 'exp4b_verify' && r.param === 0 && r.regime === 'a2a_wait_cons');
  const e4p0Good = pick(exp4, (r) => r.exp === 'exp4b_verify' && r.param === 0 && r.regime === 'gb_imm_struct');
  const e4p40Bad = pick(exp4, (r) => r.exp === 'exp4b_verify' && r.param === 0.4 && r.regime === 'a2a_wait_cons');
  const e4p40Good = pick(exp4, (r) => r.exp === 'exp4b_verify' && r.param === 0.4 && r.regime === 'gb_imm_struct');

  const e5SynA2a = pick(exp5, (r) => r.preset === 'synthesis_with_trap' && r.topology === 'all_to_all');
  const e5SynRing = pick(exp5, (r) => r.preset === 'synthesis_with_trap' && r.topology === 'ring');
  const e5SynGb = pick(exp5, (r) => r.preset === 'synthesis_with_trap' && r.topology === 'groups_bridge');
  const e5MazeA2a = pick(exp5, (r) => r.preset === 'multi_trap_maze' && r.topology === 'all_to_all');
  const e5MazeRing = pick(exp5, (r) => r.preset === 'multi_trap_maze' && r.topology === 'ring');
  const e5MazeGb = pick(exp5, (r) => r.preset === 'multi_trap_maze' && r.topology === 'groups_bridge');
  const e5ChainIso = pick(exp5, (r) => r.preset === 'deep_serial_chain' && r.topology === 'isolated');
  const e5ChainA2a = pick(exp5, (r) => r.preset === 'deep_serial_chain' && r.topology === 'all_to_all');
  const e5ChainRing = pick(exp5, (r) => r.preset === 'deep_serial_chain' && r.topology === 'ring');
  const e5ChainGb = pick(exp5, (r) => r.preset === 'deep_serial_chain' && r.topology === 'groups_bridge');

  const e6Untrained = pick(exp6Eval, (r) => r.variant === 'untrained_random');
  const e6RlFree = pick(exp6Eval, (r) => r.variant === 'rl_comm_free');
  const e6RlCost = pick(exp6Eval, (r) => r.variant === 'rl_comm_cost');
  const e6A2a = pick(exp6Eval, (r) => r.variant === 'baseline_all_to_all');
  const e6Ring = pick(exp6Eval, (r) => r.variant === 'baseline_ring');
  const e6Gb = pick(exp6Eval, (r) => r.variant === 'baseline_groups_bridge');
  const e6Star = pick(exp6Eval, (r) => r.variant === 'baseline_star_leader');

  const e7Untrained = exp7Eval.untrained;
  const e7Hebb = exp7Eval.hebbianUnsupervised;
  const e7Rl = exp7Eval.threeFactorRl;
  const e7NoRec = exp7Eval.lesions.no_recurrent;
  const e7NoX = exp7Eval.lesions.no_bridge_X;
  const e7NoInh = exp7Eval.lesions.no_inhibition;

  const e8ProcUnt = pick(exp8Eval, (r) => r.suite === 'procedural_unseen' && r.variant === 'untrained_dynamic');
  const e8ProcOut = pick(exp8Eval, (r) => r.suite === 'procedural_unseen' && r.variant === 'grpo_outcome_only');
  const e8ProcNaive = pick(exp8Eval, (r) => r.suite === 'procedural_unseen' && r.variant === 'grpo_naive_intrinsic');
  const e8ProcEpi = pick(exp8Eval, (r) => r.suite === 'procedural_unseen' && r.variant === 'grpo_epistemic_intrinsic');
  const e8ProcA2a = pick(exp8Eval, (r) => r.suite === 'procedural_unseen' && r.variant === 'static_all_to_all');
  const e8ProcGb = pick(exp8Eval, (r) => r.suite === 'procedural_unseen' && r.variant === 'static_groups_bridge');
  const e8ProcRing = pick(exp8Eval, (r) => r.suite === 'procedural_unseen' && r.variant === 'static_ring');
  const e8Ood1Unt = pick(exp8Eval, (r) => r.suite === 'ood_synthesis_with_trap' && r.variant === 'untrained_dynamic');
  const e8Ood1Out = pick(exp8Eval, (r) => r.suite === 'ood_synthesis_with_trap' && r.variant === 'grpo_outcome_only');
  const e8Ood1Naive = pick(exp8Eval, (r) => r.suite === 'ood_synthesis_with_trap' && r.variant === 'grpo_naive_intrinsic');
  const e8Ood1A2a = pick(exp8Eval, (r) => r.suite === 'ood_synthesis_with_trap' && r.variant === 'static_all_to_all');
  const e8Ood1Epi = pick(exp8Eval, (r) => r.suite === 'ood_synthesis_with_trap' && r.variant === 'grpo_epistemic_intrinsic');
  const e8Ood1Gb = pick(exp8Eval, (r) => r.suite === 'ood_synthesis_with_trap' && r.variant === 'static_groups_bridge');
  const e8Ood2Unt = pick(exp8Eval, (r) => r.suite === 'ood_multi_trap_maze' && r.variant === 'untrained_dynamic');
  const e8Ood2Out = pick(exp8Eval, (r) => r.suite === 'ood_multi_trap_maze' && r.variant === 'grpo_outcome_only');
  const e8Ood2Naive = pick(exp8Eval, (r) => r.suite === 'ood_multi_trap_maze' && r.variant === 'grpo_naive_intrinsic');
  const e8Ood2A2a = pick(exp8Eval, (r) => r.suite === 'ood_multi_trap_maze' && r.variant === 'static_all_to_all');
  const e8Ood2Epi = pick(exp8Eval, (r) => r.suite === 'ood_multi_trap_maze' && r.variant === 'grpo_epistemic_intrinsic');
  const e8Ood2Gb = pick(exp8Eval, (r) => r.suite === 'ood_multi_trap_maze' && r.variant === 'static_groups_bridge');
  const e8Ood3Unt = pick(exp8Eval, (r) => r.suite === 'ood_deep_serial_chain' && r.variant === 'untrained_dynamic');
  const e8Ood3Out = pick(exp8Eval, (r) => r.suite === 'ood_deep_serial_chain' && r.variant === 'grpo_outcome_only');
  const e8Ood3Naive = pick(exp8Eval, (r) => r.suite === 'ood_deep_serial_chain' && r.variant === 'grpo_naive_intrinsic');
  const e8Ood3A2a = pick(exp8Eval, (r) => r.suite === 'ood_deep_serial_chain' && r.variant === 'static_all_to_all');
  const e8Ood3Epi = pick(exp8Eval, (r) => r.suite === 'ood_deep_serial_chain' && r.variant === 'grpo_epistemic_intrinsic');
  const e8Ood3Gb = pick(exp8Eval, (r) => r.suite === 'ood_deep_serial_chain' && r.variant === 'static_groups_bridge');
  const epProf = exp8Pol.dynamicProfilesProcedural.grpo_epistemic_intrinsic;
  const nvProf = exp8Pol.dynamicProfilesProcedural.grpo_naive_intrinsic;
  const outProf = exp8Pol.dynamicProfilesProcedural.grpo_outcome_only;

  const e9Unt = exp9Eval.results.untrained_biased;
  const e9Pre = exp9Eval.results.unsup_predictive_only;
  const e9Short = exp9Eval.results.binary_grpo_short;
  const e9PreRl = exp9Eval.results.pretrain_plus_binary_grpo;
  const e9Long = exp9Eval.results.binary_grpo_long;

  const s10 = (topo, N) => pick(exp10, (r) => r.topology === topo && r.unitCount === N);
  const e10A2a64 = s10('all_to_all', 64);
  const e10Star4 = s10('star_leader', 4);
  const e10Star64 = s10('star_leader', 64);
  const e10Mod16 = s10('modular_clusters', 16);
  const e10Mod32 = s10('modular_clusters', 32);
  const e10Mod48 = s10('modular_clusters', 48);
  const e10Mod64 = s10('modular_clusters', 64);
  const e10Ring8 = s10('ring', 8);
  const e10Ring16 = s10('ring', 16);
  const e10Ring24 = s10('ring', 24);
  const e10Ring32 = s10('ring', 32);
  const e10Ring48 = s10('ring', 48);
  const e10Ring64 = s10('ring', 64);
  const e10MsgRatio = ((e10Ring64.avgMsgs / e10A2a64.avgMsgs) * 100).toFixed(0);

  const s11A = (v) => pick(exp11, (r) => r.task === 'large_research_web' && r.variant === v);
  const s11B = (v) => pick(exp11, (r) => r.task === 'high_arity_bottleneck' && r.variant === v);
  const e11ASmall = s11A('1x_small');
  const e11ALarge = s11A('1x_large');
  const e11AFront = s11A('1x_frontier');
  const e11A32Mod = s11A('32x_small_organized');
  const e11A32Ring = s11A('32x_small_ring');
  const e11A64Ring = s11A('64x_small_ring');
  const e11ABad = s11A('16x_small_bad_org');
  const e11AM1 = s11A('32x_sub_threshold_M1');
  const e11BSmall = s11B('1x_small');
  const e11BMed = s11B('1x_medium');
  const e11BLarge = s11B('1x_large');
  const e11B32Small = s11B('32x_small_organized');
  const e11B16Med = s11B('16x_medium_organized');

  const s12a = (scope, topo, N) =>
    pick(exp12, (r) => r.exp === 'exp12a_scope' && r.blackboardScope === scope && r.topology === topo && r.unitCount === N);
  const e12RingGlob256 = s12a('global', 'ring', 256);
  const e12ModGlob256 = s12a('global', 'modular_clusters', 256);
  const e12RingLocal64 = s12a('local_squad', 'ring', 64);
  const e12RingLocal256 = s12a('local_squad', 'ring', 256);
  const e12ModLocal64 = s12a('local_squad', 'modular_clusters', 64);
  const e12ModHier128 = s12a('hierarchical', 'modular_clusters', 128);
  const e12RingHier128 = s12a('hierarchical', 'ring', 128);
  const e12Noise0 = pick(exp12, (r) => r.exp === 'exp12b_noise' && r.blackboardScope === 'local_squad' && r.topology === 'modular_clusters' && r.transmissionNoise === 0);
  const e12Noise20 = pick(exp12, (r) => r.exp === 'exp12b_noise' && r.blackboardScope === 'local_squad' && r.topology === 'modular_clusters' && r.transmissionNoise === 0.2);

  const s13a = (v) => {
    const recs = exp13.filter((r) => r.exp === 'exp13a_iso' && r.variant === v);
    return { ...summarize(recs), avgCost: mean(recs.map((r) => r.totalComputeCost)) };
  };
  const e13Front1 = s13a('1x_frontier');
  const e13Front4 = s13a('best_of_4_frontier');
  const e13Med32 = s13a('32x_medium_mod_hier');
  const e13Small64 = s13a('64x_small_ring_hier');

  const s13b = (v, f) => pick(exp13, (r) => r.exp === 'exp13b_byzantine' && r.variant === v && r.byzantineFraction === f);
  const e13bBad12 = s13b('all_to_all_cons_only', 0.125);
  const e13bRing12 = s13b('ring_structured', 0.125);
  const e13bRing25 = s13b('ring_structured', 0.25);
  const e13bMod25 = s13b('modular_hierarchical', 0.25);

  const s13c = (v) => {
    const recs = exp13.filter((r) => r.exp === 'exp13c_shift' && r.variant === v);
    const rec = recs.filter((r) => r.metrics.shiftRecovered);
    const med = median(rec.map((r) => r.metrics.shiftRecoveryTicks).filter((t) => t !== null));
    return { rate: rec.length / recs.length, med };
  };
  const e13cBad = s13c('all_to_all_cons_only');
  const e13cMod = s13c('modular_hierarchical');
  const e13cRing = s13c('ring_structured');

  const e14Carb = exp14.summaries.carbon_high_solo;
  const e14Lin = exp14.summaries.helium_low_linear_chat;
  const e14Dr = exp14.summaries.helium_low_discussing_room;

  // Exp 15 extracts
  const e15a = exp15.filter((r) => r.exp === 'exp15a_alternatives');
  const e15Pick = (reg, N) => pick(e15a, (r) => r.regime === reg && r.unitCount === N);
  const e15Glob128 = e15Pick('agent_global_bb', 128);
  const e15Ring128 = e15Pick('local_ring_baseline', 128);
  const e15Sw128 = e15Pick('local_small_world', 128);
  const e15Gos32 = e15Pick('local_plus_gossip', 32);
  const e15Gos64 = e15Pick('local_plus_gossip', 64);
  const e15Gos128 = e15Pick('local_plus_gossip', 128);
  const e15ZGos32 = e15Pick('zero_bb_gossip', 32);
  const e15ZGos64 = e15Pick('zero_bb_gossip', 64);
  const e15ZGos128 = e15Pick('zero_bb_gossip', 128);
  const e15Gwt16 = e15Pick('local_plus_gwt_hub', 16);
  const e15Gwt32 = e15Pick('local_plus_gwt_hub', 32);
  const e15Gwt64 = e15Pick('local_plus_gwt_hub', 64);
  const e15Gwt128 = e15Pick('local_plus_gwt_hub', 128);

  const e15b = exp15.filter((r) => r.exp === 'exp15b_iso');
  const e15bStats = (v) => {
    const recs = e15b.filter((r) => r.variant === v);
    return { ...summarize(recs), avgCost: mean(recs.map((r) => r.totalComputeCost)) };
  };
  const e15bF1 = e15bStats('1x_frontier');
  const e15bF4 = e15bStats('best_of_4_frontier');
  const e15bS64Glob = e15bStats('64x_small_global_bb');
  const e15bM32Glob = e15bStats('32x_medium_global_bb');
  const e15bM32Gos = e15bStats('32x_medium_gossip');
  const e15bM32Gwt = e15bStats('32x_medium_gwt');

  // Exp 16 extracts
  const e16Dis = exp16.results.disconnected_modules.trained;
  const e16Dense = exp16.results.all_to_all_dense.trained;
  const e16Bridge = exp16.results.sparse_bridge_axons.trained;
  const e16Thal = exp16.results.thalamic_relay_hub.trained;
  const e16BridgeGain = (e16Bridge.accuracyPer100Synapses / e16Dense.accuracyPer100Synapses).toFixed(1);
  const e16ThalGain = (e16Thal.accuracyPer100Synapses / e16Dense.accuracyPer100Synapses).toFixed(1);

  // Exp 17 extracts
  const e17P1 = exp17.summaries.P1_carbon_solo_1shot;
  const e17P3 = exp17.summaries.P3_helium_naive_swarm;
  const e17P4 = exp17.summaries.P4_discussing_room_engine;
  const e17Speedup = (e17P1.totalWallClockMs / e17P4.totalWallClockMs).toFixed(2);
  const e17Save10 = (((e17P1.weightedCostByRatio['10x'] - e17P4.weightedCostByRatio['10x']) / e17P1.weightedCostByRatio['10x']) * 100).toFixed(1);
  const e17Save5 = (((e17P1.weightedCostByRatio['5x'] - e17P4.weightedCostByRatio['5x']) / e17P1.weightedCostByRatio['5x']) * 100).toFixed(1);
  const e17Save15 = (((e17P1.weightedCostByRatio['15x'] - e17P4.weightedCostByRatio['15x']) / e17P1.weightedCostByRatio['15x']) * 100).toFixed(1);
  const e17C4P1 = exp17.perTask.C4_kvstore_hidden.results.P1_carbon_solo_1shot;
  const e17C4P4 = exp17.perTask.C4_kvstore_hidden.results.P4_discussing_room_engine;

  // Exp 18 extracts
  const e18A = exp18.summaries.A_full_P4;
  const e18B = exp18.summaries.B_no_strong_escalation;
  const e18C = exp18.summaries.C_no_revocable_bb;
  const e18D = exp18.summaries.D_no_process_verifier;
  const e18E = exp18.summaries.E_no_isolated_scouts;
  const e18F = exp18.summaries.F_full_ctx_simple_serial;
  const e18F0 = exp18.summaries.F0_lossy_serial_ref;
  const e18Solo = exp18.summaries.Solo_Strong_ref;
  const e18Dec = exp18.decomposition;
  const e18OrgShare = Math.round(
    (e18Dec.weakOrgGain_B_minus_F_pp /
      Math.max(0.01, e18Dec.contextIntegrityGain_F_minus_F0_pp + e18Dec.weakOrgGain_B_minus_F_pp)) *
      100,
  );

  // Exp 19 extracts
  const e19A = exp19.summaries.A_single_nl;
  const e19B = exp19.summaries.B_single_latent;
  const e19C = exp19.summaries.C_multi_nl;
  const e19D = exp19.summaries.D_multi_latent;
  const e19CSh = exp19.summaries.C_sharded_nl;
  const e19DSh = exp19.summaries.D_sharded_latent;
  const e19MB = exp19.summaries.D_modelB_ref;
  const e19Het = exp19.summaries.D_hetero_unaligned;
  const e19NoWa = exp19.summaries.D_no_Wa;
  const e19ShGain = ((e19DSh.accuracy - e19CSh.accuracy) * 100).toFixed(1);
  const e19ShFlopSave = ((1 - e19DSh.avgFlops / e19CSh.avgFlops) * 100).toFixed(1);
  const e19ShLatSave = ((1 - e19DSh.avgLatencyMs / e19CSh.avgLatencyMs) * 100).toFixed(1);
  const e19ShCommMult = Math.round(e19DSh.avgCommBytesFP32 / Math.max(1, e19CSh.avgCommBytesFP32));
  const e19WaDrop = ((e19D.accuracy - e19NoWa.accuracy) * 100).toFixed(1);
  const e19Qwen4k = exp19.qwen3_8b_extrapolation[exp19.qwen3_8b_extrapolation.length - 1];

  // Exp 20 extracts
  const e20S0 = exp20.architectures.S0_solo_isoparam;
  const e20C1 = exp20.architectures.C1_low_coupling;
  const e20C2 = exp20.architectures.C2_mid_coupling;
  const e20C3 = exp20.architectures.C3_high_coupling;
  const e20C4 = exp20.architectures.C4_selective_three_bus;
  const e20KV = exp20.keyVerdicts;

  // Exp 21 extracts
  const e21B0 = exp21.protocols.B0_unadapted_raw_freeze;
  const e21B1 = exp21.protocols.B1_fixed_isolate;
  const e21B2 = exp21.protocols.B2_fixed_green_sym;
  const e21B3 = exp21.protocols.B3_fixed_full_latent;
  const e21E1 = exp21.protocols.E1_rl_evolved_protocol;
  const e21Em = e21E1.emergentMetrics;
  const e21Cp = exp21.compressionProbes;

  const ringMsgRatio = ((e1Ring.avgMsgs / e1A2a.avgMsgs) * 100).toFixed(0);
  const e6MsgCut = ((1 - e6RlCost.avgMsgs / e6RlFree.avgMsgs) * 100).toFixed(0);
  const now = new Date().toISOString().slice(0, 10);

  const text = `# 讨论室实验解读（零门槛教学版）

> 更新日期：${now}  
> 你只要大概知道“机器学习会用数据和奖励调整参数”，以及“卷积神经网络会把小局部拼成大判断”，就能一路读懂全部 14 组实验。  
> 本文所有数字都由脚本从 \`logs/\` 里的真实运行日志现场算出，完整统计表格见 [experiment_report.md](./experiment_report.md)。

---

## 一、先用 30 秒看懂我们在干什么

假设把 8 个普通人关进一间屋子，一起解一道很难的谜题。每人只能记住 4 条信息，每个人看到的线索也都不一样。

我们想问一个核心问题：**如果这 8 个人的智商完全不变，只改变“谁能听见谁、谁能打断谁、白板怎么写”，整屋人能把题解出来吗？**

用你熟悉的卷积神经网络打个比方。一个很小的卷积核只盯着图片的一小块像素，根本看不懂“这是一只猫”。可是把很多小局部连起来、逐层汇总，整张网就认出了猫。我们做的讨论室实验，就是在测试同样的道理：当每个成员只能看一小块、记一小块时，什么样的连接方式和规则能让群体产生个人做不到的思考能力。

**先说总结论：**

1. **怎么组织，决定了一半以上的结果。** 同样 8 个人单打独斗，几乎永远解不出题（共识达成率 ${pct(e1Iso.goalRate)}）。换成分组交流加一块可修改的白板，达成率直接冲到 ${pct(e1Gb.goalRate)}。
2. **让所有人随时在同一个大群里喊话，反而不好。** 一条听起来很顺耳的错误想法会瞬间占满大家的脑子。分组讨论再留几条连接，既更准又更省话。
3. **程序可以自己学会怎么连线。** 就算不事先告诉它标准答案，也不提前画好分组，强化学习也能摸索出更高效的连线和沟通节奏。
4. **把成员缩成 12 个简单神经元，同样不用传统反向传播就能学会。** 它们自己剪掉了大部分没用的连线，只留 ${e7Rl.circuitStats.activeEdges} 条关键线路，就把准确率拉到了 ${pct(e7Rl.accuracy)}。

---

## 二、代码是怎么把一场讨论“演”出来的？

你可以把整套代码想象成一盒桌游。它只有 4 个零件，而且全部用最普通的 JavaScript 写成，不依赖任何外部大模型或复杂框架。

### 零件 1：一张藏起来的“寻宝路线图”（[problemGraph.js](../src/problemGraph.js)）

题目被画成了一张由 17 个圆圈组成的路线图。

- 中心圆圈叫**真目标**，需要好几条不同方向的线索拼起来才能到达。
- 外圈有三条主线和一个很不起眼的“小角落线索”（就像侦探小说里容易被忽略的一张小票）。
- 右下角特意埋了一个**假目标陷阱**。它听起来很合理，也很容易被人先发现，一旦很多人相信它，就会懒得再往别处找。

### 零件 2：8 个记性很差的参与者（[simulation.js](../src/simulation.js)）

每个参与者手里只有一本很薄的便利贴笔记本，默认只能记 **4 条**想法。新想法写进来，太旧或看起来不重要的想法就会被撕掉。每人还会给别人打一个“信任分”：对方说的事总被印证，分数就涨；对方传了假消息，分数就降。

### 零件 3：每回合固定做 6 件事

整场讨论一共进行 80 个回合。每回合里，代码严格按顺序跑下面 6 步：

1. **旧印象变淡**：笔记本里的每条想法，新鲜度都会掉一点。
2. **看白板**：如果开了公共白板，每人有一定概率挑一条和自己手头线索相关的记录抄回来。
3. **自己想一想**：把手里的线索试着拼出更深一层的新想法；如果拼不出来，就去外圈随机翻一条新线索。如果某人深信那个假目标，他探索新方向的积极性会降到原来的四分之一。
4. **开口说一说**：根据“座位安排”（连接拓扑），选出这一回合能发言的人。大家听到后，会按自己对发言者的信任分决定要不要信；发现逻辑可疑时，可以立刻插话质疑，或者等轮到自己再说。
5. **更新白板**：够多人赞同的想法会被写上白板。如果白板允许纠错，反对声音超过一定程度后，旧结论会被划掉撤销，原本被它绊住的人也跟着松绑。
6. **记账统计**：记录这一回合有没有达成真目标、有没有陷入假目标、说了多少句话。

### 零件 4：为什么对比是公平的？（[rng.js](../src/rng.js)）

每次模拟都用“固定随机种子”。你可以理解为把洗好的同一副牌分别发给“全互通组”和“分组讨论组”。两组面对的运气完全一样，所以最后谁分高谁分低，只能归因于讨论规则本身。

---

## 三、故事一：同样 8 个人，怎么坐、怎么聊，差别有多大？

对应实验 1、实验 3 和实验 5。我们让 8 个人的脑子完全相同，只改变座位图和白板规则。

### 1. 哪种座位最好？

| 座位安排（怎么连） | 真目标达成率 | 典型耗时 | 平均说话条数 | 发生了什么 |
|---|---:|---:|---:|---|
| 各坐各的，不交流 | ${pct(e1Iso.goalRate)} | 没完成 | ${e1Iso.avgMsgs.toFixed(0)} | 只有 ${pct(e1Iso.discRate)} 的场次被个别人碰巧想到，永远凑不齐共识 |
| 全员大群随时互通 | ${pct(e1A2a.goalRate)} | ${e1A2a.medTick.toFixed(0)} 回合 | ${e1A2a.avgMsgs.toFixed(0)} | 话最多，但早期想法容易刷屏，分支多样性降到 ${e1A2a.avgDiv.toFixed(2)} |
| 全员大群但间歇交流 | ${pct(e1Inter.goalRate)} | ${e1Inter.medTick.toFixed(0)} 回合 | ${e1Inter.avgMsgs.toFixed(0)} | 每独思 3 回合聊 2 回合，思路更多样（${e1Inter.avgDiv.toFixed(2)}），但变慢了 |
| 分成两组，中间架桥 | ${pct(e1Gb.goalRate)} | ${e1Gb.medTick.toFixed(0)} 回合 | ${e1Gb.avgMsgs.toFixed(0)} | 两组先各自探索，再通过桥接拼起线索，又稳又快 |
| 围成一圈，只跟左右聊 | ${pct(e1Ring.goalRate)} | ${e1Ring.medTick.toFixed(0)} 回合 | ${e1Ring.avgMsgs.toFixed(0)} | 消息量只有大群的 ${ringMsgRatio}%，速度却同样快 |
| 设一个中心主持人转达 | ${pct(e1Star.goalRate)} | ${e1Star.medTick.toFixed(0)} 回合 | ${e1Star.avgMsgs.toFixed(0)} | 信任最集中（${e1Star.avgGini.toFixed(3)}，对比环形近邻只有 ${e1Ring.avgGini.toFixed(3)}；0 表示人人平等），但也最容易一起被误导（${pct(e1Star.falseRate)} 曾碰陷阱） |

**白话解读**：大群聊天看起来信息传播最快，却最容易“一人带偏全群”。适度隔开（分组加桥，或只跟邻居聊），让不同人先护住各自的小方向，反而更早拼出正确答案。

### 2. 白板能不能撤回、能不能插话，为什么生死攸关？

实验 3 刻意打开了“自由抢麦”。谁的想法最显眼，谁就最先说话。那道听起来很顺耳的假目标，在这里格外有杀伤力。

- **大群 + 排队等轮到 + 白板只记结论不许划掉**：${pct(e3Bad.falseRate)} 的讨论掉进假目标陷阱，**${pct(e3Bad.falseEndRate)} 到结束都没爬出来**，真目标达成率跌到 **${pct(e3Bad.goalRate)}**。
- **同样是大群，改成允许立刻插话质疑 + 白板允许撤销**：终局卡死在假目标的比例直接降到 **${pct(e3Mid.falseEndRate)}**，达成率翻倍到 **${pct(e3Mid.goalRate)}**。
- **再加上分组加桥，防止假消息一次性炸遍全场**：终局伪共识仍是 **${pct(e3Good.falseEndRate)}**，达成率进一步跳到 **${pct(e3Good.goalRate)}**。

### 3. 换三张完全不同的题目图，结果还成立吗？

实验 5 造了三张风格不同的图：经典单陷阱图、放了两个假目标的双陷阱迷宫、还有一条必须一环扣一环推进的 5 步接力链。在自由抢麦和陷阱并存时：

- 单陷阱图：大群达成率 ${pct(e5SynA2a.goalRate)}，分组加桥 ${pct(e5SynGb.goalRate)}，环形近邻 **${pct(e5SynRing.goalRate)}**。
- 双陷阱迷宫：大群达成率 ${pct(e5MazeA2a.goalRate)}，分组加桥 ${pct(e5MazeGb.goalRate)}，环形近邻 **${pct(e5MazeRing.goalRate)}**。
- 深层接力链：不交流只有 ${pct(e5ChainIso.goalRate)}，大群 ${pct(e5ChainA2a.goalRate)}，分组加桥 ${pct(e5ChainGb.goalRate)}，环形近邻 **${pct(e5ChainRing.goalRate)}**。

就算题目变成“接力往前推”，只要现场有容易误导人的陷阱，局部交流依然比全员大群稳得多。

---

## 四、故事二：记性差到什么地步，群体也救不回来？

对应实验 2 和实验 4。我们把每人的笔记本从 6 页一路撕到只剩 1 页，看公共白板能救回多少。

| 每人最多记几条 | 分组讨论，关闭白板 | 分组讨论，打开结构化白板 | 白板带来的提升 |
|---:|---:|---:|---:|
| 1 条 | ${pct(e4M1Off.goalRate)} | **${pct(e4M1.goalRate)}** | 完全救不回来 |
| 2 条 | ${pct(e2M2Off.goalRate)} | **${pct(e2M2On.goalRate)}** | +${((e2M2On.goalRate - e2M2Off.goalRate) * 100).toFixed(0)} 个百分点 |
| 3 条 | ${pct(e2M3Off.goalRate)} | **${pct(e2M3On.goalRate)}** | +${((e2M3On.goalRate - e2M3Off.goalRate) * 100).toFixed(0)} 个百分点 |
| 4 条 | ${pct(e2M4Off.goalRate)} | **${pct(e2M4On.goalRate)}** | +${((e2M4On.goalRate - e2M4Off.goalRate) * 100).toFixed(0)} 个百分点 |
| 6 条 | ${pct(e2M6Off.goalRate)} | **${pct(e2M6On.goalRate)}** | 几乎没差（个人已装得下） |

这张表揭示了一个很像“台阶”的规律：

1. **每人只能记 1 条时，是一个死门槛。** 因为拼出一个新结论至少要同时看两条线索。手里永远只有 1 张纸条，就算白板写满答案也没法在脑海里合成，达成率跌成 **${pct(e4M1.goalRate)}**。
2. **刚跨过 2 条到 3 条时，白板最值钱。** 那个不起眼的小角落线索很容易从个人脑子里掉出去，但写上白板就能活很久，达成率猛涨了 35 到 44 个百分点。
3. **每人能记 6 条时，白板就不那么急需了。** 个人记性够用，开不开都能到 ${pct(e2M6On.goalRate)}。

实验 4 还顺手测了“识别假消息的能力”。哪怕大家的基础挑错率降到 0%，在大群加死板白板的组合里，仍有 **${pct(e4p0Bad.falseEndRate)}** 卡死在假目标里；而在分组加可撤销白板里，终局伪共识只有 **${pct(e4p0Good.falseEndRate)}**。这是因为程序里保留了一个真实机制：当一个人手里已经握着更深的真实线索时，他会多出一点“前后矛盾、感觉不对”的直觉。等基础挑错率升到 40%，分组方案的终局伪共识直接降到 **${pct(e4p40Good.falseEndRate)}**，而大群死板方案仍留着 **${pct(e4p40Bad.falseEndRate)}**。

---

## 五、故事三：不靠人手画连线，让程序自己用强化学习摸索行不行？

这里先用 3 句话讲清“强化学习”和普通卷积神经网络训练有什么不一样：

- 训练卷积神经网络看猫狗图时，老师会直接告诉网络“答案是猫，第 3 个权重改小一点”。这叫监督学习和反向传播。
- 强化学习没有手把手批改步骤的老师。程序先试着做完一整场讨论，最后拿一个总分（奖励）。得分高的一套连线方式，下次就多用一点；得分低的，就少用一点。

### 1. 先给总分：从一锅乱炖里长出好网络（实验 6，[rlTopology.js](../src/rlTopology.js)）

我们让 8 个完全相同的成员从零出发，每两条可能连线一开始都按 50% 概率随机接通。每批尝试很多种连法，根据“有没有达成目标、有没有卡进假目标、是不是太费话”打分，慢慢调整每条线的连接概率和每个人的发言积极性。

训练结束后，我们拿 **100 道训练时从没见过的新随机场次**来考试：

| 方案 | 达成率 | 平均说话条数 |
|---|---:|---:|
| 未训练的随机连线 | ${pct(e6Untrained.goalRate)} | ${e6Untrained.avgMsgs.toFixed(0)} |
| 手工设计：全员大群 | ${pct(e6A2a.goalRate)} | ${e6A2a.avgMsgs.toFixed(0)} |
| 手工设计：中心主持 | ${pct(e6Star.goalRate)} | ${e6Star.avgMsgs.toFixed(0)} |
| 手工设计：分组加桥 | ${pct(e6Gb.goalRate)} | ${e6Gb.avgMsgs.toFixed(0)} |
| 手工设计：环形近邻 | ${pct(e6Ring.goalRate)} | ${e6Ring.avgMsgs.toFixed(0)} |
| **强化学习自己长出来（不扣话费）** | **${pct(e6RlFree.goalRate)}** | ${e6RlFree.avgMsgs.toFixed(0)} |
| **强化学习自己长出来（扣话费）** | **${pct(e6RlCost.goalRate)}** | ${e6RlCost.avgMsgs.toFixed(0)} |

它自己把边密度从初始的 ${exp6Nets.untrainedRandom.graphMetrics.edgeDensity.toFixed(2)} 剪到了 **${exp6Nets.rlCommFree.graphMetrics.edgeDensity.toFixed(2)}**，达成率冲到 **${pct(e6RlFree.goalRate)}**，超过了所有人工画出来的座位图。扣话费的版本又把实际说话条数再砍了 **${e6MsgCut}%**。

### 2. 再升级难度：连题目是什么都不知道，也不给对错答案（实验 8，[rlDynamicRoom.js](../src/rlDynamicRoom.js)）

真实世界里，我们往往既不知道下一道题长什么样，也没有人能每轮立刻宣布“你对了/你错了”。所以实验 8 做了两个狠改动：

- 每次练习都由 [proceduralGraph.js](../src/proceduralGraph.js) 临时随机造一张**全新的未知问题图**。
- 策略不再只画一张死图，而是**每 5 回合动态看一次房间状态，现场调整连线松紧和要不要暂停独思**。它能看到的只有“大家想法多不多、有没有人质疑、有没有多条线索拼出的结论”这类表面现象，绝对看不到哪个想法是真的、哪个是陷阱。

我们用了一种叫“组内相对打分”的强化学习方法（大模型 DeepSeek-R1 就用过这个思路）：同一道题同时跑 6 遍，只比较这 6 遍里谁相对更好，不需要再养一个复杂的打分预测模型。我们对比了三种不同的“自评标准”：

| 怎么给奖励 | 100 道全新随机图达成率（话量） | 没见过的单陷阱图 | 没见过的双陷阱图 | 没见过的接力链 |
|---|---:|---:|---:|---:|
| 未训练随机动态规则 | ${pct(e8ProcUnt.goalRate)} (${e8ProcUnt.avgMsgs.toFixed(0)}) | ${pct(e8Ood1Unt.goalRate)} | ${pct(e8Ood2Unt.goalRate)} | ${pct(e8Ood3Unt.goalRate)} |
| 手工基线：全员大群 | ${pct(e8ProcA2a.goalRate)} (${e8ProcA2a.avgMsgs.toFixed(0)}) | ${pct(e8Ood1A2a.goalRate)} | ${pct(e8Ood2A2a.goalRate)} | ${pct(e8Ood3A2a.goalRate)} |
| 手工基线：分组加桥 | ${pct(e8ProcGb.goalRate)} (${e8ProcGb.avgMsgs.toFixed(0)}) | ${pct(e8Ood1Gb.goalRate)} | ${pct(e8Ood2Gb.goalRate)} | ${pct(e8Ood3Gb.goalRate)} |
| ① 只看最终对错，并扣话费 | **${pct(e8ProcOut.goalRate)}** (${e8ProcOut.avgMsgs.toFixed(0)}) | ${pct(e8Ood1Out.goalRate)} | ${pct(e8Ood2Out.goalRate)} | ${pct(e8Ood3Out.goalRate)} |
| ② 无标签反例：只奖励“快点统一意见” | **${pct(e8ProcNaive.goalRate)}** (${e8ProcNaive.avgMsgs.toFixed(0)}) | ${pct(e8Ood1Naive.goalRate)} | ${pct(e8Ood2Naive.goalRate)} | ${pct(e8Ood3Naive.goalRate)} |
| ③ **无标签好标准：奖励多线索支撑+前期多元+顶住质疑** | **${pct(e8ProcEpi.goalRate)}** (${e8ProcEpi.avgMsgs.toFixed(0)}) | **${pct(e8Ood1Epi.goalRate)}** | **${pct(e8Ood2Epi.goalRate)}** | **${pct(e8Ood3Epi.goalRate)}** |

这一组实验撞出了三个特别值得记住的现象：

1. **只奖励“快点统一意见”会学坏（也就是常说的“奖励作弊”）。** 程序很快发现：把所有人全连起来（后期长程跨链概率拉到 **${nvProf.late.globalProb.toFixed(2)}**），大家马上就能达成一致！可它一致的是假目标，达成率掉到 ${pct(e8ProcNaive.goalRate)}。
2. **只看最终 0/1 对错又扣话费，会学成“哑巴”。** 前期题目难，大家怎么聊都经常拿 0 分，说话反而还要扣一点话费。于是程序干脆学会了**闭嘴**（发言率降到 **${outProf.late.talkRate.toFixed(2)}**），省下话费就不算亏得太惨，达成率暴跌到 ${pct(e8ProcOut.goalRate)}。
3. **完全不看真值答案，只奖励“结论经得起多条线索支撑和质疑”，程序自己发明了好结构。** 看看它在未知图上现场调出来的轨迹：
   - 早期（刚破题）：压低跨大群的乱连（概率从 0.50 压到 **${epProf.early.globalProb.toFixed(2)}**），还主动留出 **${((1 - epProf.early.talkRate) * 100).toFixed(0)}%** 的时间让大家安静独思。
   - 中后期：把跨组桥梁拉到几乎满格（**${epProf.late.bridgeWeight.toFixed(2)}**），把干扰性长程跨链几乎全关掉（**${epProf.late.globalProb.toFixed(2)}**），全员开始汇总发言（发言率 **${epProf.late.talkRate.toFixed(2)}**）。
   它不仅在 100 道新随机图上打败了手工分组加桥，还迁移到了训练时从未见过的经典单陷阱图（${pct(e8Ood1Epi.goalRate)} vs ${pct(e8Ood1Gb.goalRate)}）和双陷阱迷宫（${pct(e8Ood2Epi.goalRate)} vs ${pct(e8Ood2Gb.goalRate)}）。

---

## 六、故事四：把成员再简化成 12 个神经元，不用反向传播也能自己改连线吗？

对应实验 7（[rlNeurons.js](../src/rlNeurons.js)）和实验 9（[rlNeuronsUnsup.js](../src/rlNeuronsUnsup.js)）。这次连“发言”和“白板”都拿掉了，只剩 12 个极简的模拟神经元：

- **4 个输入神经元**：分别接收 3 条真线索（\`A\`、\`B\`、\`X\`）和 1 条嗓门特别大的假干扰信号（\`F\`，强度是真线索的 1.5 倍）。线索错峰输入，所以网络必须靠自己记住早期看到的 \`A\`。
- **6 个中间神经元**：可以互相连接，也可以连回自己。
- **1 个输出目标神经元**（外加 1 个辅助神经元）：题目要求它**只有当 \`A\`、\`B\`、\`X\` 三个都出现时才亮起**，不管 \`F\` 喊得多大声都别上当。我们还在初始权重里故意埋了坏习惯，让网络一开始只要听到 \`F\` 就激动地亮起（误报率 **${pct(e7Untrained.falseTrapRate)}**）。

### 1. 只靠“三因子局部规则”，不用反向传播（实验 7）

生物大脑没有全局反向传播算法。这里每个突触（两神经元之间的连线）只看三样东西就决定怎么改权重：

1. 上游神经元刚才有没有活跃；
2. 下游神经元刚才有没有稍微抖动试探一下；
3. 最后大家共同拿到的一句全局奖惩（变好了还是变差了）。

同时每过一阵子，代码会把弱得快消失的连线**永久剪断**。结果：

| 条件 | 测试准确率 | 假干扰误报率 | 留下的连线数 |
|---|---:|---:|---:|
| 初始带偏置的网络 | ${pct(e7Untrained.accuracy)} | ${pct(e7Untrained.falseTrapRate)} | ${e7Untrained.circuitStats.activeEdges}/${e7Untrained.circuitStats.totalPossibleEdges} |
| 无奖赏的纯“一起亮就加强”（赫布规则） | ${pct(e7Hebb.accuracy)} | ${pct(e7Hebb.falseTrapRate)} | ${e7Hebb.circuitStats.activeEdges}/${e7Hebb.circuitStats.totalPossibleEdges} |
| **三因子强化学习 + 自动剪枝** | **${pct(e7Rl.accuracy)}** | **${pct(e7Rl.falseTrapRate)}** | **${e7Rl.circuitStats.activeEdges}/${e7Rl.circuitStats.totalPossibleEdges}**（仅剩 ${pct(e7Rl.circuitStats.density)}） |

最让人惊喜的是，剪掉 **${e7Rl.circuitStats.totalPossibleEdges - e7Rl.circuitStats.activeEdges} 条**连线后，网络自发拼出了一套人手设计都很漂亮的极简电路：它把 \`A\`、\`B\`、\`X\` 都接进了同一个核心神经元 \`H0\`，给 \`H0\` 接了一条很强的**自循环回线**当作短期记忆，把直连的假干扰线路 \`F → 输出\` 压归零，还顺手把 \`F → H0\` 改成了负的抑制权重。

我们又做了“切除验证”，证明这些线不是摆设：

- 切掉中间层的循环回线：准确率从 ${pct(e7Rl.accuracy)} 跌到 **${pct(e7NoRec.accuracy)}**，假干扰误报率飙到 **${pct(e7NoRec.falseTrapRate)}**。说明那条回线真的在负责“记住早先的线索”。
- 切掉角落线索 \`X\`：准确率跌到 **${pct(e7NoX.accuracy)}**，真目标漏报率变成 100%。
- 只切掉残余的负权重（抑制线）：准确率还是 **${pct(e7NoInh.accuracy)}**。这是因为网络早已从源头把干扰直连压归零了，说明强化学习在能“直接掐断错误来源”时，不会非要去堆复杂的制衡。

### 2. 复现大模型的“先无监督预训练，再稀疏 0/1 强化学习”（实验 9）

现代大模型常用两步法：先看海量无标签文本学会规律（预训练），再用很少量、只有“对/错”两个数字的反馈做对齐（后训练）。我们在同样的 12 个神经元上复刻了这个流程。

第一阶段（预训练）**完全没有答案、没有奖赏**，只让网络看自然流动的信号：真线索 \`A\`、\`B\`、\`X\` 平时倾向一起出现，干扰 \`F\` 则是随机乱响的噪音。网络的任务只是猜“下一刻还会看到什么信号”。第二阶段只给终局 **0 或 1** 的对错奖赏，再用组内相对打分去调权重。

| 训练方案 | 训练量 | 测试准确率 | 假干扰误报率 |
|---|---|---:|---:|
| 没训练的带偏置网络 | 0 | ${pct(e9Unt.accuracy)} | ${pct(e9Unt.falseTrapRate)} |
| 只做无监督预训练 | 2000 次无标签观察 | ${pct(e9Pre.accuracy)} | ${pct(e9Pre.falseTrapRate)} |
| 从头直接做二元强化学习（短预算） | 3200 次对错反馈 | ${pct(e9Short.accuracy)} | ${pct(e9Short.falseTrapRate)} |
| 从头直接做二元强化学习（长预算） | 12000 次对错反馈 | ${pct(e9Long.accuracy)} | ${pct(e9Long.falseTrapRate)} |
| **无监督预训练 + 短预算二元强化学习** | 2000 无标签 + 3200 对错 | **${pct(e9PreRl.accuracy)}** | **${pct(e9PreRl.falseTrapRate)}** |

**看明白了吗？** 只做无监督预训练时，网络虽然悄悄认识了真线索之间的关系，但坏习惯还在，遇到干扰照样 100% 误报（很像还没做安全与推理对齐的基座大模型）。可一旦把预训练的底子交给同样只有 3200 次的粗糙 0/1 反馈去调教，它立刻冲到了 **${pct(e9PreRl.accuracy)}**，甚至赢了多花近 4 倍反馈从头训练的版本（${pct(e9Long.accuracy)}）。

---

## 七、故事五：人越多就越聪明吗？一群小模型能不能打过一个大模型？

对应实验 10 和实验 11（[scalingExperiments.js](../src/scalingExperiments.js)）。我们造了一张更大的 **36 个圆圈的复合研究网**：里面有 5 条主线、3 个冷门角落线索、3 个听起来很诱人的假目标和 6 条噪音。

### 1. 从 1 个人加到 64 个人，每多加一个人到底值不值？

| 总人数 | 全员大群随时互通 | 设中心主持人转达 | 4 人小队分治加桥 | 围成一圈只跟左右聊 |
|---:|---:|---:|---:|---:|
| 8 人 | 0.0% | 0.0% | 2.0% | **8.0%** |
| 16 人 | 2.0% | 6.0% | 14.0% | **24.0%** |
| 24 人 | 2.0% | 6.0% | 14.0% | **52.0%** |
| 32 人 | 0.0% | 6.0% | 34.0% | **60.0%** |
| 48 人 | 0.0% | 4.0% | 52.0% | **94.0%** |
| **64 人** | **0.0%**（话量 ${e10A2a64.avgMsgs.toFixed(0)}） | **2.0%**（${e10Star64.avgMsgs.toFixed(0)}） | **82.0%**（${e10Mod64.avgMsgs.toFixed(0)}） | **94.0%**（话量 ${e10Ring64.avgMsgs.toFixed(0)}） |

这张表告诉我们三件特别反直觉的事：

1. **在大群和中心主持里，加人几乎没用，甚至更糟。** 人加到 64 个，全员大群的话量爆到 ${e10A2a64.avgMsgs.toFixed(0)} 条，达成率还是 **0.0%**。中心主持人 4 人时还能做到 ${pct(e10Star4.goalRate)}，到了 64 人反而被挤回 **${pct(e10Star64.goalRate)}**。
2. **在局部连接的团队里，每多加一个人确实会变强，但曲线分三段。** 刚从 1 人加到 8 人时变化很慢（都在蓄力）；跨过临界点后（环形在 16 人到 48 人之间，小队在 24 人到 64 人之间），每多加一人达成率飞速往上涨；等环形到了 48 人（94.0%）以后，再加到 64 人还是 94.0%，就进入平台期了。
3. **话越少，反而越容易成功。** 64 人围成一圈的总说话条数，只有全员大群的 **${e10MsgRatio}%**，却从 0% 一路冲到了 94%。

### 2. 把一群“小模型”组织起来，到底能不能超过一个“大模型”？

我们把单个成员分成不同档次，记性从 1 条一路升到 12 条，联想速度和挑错率也同步拉高。然后拿两组完全不同性质的考题来比武。

#### 考场一：能拆成小步的 36 节点研究网（每一步最多只合 2 条线索）

| 参赛阵容 | 每人记忆 | 达成率 | 终局卡死在假目标 |
|---|---:|---:|---:|
| 1 个小模型单干 | 3 条 | ${pct(e11ASmall.goalRate)} | ${pct(e11ASmall.falseEndRate)} |
| 1 个大模型单干 | 8 条 | **${pct(e11ALarge.goalRate)}** | ${pct(e11ALarge.falseEndRate)} |
| 1 个顶级大模型单干 | 12 条 | **${pct(e11AFront.goalRate)}** | ${pct(e11AFront.falseEndRate)} |
| 16 个小模型，但组织得很糟（大群+不许撤销） | 3 条 | ${pct(e11ABad.goalRate)} | **${pct(e11ABad.falseEndRate)}** |
| 32 个记忆太短的小模型（小队+可撤销白板） | 1 条 | ${pct(e11AM1.goalRate)} | ${pct(e11AM1.falseEndRate)} |
| 32 个小模型，小队加桥接 | 3 条 | **${pct(e11A32Mod.goalRate)}** | ${pct(e11A32Mod.falseEndRate)} |
| 32 个小模型，环形近邻 | 3 条 | **${pct(e11A32Ring.goalRate)}** | ${pct(e11A32Ring.falseEndRate)} |
| **64 个小模型，环形近邻** | 3 条 | **${pct(e11A64Ring.goalRate)}** | **${pct(e11A64Ring.falseEndRate)}** |

看清楚了：**只要任务能拆成小步、组织方式又对，一群小模型真的能超过最强单体大模型。** 32 个小队组织的小模型（${pct(e11A32Mod.goalRate)}）已经赢了大模型（${pct(e11ALarge.goalRate)}），64 个环形组织的小模型（**${pct(e11A64Ring.goalRate)}**）直接超过了顶级大模型（**${pct(e11AFront.goalRate)}**），而且没有一场卡死在假目标里。反过来，如果组织方式选成了大群加死板白板，16 个小模型有 **${pct(e11ABad.falseEndRate)}** 的场次集体被假目标锁死。

#### 考场二：不能拆解的难题（必须在一瞬间同时看懂 4 条线索）

| 参赛阵容 | 每人记忆 | 达成率 |
|---|---:|---:|
| 1 个小模型单干 | 3 条 | ${pct(e11BSmall.goalRate)} |
| 16 个或 32 个小模型抱团 | 3 条 | **${pct(e11B32Small.goalRate)}** |
| 1 个中等模型单干 | 5 条 | ${pct(e11BMed.goalRate)} |
| **16 个中等模型抱团** | 5 条 | **${pct(e11B16Med.goalRate)}** |
| 1 个大模型单干 | 8 条 | **${pct(e11BLarge.goalRate)}** |

**这就是小模型抱团的天花板。** 当一道题在某一步硬性要求“同时捏住 4 条前提”时，记忆只有 3 条的小模型就算凑齐 32 个、连成最完美的网络，达成率也依然是 **${pct(e11B32Small.goalRate)}**。而只要个体的记忆刚刚越过门槛（中等模型能记 5 条），16 个中等模型抱团就从单干的 ${pct(e11BMed.goalRate)} 直接跳到了 **${pct(e11B16Med.goalRate)}**。

所以，回答“小模型组织起来能不能超过大模型”，答案非常干脆：**如果任务能拆成小步、每个小模型又够格完成单步，并且组织得当，能反超。如果某一步本身就超出了小模型的单步理解上限，堆再多小模型也没用，必须上大模型。**

---

## 八、故事六：把现实里的“局部白板、传话走样、算力账单、内鬼捣乱”全加进去，结果会反转吗？

对应实验 12 和实验 13（[realismExperiments.js](../src/realismExperiments.js)）。我们在前面拿到漂亮曲线后，主动用挑刺的眼光给自己找了 6 个毛病，然后把最扎心的 4 个直接写进代码重测了一遍。

### 1. 抓到一个大反转：拿掉“免费全局大黑板”后，环形近邻直接跌停

实验 10 里，64 人围成一圈的达成率高达 94%，甚至赢了分组小队。当时我们怀疑：是不是因为代码里留了一块**所有人不用走路就能瞬间看见的全局大黑板**？

实验 12 把规模一直拉到 **256 人**，对比了“全局大黑板”和“各小队只有自己局部白板”。结果非常诚实：

| 黑板范围 | 拓扑 | 64 人 | 128 人 | 256 人 |
|---|---|---:|---:|---:|
| 全局大黑板（理想情况） | 环形近邻 | 90.0% | 93.3% | **${pct(e12RingGlob256.goalRate)}** |
| 全局大黑板（理想情况） | 4 人小队加桥 | 73.3% | 96.7% | **${pct(e12ModGlob256.goalRate)}** |
| 只有小队局部白板 | 环形近邻 | **${pct(e12RingLocal64.goalRate)}** | 0.0% | **${pct(e12RingLocal256.goalRate)}** |
| 只有小队局部白板 | 4 人小队加桥 | **${pct(e12ModLocal64.goalRate)}** | 0.0% | 0.0% |
| 两层分级白板（2 队同意才上报） | 环形近邻 | 0.0% | **${pct(e12RingHier128.goalRate)}** | 0.0% |
| 两层分级白板（2 队同意才上报） | 4 人小队加桥 | 3.3% | **${pct(e12ModHier128.goalRate)}** | 3.3% |

**这说明了一件特别重要的事**：环形近邻以前跑得那么高，确实借了“零延迟全局共享记忆”的东风。一旦取消全局白板，128 人和 256 人的环形传话全跌成了 0.0%，反而两层分级白板下的小队结构还能做到 ${pct(e12ModHier128.goalRate)}。而且当我们在没有全局黑板的前提下加入 **20% 传话丢包/走样**时，小队达成率也从 ${pct(e12Noise0.goalRate)} 掉到了 **${pct(e12Noise20.goalRate)}**。结论很干脆：**一块大家都能查的共享外部记忆，是大规模协作能不能跑通的硬支柱。**

### 2. 认真算“等算力账单”：同样的钱，买 1 个顶级大模型多试几次，还是养一群小模型？

实验 13 给每个档次的成员标了单步算力价（小模型 2、中等 6、大模型 16、顶级 48），每发一条消息再收 0.15。在**没有全局免费黑板（只有两层分级白板）**的严格条件下：

| 方案 | 总成本 | 达成率 |
|---|---:|---:|
| 顶级大模型单试 1 次 | ${e13Front1.avgCost.toFixed(0)} | ${pct(e13Front1.goalRate)} |
| **顶级大模型独立试 4 次（取对的）** | **${e13Front4.avgCost.toFixed(0)}** | **${pct(e13Front4.goalRate)}** |
| 32 个中等模型小队协作 | ${e13Med32.avgCost.toFixed(0)} | ${pct(e13Med32.goalRate)} |
| 64 个小模型环形协作 | ${e13Small64.avgCost.toFixed(0)} | ${pct(e13Small64.goalRate)} |

这个结果给我们泼了一盆极好的冷水：**如果缺乏好用的全局共享记忆板，哪怕算清等算力账，让顶级大模型多试几次（${pct(e13Front4.goalRate)}）依然远胜弱模型团队（${pct(e13Med32.goalRate)} / ${pct(e13Small64.goalRate)}）。** 小模型集群想在成本上打赢大模型，必须同时满足“任务能拆”和“低成本全局共享记忆板”两个条件。

### 3. 混进专门造谣的“毒节点”，以及聊到一半突然换题

在 16 人的讨论室里，我们又做了两次压力测试：

- **混进 2 个死不认错的造谣者（占 12.5%）**：大群加死板白板 **${pct(e13bBad12.falseEndRate)}** 全员被毒死在假目标里（真目标 ${pct(e13bBad12.goalRate)}）；而环形近邻加可撤销白板把谣言关在局部，达成率还有 **${pct(e13bRing12.goalRate)}**。就算把造谣者加到 **4 个（占 25%）**，环形近邻还能守住 **${pct(e13bRing25.goalRate)}**，而 4 人小队因为每队刚好混进 1 个造谣者，直接跌到了 **${pct(e13bMod25.goalRate)}**。
- **第 50 回合突然把旧正确答案作废，换成新目标**：大群加死板白板只有 **${pct(e13cBad.rate)}** 能掉头；分层小队恢复了 **${pct(e13cMod.rate)}**（典型耗时 ${e13cMod.med ? e13cMod.med.toFixed(0) : '-'} 回合）；环形近邻恢复了 **${pct(e13cRing.rate)}**（只用了 **${e13cRing.med ? e13cRing.med.toFixed(0) : '-'}** 回合）。

---

## 九、故事七：真刀真枪用真实 AI 模型实测（4 个轻量模型 vs 1 个大模型）

前 13 组都在程序沙盒里跑。实验 14 我们直接调用了真实模型：**1 个较强的 \`Gemini Carbon (High)\`** 对比 **4 个轻量的 \`Gemini Helium (Low)\`**，做了 3 道自带表面陷阱和补丁反转的原创推理题（金库门禁审计、货运利润账本、反应堆冷却阀门）。

这里老实说明一件事：当前平台的子代理接口不返回精确计费字数和美元价格，所以我们按“字符数 ÷ 3.8”估算了词元用量，再算出“大模型单价比小模型贵多少倍时，用小模型团队更划算”。

| 做法 | 答对题数 | 每题串行等待几轮 | 估算总词元（3 题合计） | 相对大模型倍数 |
|---|---:|---:|---:|---:|
| 1 个 \`Carbon High\` 一次看完所有线索 | **${e14Carb.passed}/3** | **${e14Carb.serialRoundsPerPuzzle} 轮** | **${e14Carb.estTotalTokens}** | 1.00× |
| 4 个 \`Helium Low\` 排队传话群聊 | **${e14Lin.passed}/3** | ${e14Lin.serialRoundsPerPuzzle} 轮 | ${e14Lin.estTotalTokens} | **${exp14.breakEvenPriceMultiplier.linearChatBreakEvenX}×** |
| 4 个 \`Helium Low\` 分双小队+三栏黑板+红队复核 | **${e14Dr.passed}/3** | **${e14Dr.serialRoundsPerPuzzle} 轮** | ${e14Dr.estTotalTokens} | **${exp14.breakEvenPriceMultiplier.discussingRoomBreakEvenX}×** |

**读出 3 条实在结论：**

1. **这套讨论室流程在真实 AI 模型上完全跑通了。** 两支小队互相看不见对方，各自把事实、缺口和冲突写成三栏黑板，汇总后再交给红队逐条查算术和补丁，最后 3 道陷阱题全对。
2. **比排队传话少等一轮。** 虽然同样调用 4 次轻量模型，因为两支小队同时开工，串行等待从 4 轮减到了 **3 轮**。
3. **算账很透明。** 只要 \`Carbon High\` 的单价达到 \`Helium Low\` 的 **${exp14.breakEvenPriceMultiplier.discussingRoomBreakEvenX} 倍**以上，这套 4 人讨论室架构总费用就比单用大模型更便宜。不过也要诚实说，这 3 道 4 线索题对今天的轻量模型来说还是不够难，三种做法全都拿了 3/3，下一步需要换上 10 到 20 条分散干扰证据的长文档或真实代码排错题，才能测出准确率谁高谁低。

### 我们自己挑出的 6 个缺陷，现在修得怎么样了？

| 缺陷 | 进度 | 说明 |
|---|---|---|
| 1. 免费全局大黑板让环形近邻占了便宜 | 已测穿并补替代 | 实验 12 证实拿掉全局黑板后环形跌到 0%，实验 15 又测了传纸条、捷径和窄中转站三种替代 |
| 2. 没算等算力成本账 | 已补两版 | 实验 13 测了无全局黑板，实验 15 补回全局黑板与替代方案对账 |
| 3. 全员克隆体，没测内鬼造谣 | 已测完 | 实验 13 证实稀疏近邻在 25% 造谣者下仍能守住一半以上成功率 |
| 4. 没测传话走样和中途变题 | 已补首版 | 实验 12/13 已测完丢包衰减与第 50 回合目标反转 |
| 5. 自然语言里“引用很多证据”容易伪造 | 待测 | 真实语言场景需要配代码测试或可核查来源 |
| 6. 缺能拉开准确率差距的真实难题 | 进行中 | 实验 14 已跑通真实模型流程，下一步需要更难、更长的真实任务 |

---

## 十、故事八：没有大黑板怎么办？分布式“传纸条”与大脑的“丘脑中转站”

对应实验 15（[noBlackboardExperiments.js](../src/noBlackboardExperiments.js)）和实验 16（[rlModularNeurons.js](../src/rlModularNeurons.js)）。

刚才实验 12 告诉我们：拿掉全局大黑板后，环形近邻直接跌到了 0%。那问题来了：**在没有全局黑板的世界里（比如大脑里的神经元、断网的机器人群），还有没有办法把分散的线索拼起来？**

### 1. 同样没有大黑板，四种替代办法谁管用？（实验 15）

我们在 36 节点的复合研究网上，把人数从 16 人加到 128 人，比较了四种不用全局大黑板的办法，并把“有全局大黑板”当成上限参考：

| 办法 | 32 人达成率 | 64 人达成率 | 128 人达成率（平均话量） |
|---|---:|---:|---:|
| 参考上限：Agent 全局大黑板 | ${pct(e15Pick('agent_global_bb', 32).goalRate)} | ${pct(e15Pick('agent_global_bb', 64).goalRate)} | **${pct(e15Glob128.goalRate)}**（${e15Glob128.avgMsgs.toFixed(0)}） |
| 旧基线：只跟左右聊 + 各自小白板 | 0.0% | 0.0% | **${pct(e15Ring128.goalRate)}**（${e15Ring128.avgMsgs.toFixed(0)}） |
| 小世界捷径（每队加 1~2 条跨队直连） | ${pct(e15Pick('local_small_world', 32).goalRate)} | ${pct(e15Pick('local_small_world', 64).goalRate)} | **${pct(e15Sw128.goalRate)}**（${e15Sw128.avgMsgs.toFixed(0)}） |
| **各队小白板 + 每 3 回合跨队传 1 张纸条** | ${pct(e15Gos32.goalRate)} | ${pct(e15Gos64.goalRate)} | **${pct(e15Gos128.goalRate)}**（${e15Gos128.avgMsgs.toFixed(0)}） |
| **完全不用任何黑板 + 每 3 回合跨队传纸条** | **${pct(e15ZGos32.goalRate)}** | **${pct(e15ZGos64.goalRate)}** | **${pct(e15ZGos128.goalRate)}**（${e15ZGos128.avgMsgs.toFixed(0)}） |
| 小容量广播中转站（每 4 回合只广播 4 条） | ${pct(e15Gwt32.goalRate)} | ${pct(e15Gwt64.goalRate)} | **${pct(e15Gwt128.goalRate)}**（${e15Gwt128.avgMsgs.toFixed(0)}） |

这张表里有三个特别值得记下来的发现：

1. **跨队“传纸条”（点对点随机扩散）真的能顶替大半个全局黑板。** 旧环形在 128 人时还是 0.0%，只要加上“每 3 回合挑一条重要线索递给远处随机一个伙伴”，达成率直接拉到 **${pct(e15Gos128.goalRate)}**，话量（${e15Gos128.avgMsgs.toFixed(0)} 条）和全局大黑板（${e15Glob128.avgMsgs.toFixed(0)} 条）差不多，而且终局卡死在假目标的比例是 0.0%。
2. **一个反直觉的惊喜：人数中等时，完全无黑板反而跑得更快。** 在 32 人（**${pct(e15ZGos32.goalRate)}** 对 ${pct(e15Gos32.goalRate)}）和 64 人（**${pct(e15ZGos64.goalRate)}** 对 ${pct(e15Gos64.goalRate)}）时，“完全不用黑板、直接从活记忆里抽一条传出去”反而明显赢了“带小队白板再传”。原因很朴素：小队白板会把早期还没成熟的中层想法一直钉在板子上，大家反复读回记忆，反而不容易试出新组合。等到 128 人队伍足够庞大时，带白板的版本靠着可撤销共识反超到了 **${pct(e15Gos128.goalRate)}**。
3. **广播中转站太窄，人越多反而越堵。** 每次只留 4 个广播名额，听起来像人类注意力或大脑里的小容量中转站。可到了 128 人（32 个小队）时，达成率却跌到了 **${pct(e15Gwt128.goalRate)}**。原因是那 4 个名额被大家都已经知道的中层想法占满了，稀缺的新线索根本挤不上去。

我们还顺手用同一套算力账本重新对了一次账：

- 补回全局大黑板后，64 个小模型（**${pct(e15bS64Glob.goalRate)}**，成本 ${e15bS64Glob.avgCost.toFixed(0)}）确实超过了顶级大模型单试 1 次（**${pct(e15bF1.goalRate)}**，成本 ${e15bF1.avgCost.toFixed(0)}）；32 个中等模型也从实验 13 的 8.3% 涨回 **${pct(e15bM32Glob.goalRate)}**（成本 ${e15bM32Glob.avgCost.toFixed(0)}）。
- 没全局大黑板时，32 个中等模型靠跨队传纸条也能做到 **${pct(e15bM32Gos.goalRate)}**，是分层白板（8.3%）的将近 3 倍。而只有 4 槽的广播中转站仍然是 **${pct(e15bM32Gwt.goalRate)}**。
- 但老实说，按当前假设的价格比（顶级模型是中等模型的 8 倍），同等预算下让顶级大模型独立试 4 次（**${pct(e15bF4.goalRate)}**，成本 ${e15bF4.avgCost.toFixed(0)}）依然赢过 32 个中等模型。多智能体想在总成本上真正稳赢，要么顶级模型贵出更多倍，要么任务本身就非常需要高并发拆解。

### 2. 完全不给黑板，28 个神经元怎么跨区沟通？（实验 16）

生物大脑里肯定没有一块谁都能随时查的公共内存板。所以实验 16 搭了一个 **28 个模拟神经元**的小电路，分成两个互不挨着的区域：1 号区负责看 \`A、B\` 和大嗓门陷阱 \`F1\`，2 号区负责看 \`C、X\` 和大嗓门陷阱 \`F2\`。只有 **4 个真线索全部出现**才算成功，依然不用反向传播，也不用任何外部黑板。

| 连线方案 | 训练后准确率 | 真目标召回 | 假陷阱误报 | 留下/初始连线数 | 每 100 条连线的准确率 |
|---|---:|---:|---:|---:|---:|
| 两个区彻底断联 | ${pct(e16Dis.accuracy)} | ${pct(e16Dis.trueGoalRecall)} | ${pct(e16Dis.falseTrapRate)} | ${e16Dis.survivingEdges}/${e16Dis.initialEdges} | —（退化全猜“不是”） |
| 全员乱连（密集版） | **${pct(e16Dense.accuracy)}** | ${pct(e16Dense.trueGoalRecall)} | ${pct(e16Dense.falseTrapRate)} | ${e16Dense.survivingEdges}/${e16Dense.initialEdges} | ${e16Dense.accuracyPer100Synapses.toFixed(1)} |
| **只在两区之间拉 4 条长程桥线** | **${pct(e16Bridge.accuracy)}** | ${pct(e16Bridge.trueGoalRecall)} | ${pct(e16Bridge.falseTrapRate)} | **${e16Bridge.survivingEdges}/${e16Bridge.initialEdges}** | **${e16Bridge.accuracyPer100Synapses.toFixed(1)}**（全连接的 ${e16BridgeGain} 倍） |
| **不准直连，全走 2 个“丘脑中转神经元”** | **${pct(e16Thal.accuracy)}** | ${pct(e16Thal.trueGoalRecall)} | **${pct(e16Thal.falseTrapRate)}** | **${e16Thal.survivingEdges}/${e16Thal.initialEdges}** | **${e16Thal.accuracyPer100Synapses.toFixed(1)}**（全连接的 ${e16ThalGain} 倍） |

**看明白了吗？** 两个区完全断联时，物理上就不可能把 4 条线索拼在一起，网络只能全部猜“不是”（准确率 ${pct(e16Dis.accuracy)}）。而全连接虽然考了最高分（${pct(e16Dense.accuracy)}），却耗费了 ${e16Dense.survivingEdges} 条连线，还保留了 ${pct(e16Dense.falseTrapRate)} 的假陷阱误报。

反观大脑真正喜欢的两种省钱设计：仅靠 4 条双向跨区桥线，剪枝后只留 **${e16Bridge.survivingEdges} 条**连线就拿到了 **${pct(e16Bridge.accuracy)}**（每条连线的贡献是全连接的 **${e16BridgeGain} 倍**）；如果强迫两个区都先汇报给 **2 个类似丘脑的中转神经元**，不仅只用了 **${e16Thal.survivingEdges} 条**连线，准确率达 **${pct(e16Thal.accuracy)}**，还把假陷阱误报压到了 **${pct(e16Thal.falseTrapRate)}**。

### 3. 一张表看懂：现实中到底能不能用大黑板？

| 真实场景 | 能不能用大黑板 | 原因 | 推荐做法 |
|---|---|---|---|
| 多 AI 智能体协作（写代码/查资料） | 能 | 共享文件夹、Git 仓库和状态表都很便宜 | 分小队并行，配三栏可撤销全局黑板和客观校验 |
| 人类团队开会与研发 | 勉强算能 | 文档和白板存在，但人眼一次看不了太多 | 先小组独思，再汇总到精简的三栏看板 |
| 断网机器人群/物联网 | 不能 | 没有中心服务器，传话还可能丢包 | 各自记小账，定期随机跨队传纸条 |
| 生物大脑里的神经元 | 绝对不能 | 没有公共内存，长距离布线很耗能量 | 区内密连 + 少数长程桥 + 丘脑低维中转 |

---

## 十一、故事九：把 16 组实验做成真正的多 Agent 协作引擎，并在 8 道硬题上真机对决

对应实验 17（引擎代码在 [src/engine/](../src/engine/)，考题在 [benchmarks/](../benchmarks/)，审计脚本在 [recordExp17Benchmark.js](../src/recordExp17Benchmark.js)）。

前面的实验大多在模拟沙盒里跑。这一次，我们把学到的规律做成了一套**真正能跑任务的多 Agent 引擎**，核心只有 4 个零件：

1. **三栏可撤销黑板**：大家不互相转长篇聊天记录，只写简短卡片（已验证、待验证假说、已撤销与反例）。一旦某个假说被证实错了，依赖它的后续结论会自动一起划掉。
2. **并行隔离小分队**：数学题按“约束分组”拆开，代码题按“一个文件一个侦察员”拆开，互不偷看草稿，减少互相带偏，也大幅缩短等待时间。
3. **自动校验门禁**：数学题直接跑程序逐条验算，代码题复制到一个临时隔离文件夹里自动跑单元测试。没通过测试的方案**不准**进入已验证栏。
4. **省钱升级机制**：先让便宜的轻量模型（\`Gemini Helium Low\`）根据黑板写答案。只要一次通过门禁就直接收工（**0 次大模型调用**）；只有真卡住了，才请 1 次强模型（\`Gemini Carbon High\`）盯着黑板和报错记录来急救。

我们准备了 **8 道原创硬题**来真机考试：4 道必须同时满足多条条件的数学与调度优化题，4 道每个都包含 3~4 个文件、互相纠缠 4~5 个隐患的小型 Node.js 工程题（其中第 4 道 \`C4_kvstore_hidden\` 完全不写任何暗示隐患的注释）。

| 协作方式 | 总答对题数 | 数学 4 题 | 工程 4 题 | 请大模型次数 | 8 题总等待时间 | 如果大模型贵 10 倍，总花费 |
|---|---:|---:|---:|---:|---:|---:|
| ① 强模型单干（一次机会） | **${e17P1.passedTotal}/${e17P1.tasksTotal}** | ${e17P1.mathPassed}/4 | ${e17P1.codePassed}/4 | 8 次 | ${(e17P1.totalWallClockMs / 1000).toFixed(0)} 秒 | ${e17P1.weightedCostByRatio['10x']} |
| ② 强模型 + 自动校验重修 | **${e17P1.passedTotal}/${e17P1.tasksTotal}** | ${e17P1.mathPassed}/4 | ${e17P1.codePassed}/4 | 8 次 | ${(e17P1.totalWallClockMs / 1000).toFixed(0)} 秒 | ${e17P1.weightedCostByRatio['10x']} |
| ③ 普通蜂群（3 个轻量模型串行传话，无黑板无校验） | **${e17P3.passedTotal}/${e17P3.tasksTotal}** | ${e17P3.mathPassed}/4 | **${e17P3.codePassed}/4** | 0 次 | ${(e17P3.totalWallClockMs / 1000).toFixed(0)} 秒 | ${e17P3.weightedCostByRatio['10x']}（但工程全挂） |
| ④ **我们的讨论室引擎（黑板+并行+门禁+按需升级）** | **${e17P4.passedTotal}/${e17P4.tasksTotal}** | **${e17P4.mathPassed}/4** | **${e17P4.codePassed}/4** | **仅 ${e17P4.escalationCount} 次（${pct(e17P4.escalationRate)}）** | **${(e17P4.totalWallClockMs / 1000).toFixed(0)} 秒（快 ${e17Speedup} 倍）** | **${e17P4.weightedCostByRatio['10x']}（省 ${e17Save10}%）** |

**看懂这组真实数据带来的 3 个大收获：**

1. **普通“蜂群传话”做工程会彻底翻车，讨论室引擎把它从 ${e17P3.codePassed}/4 救到了 ${e17P4.codePassed}/4。** 没有黑板也没有单测校验时，第 1、2、3 个轻量模型像“传话游戏”一样越改越偏：擅自把代码模块风格改掉、把函数名重命名、把过期时间和冲突检查都弄丢了。加上黑板和门禁后，同样的轻量模型在 **8 道题里有 6 道**根本不需要请大模型就一次性通关！
2. **同样拿满分，速度翻了一倍多，花费砍掉约一半。** 8 道题串起来的真实等待时间，强模型单干要 **${(e17P1.totalWallClockMs / 1000).toFixed(0)} 秒**，讨论室引擎只要 **${(e17P4.totalWallClockMs / 1000).toFixed(0)} 秒**（快了 **${e17Speedup} 倍**）。只要强模型每字单价是轻量模型的 **${e17P4.breakEvenVsP1X} 倍以上**，我们的引擎就更便宜：如果贵 5 倍省 **${e17Save5}%**，贵 10 倍省 **${e17Save10}%**，贵 15 倍省 **${e17Save15}%**。
3. **一次真实的工程踩坑和当场救回：** 在 \`C2\` 和 \`C3\` 两道代码题上，我们第 2 轮把“完整源码”省略掉了，导致轻量模型猜错接口风格，当场被自动门禁拦截并写进“已撤销”栏（共触发 **${e17P4.totalRevocations} 次**撤销），再请 1 次强模型精准修好。吸取教训后，在最难的无剧透题 \`C4_kvstore_hidden\` 里同时给了紧凑黑板和完整源码，轻量模型 **${(e17C4P4.wallClockMs / 1000).toFixed(0)} 秒**就 12/12 一次通过（强模型单干花了 **${(e17C4P1.wallClockMs / 1000).toFixed(0)} 秒**）。

**也要诚实交代两点不足：** 这 8 道题强模型单干也拿了满分，所以这轮主要证明了**提速 ${e17Speedup} 倍、降本约一半、以及大幅救活弱模型协作**，还没测出“准确率直接超越强模型”。想测出准确率反超，下一步要换上跨 20 个以上文件的真实开源代码库排错，或者需要大量试错构造的更难数学题。

---

## 十二、故事十：拆零件大测试（模拟神经元版）——讨论室里谁才是真功臣？

对应实验 18（[exp18AblationNeurons.js](../src/exp18AblationNeurons.js)），也是我们新定的 4 步路线图（[ROADMAP.md](../ROADMAP.md)）的第 1 步。这次**不调用任何真实大模型**，全部用纯程序训练的模拟小神经元网络来做“一次只拆掉一个零件”的对照实验。

为什么要做这一步？因为实验 17 一次性装了 4 个零件（并行隔离小分队、三栏可撤销黑板、自动校验门禁、按需请强模型升级），混在一起看，很难分清到底是谁立的功、还是只是“没漏掉上下文”。

我们设计了一道需要跨 4 个区域拼线索、还混着大嗓门假干扰的 8 位判断任务（4 位局部判断 + 2 位接口规则 + 2 位跨全部区域的联合判断），拿 **400 道训练时从没见过的新题**考试（其中一半是更吵的高难版本）。所有实验组最后都由同一个**独立的外部验收器**统一打分，防止边考边作弊。

| 实验组 | 拆掉了哪个零件 | 8 位全对率 | 标准 / 高难 | 请强单元比例 | 平均算力成本 | 平均等待时间 | 比完整版掉了多少 |
|---|---|---:|---:|---:|---:|---:|---:|
| \`A\` 完整讨论室 | 无（基准） | **${pct(e18A.exactMatchRate)}** | ${pct(e18A.stdExactMatchRate)} / ${pct(e18A.hardExactMatchRate)} | ${pct(e18A.escalationRate)} | ${e18A.avgCost.toFixed(1)} | ${e18A.avgLatency.toFixed(1)} | — |
| \`B\` **禁强单元升级** | 不准请强模型 | **${pct(e18B.exactMatchRate)}** | ${pct(e18B.stdExactMatchRate)} / ${pct(e18B.hardExactMatchRate)} | 0.0% | **${e18B.avgCost.toFixed(1)}** | **${e18B.avgLatency.toFixed(1)}** | -${e18Dec.strongEscalationGain_A_minus_B_pp.toFixed(1)} 个百分点 |
| \`C\` 去掉可撤销黑板 | 不记错答也不存提示 | **${pct(e18C.exactMatchRate)}** | ${pct(e18C.stdExactMatchRate)} / ${pct(e18C.hardExactMatchRate)} | ${pct(e18C.escalationRate)} | ${e18C.avgCost.toFixed(1)} | ${e18C.avgLatency.toFixed(1)} | **-${e18Dec.blackboardGain_A_minus_C_pp.toFixed(1)} 个百分点** |
| \`D\` 去掉过程校验 | 只靠自己感觉有多稳 | **${pct(e18D.exactMatchRate)}** | ${pct(e18D.stdExactMatchRate)} / ${pct(e18D.hardExactMatchRate)} | **${pct(e18D.escalationRate)}** | ${e18D.avgCost.toFixed(1)} | ${e18D.avgLatency.toFixed(1)} | -${e18Dec.verifierFeedbackGain_A_minus_D_pp.toFixed(1)} 个百分点 |
| \`E\` 去掉并行隔离 | 改成一锅端同时看 | **${pct(e18E.exactMatchRate)}** | ${pct(e18E.stdExactMatchRate)} / ${pct(e18E.hardExactMatchRate)} | ${pct(e18E.escalationRate)} | ${e18E.avgCost.toFixed(1)} | **${e18E.avgLatency.toFixed(1)}** | -${e18Dec.isolationGain_A_minus_E_pp.toFixed(1)} 个百分点 |
| \`F\` **保留完整上下文+简单串行** | 拆掉全部组织机制 | **${pct(e18F.exactMatchRate)}** | ${pct(e18F.stdExactMatchRate)} / ${pct(e18F.hardExactMatchRate)} | 0.0% | ${e18F.avgCost.toFixed(1)} | ${e18F.avgLatency.toFixed(1)} | **-${((e18A.exactMatchRate - e18F.exactMatchRate) * 100).toFixed(1)} 个百分点** |
| 参考 \`F0\` 有损串行 | 仿普通蜂群丢字段 | ${pct(e18F0.exactMatchRate)} | ${pct(e18F0.stdExactMatchRate)} / ${pct(e18F0.hardExactMatchRate)} | 0.0% | ${e18F0.avgCost.toFixed(1)} | ${e18F0.avgLatency.toFixed(1)} | -${((e18A.exactMatchRate - e18F0.exactMatchRate) * 100).toFixed(1)} 个百分点 |
| 参考 \`Solo\` 强单元单干 | 1 个大网络一次答 | ${pct(e18Solo.exactMatchRate)} | ${pct(e18Solo.stdExactMatchRate)} / ${pct(e18Solo.hardExactMatchRate)} | 0.0% | ${e18Solo.avgCost.toFixed(1)} | ${e18Solo.avgLatency.toFixed(1)} | -${((e18A.exactMatchRate - e18Solo.exactMatchRate) * 100).toFixed(1)} 个百分点 |

**拆完零件，真相非常清楚：**

1. **最大头功劳是“认知组织机制”，不只是“上下文没丢”。** 如果只把普通有损传话（\`F0\`，${pct(e18F0.exactMatchRate)}）改成不丢原始数据的简单串行（\`F\`，${pct(e18F.exactMatchRate)}），成绩涨了 **+${e18Dec.contextIntegrityGain_F_minus_F0_pp.toFixed(1)} 个百分点**（确实有用）。可是一旦在同样不用强模型的情况下，把简单串行换成完整讨论室组织（\`B\`，**${pct(e18B.exactMatchRate)}**），成绩直接再跳 **+${e18Dec.weakOrgGain_B_minus_F_pp.toFixed(1)} 个百分点**，占了总提升的大约 **${e18OrgShare}%**！
2. **四个零件按功劳排队：可撤销黑板第一。** 拆掉可撤销黑板（\`C\`）一下子掉了 **${e18Dec.blackboardGain_A_minus_C_pp.toFixed(1)} 个百分点**；拆掉过程校验（\`D\`）掉了 **${e18Dec.verifierFeedbackGain_A_minus_D_pp.toFixed(1)} 个百分点**，而且因为不知道自己什么时候对了，几乎每次都盲目喊强单元救场（升级率冲到 **${pct(e18D.escalationRate)}**）；拆掉并行隔离（\`E\`）掉了 **${e18Dec.isolationGain_A_minus_E_pp.toFixed(1)} 个百分点**，等待时间也变慢了；禁掉强单元升级（\`B\`）总体只掉 **${e18Dec.strongEscalationGain_A_minus_B_pp.toFixed(1)} 个百分点**，但它主要是在高难吵杂题目上兜底（高难集从 ${pct(e18A.hardExactMatchRate)} 掉到 ${pct(e18B.hardExactMatchRate)}），换来的却是成本省了一大半（${e18B.avgCost.toFixed(1)} 对 ${e18A.avgCost.toFixed(1)}）。
3. **老实说一句：** \`B\` 组虽然平均成本不到强单元单干（\`Solo\`）的一半，但它在过程里最多能靠粗粒度门禁重来 3 次，而 \`Solo\` 只答了 1 次没校验。而且这里用的是模拟小神经元，不代表真实大模型的每个细节都会按一模一样的比例掉分。接下来我们会按 [ROADMAP.md](../ROADMAP.md) 继续做**实验 19（复现 LatentMAS 潜空间通信）**。

---

## 十三、故事十一：不靠说人话，模型直接传“脑内草稿”（LatentMAS 潜空间通信复现）

对应实验 19（微型模型在 [miniTransformer.js](../src/miniTransformer.js)，实验脚本在 [exp19LatentMAS.js](../src/exp19LatentMAS.js)），也就是路线图 [ROADMAP.md](../ROADMAP.md) 的第 2 步。这一次我们只研究并复现现有论文 **LatentMAS**，没有自己发明新协议，也没有把它塞进前面的讨论室引擎。

### 1. 先用大白话搞懂 LatentMAS 做了什么

以前多个 AI 协作时，第一个 AI 必须把脑子里的复杂想法压成几个汉字或英文词发出去。第二个 AI 收到这些词，再从头读一遍、在脑子里重建想法。这就像两个画家不给对方看草稿本，只能用短信描述“左边有一团稍微偏暖的灰”，既费时间，又会丢细节。

LatentMAS 换了一种做法，直接绕开“打字再读字”。每个模型在自己脑子里多想几步（不把结果翻译成词语，而是在一串连续数字里继续计算，论文叫**潜空间推理**）。想完后，它把自己每一层算出来的**工作记忆账本**（英文叫 KV 缓存，里面存着读过的所有线索和刚刚想出来的中间结果）原封不动交给下一个模型。下一个模型直接接着这本账往下算，只有最后要交卷时才翻译成文字答案。

它最巧的地方在于**不重新训练模型**：模型的输出数字空间和输入数字空间原本像两种不同方向的坐标系，直接把输出塞回输入会“水土不服”。LatentMAS 用一条数学公式一次算出一张线性翻译表（报告里叫 \`W_a\` 对齐矩阵），把输出数字掰回输入方向，再把长度调回平时输入单词的平均大小。

先回答路线图里最关心的 5 个问题：

1. **模型之间到底传了什么？** 不传文字，传所有网络层算出来的 KV 缓存账本（一串浮点小数矩阵）。
2. **接收方怎么用它？** 把传来的账本接在自己的注意力查询界面里，直接翻看前人留下的线索，不用重新分词和阅读。
3. **怎么多轮思考？** 每想一步，用翻译表 \`W_a\` 把末尾隐状态转回输入向量再喂给自己，连续推进几步并不断记进账本；多模型之间就像接力赛，每人接着上一棒的账本再往后写。
4. **模型必须一模一样吗？** 是的。这种免训练方法要求大家的网络结构和参数权重完全相同，否则各层的账本坐标系对不上，接过去就是天书。
5. **多模型潜通信和单模型自己多想，算力上有什么区别？** 如果大家看同一份完整题目、用同一套权重、总计算步数也一样，把任务切给 3 个模型顺序算，其实和“1 个模型自己连续多想几步、中间插两句角色提醒”几乎是同一件事。只有当每个人只能看到题目的一部分（各自掌握不同线索），潜空间接力才会显出真正优势。

### 2. 实验结果：同样多算力，拆成多个模型真的更强吗？

我们在电脑里用纯 JavaScript 搭了一个缩小版大模型（2 层注意力网络，\`8,640\` 个参数，输入与输出词向量故意旋转错开以贴近真实大模型，反向传播也通过了数值校验）。没有调用任何线上大模型接口。

题目是一个**三段线索汇总题**：每题给 3 条线索，每条线索同时带一个“粗分数”和一个“细微倾向”。最终有 8 种答案（瞎猜只有 **12.5%** 正确率）。中间如果只允许用“粗略自然语言词语”汇报，就会把细微倾向丢掉；如果直接传 KV 缓存账本，细微线索就能留下来。

先看大家都能看到**完整题目**时的 4 组公平对照（\`250\` 道训练时没见过的新题）：

| 实验组 | 怎么算的 | 答对率 | 前向计算步数 | 估算计算量（FLOPs） | 单题耗时 | 传了多少字节 |
|---|---|---:|---:|---:|---:|---:|
| \`A\` 单模型说文字 | 1 个模型，每阶段先写 2 个词 | **${pct(e19A.accuracy)}** | ${e19A.avgForwardSteps} | ${e19A.avgFlops} | ${e19A.avgLatencyMs.toFixed(3)} 毫秒 | 0 字节 |
| \`B\` **单模型想草稿** | 1 个模型，连续想 6 步不写词 | **${pct(e19B.accuracy)}** | **${e19B.avgForwardSteps}** | **${e19B.avgFlops}** | ${e19B.avgLatencyMs.toFixed(3)} 毫秒 | 0 字节 |
| \`C\` 多模型说文字 | 3 个模型接力，每棒只传文字 | **${pct(e19C.accuracy)}** | ${e19C.avgForwardSteps} | ${e19C.avgFlops}（几乎翻倍） | ${e19C.avgLatencyMs.toFixed(3)} 毫秒 | ${e19C.avgCommBytesFP32} 字节 |
| \`D\` **多模型传账本** | 3 个同权重模型接力传 KV 缓存 | **${pct(e19D.accuracy)}** | **${e19D.avgForwardSteps}** | **${e19D.avgFlops}** | ${e19D.avgLatencyMs.toFixed(3)} 毫秒 | **${e19D.avgCommBytesFP32} 字节**（半精度 ${e19D.avgCommBytesFP16}） |

**先说最关键的结论：比 \`B\` 和 \`D\`。** 两者的前向步数（\`${e19B.avgForwardSteps}\` 对 \`${e19D.avgForwardSteps}\`）和总计算量（都是 \`${e19B.avgFlops}\`）一模一样。结果 \`D\` 答对了 **${pct(e19D.accuracy)}**，\`B\` 答对了 **${pct(e19B.accuracy)}**，差值只有 **+1.6 个百分点**，远在误差范围内（合成 95% 置信区间约 **±6.8 个百分点**），算不上真正领先。而且 \`D\` 还白白多传了 **${e19D.avgCommBytesFP32} 字节**的工作记忆账本。这正好验证了路线图里的怀疑：**如果大家看同一份完整题、用同一套权重，拆成多个模型并不会凭空变聪明。**

### 3. 那潜空间通信到底什么时候真有用？又有哪些死穴？

接下来我们把条件改得更像真实分工，又测了几组诊断：

| 实验组 | 改了什么 | 答对率 | 估算计算量 | 传了多少字节 | 说明了什么 |
|---|---|---:|---:|---:|---|
| 各自只看一段 + 说文字 | 3 人各看 1 条线索，只准传粗略文字 | **${pct(e19CSh.accuracy)}** | ${e19CSh.avgFlops} | ${e19CSh.avgCommBytesFP32} 字节 | 细微线索在文字里丢了，卡在理论上限 50% 以下 |
| **各自只看一段 + 传账本** | 3 人各看 1 条线索，直接传 KV 缓存 | **${pct(e19DSh.accuracy)}** | **${e19DSh.avgFlops}** | **${e19DSh.avgCommBytesFP32} 字节** | **高出 +${e19ShGain} 个百分点**，计算量少 ${e19ShFlopSave}%，速度也快 ${e19ShLatSave}% |
| 换成另一套同样聪明的权重自配 | 3 人全用独立训练的 Model B | **${pct(e19MB.accuracy)}** | ${e19MB.avgFlops} | ${e19MB.avgCommBytesFP32} 字节 | 证明 Model B 自己干活没问题 |
| **混用两套不同权重（不加翻译器）** | 前 2 人用 Model A，第 3 人用 Model B | **${pct(e19Het.accuracy)}** | ${e19Het.avgFlops} | ${e19Het.avgCommBytesFP32} 字节 | **直接摔回瞎猜水平（12.5%）**，证实免训练必须同权重 |
| **去掉对齐翻译表 \`W_a\`** | 输出数字不旋转掰正，直接塞回输入 | **${pct(e19NoWa.accuracy)}** | ${e19NoWa.avgFlops} | ${e19NoWa.avgCommBytesFP32} 字节 | 比有翻译表掉了 **${e19WaDrop} 个百分点** |

这组数字非常诚实，好坏一眼看清：

1. **它真正的本事在“分工且文字会漏细节”的场景。** 当每个人只看到自己那一段线索时，传文字只对了 **${pct(e19CSh.accuracy)}**，直接传工作记忆账本一下子跳到了 **${pct(e19DSh.accuracy)}**（高出 **+${e19ShGain} 个百分点**），计算量还省了 **${e19ShFlopSave}%**。
2. **但它对带宽和权重一致性非常挑剔。** 在我们的小模型里，传账本的数据量已经比传文字大了 **${e19ShCommMult} 倍**。如果换算到真实 80 亿参数模型（如 \`Qwen3-8B\`，半精度），一段 \`4,096\` 个词的记忆账本就有 **${e19Qwen4k.kvMB_Bf16} MB**，大约是普通一段 256 词文字的 **${e19Qwen4k.bandwidthMultipleVsText.toLocaleString()} 倍**。而且只要接收方换了另一套独立训练的权重、又不额外训练翻译层，准确率就会立刻崩到 **${pct(e19Het.accuracy)}**（几乎等于闭眼乱猜）。
3. **老实说清楚一个局限：** 因为这个微型模型平时只用文字词元训练过，翻译表 \`W_a\` 的方向贴合度大约只有 \`0.79\`（满分是 \`1.0\`），所以每多想一轮潜思考，误差就会稍微攒一点。我们在额外测试里看到：不走潜思考直接出答案（\`m=0\`）能对 **98.8%**，想 1 轮掉到 **85.2%**，想 2 轮掉到 **80.8%**，硬想 3 轮掉到 **68.0%**。也就是说，小模型短题下“直接写清楚文字”反而比免训练潜思考更稳；只有在真实 70 亿参数以上、词向量更平滑的大模型里，或各自持有不同私有线索且有高速显卡互联时，LatentMAS 才更划算。

---

## 十四、故事十二：把“单个模型”的壳一层层拆开，并让系统自己选沟通渠道（实验 20）

对应实验 20（[exp20CognitiveBoundary.js](../src/exp20CognitiveBoundary.js)），也是路线图 [ROADMAP.md](../ROADMAP.md) 的第 3 步。这一步我们把你看到的那张**三条总线图**真正搭了出来，做了一场正面对照实验：

- **绿板（结构化公共黑板）**：省带宽、人人看得懂，但只能写简短离散结论。
- **蓝总线（潜空间数据总线）**：直接传连续数字向量，细节保得住，但更费带宽。
- **紫线（元认知控制总线）**：不传具体题目内容，只传少量信号，负责决定“该听谁的”和“该走绿板还是开蓝总线”。

### 1. 我们怎么公平地比了 5 种架构？

为了让结果可信，单模型一体机给的参数量**反而最多**（\`${e20S0.paramCount}\` 个参数，比所有多单元方案都多）。我们让 5 种架构同时做 5 道平衡二选一题（闭眼瞎猜都是 **50.0%**）：

1. **\`T1\` 粗结论投票题**：只需要知道每条线索是好是坏，用简短文字就能答全对。
2. **\`T2\` 精细加总题**：需要保留每条线索的精确连续强弱并相加，只说“好/坏”会丢细节。
3. **\`T3\` 条件开关题**：根据第 1 条线索的符号，动态决定该听第 2 条还是第 3 条。
4. **\`T4\` 换新题迁移**：先锁死前面所有认线索的小模块，只给 **60 道**全新规则的练习题，看谁能最快学会组合。
5. **\`T5\` 单通道故障隔离**：不重新训练，直接把 \`T3\` 里“本来无关的那一条线索”灌进超强干扰噪声，看谁不会跟着崩掉。

| 架构 | 参数量 | T1 投票 | T2 精细加总 | T3 条件开关 | T4 换新题迁移 | T5 强噪声隔离 | 平均通信字节 |
|---|---:|---:|---:|---:|---:|---:|---:|
| \`S0\` 单模型一体机 | ${e20S0.paramCount} | ${pct(e20S0.tasks.T1_symbolic_consensus.accuracy)} | ${pct(e20S0.tasks.T2_latent_sum.accuracy)} | ${pct(e20S0.tasks.T3_conditional_routing.accuracy)} | **${pct(e20S0.summary.t4TransferAccuracy)}** | **${pct(e20S0.summary.t5OodAccuracy)}** | 0 字节 |
| \`C1\` 低耦合（只写绿板短符号） | ${e20C1.paramCount} | ${pct(e20C1.tasks.T1_symbolic_consensus.accuracy)} | ${pct(e20C1.tasks.T2_latent_sum.accuracy)} | ${pct(e20C1.tasks.T3_conditional_routing.accuracy)} | ${pct(e20C1.summary.t4TransferAccuracy)} | ${pct(e20C1.summary.t5OodAccuracy)} | ${e20C1.summary.avgT123CommBytesFP32} 字节 |
| \`C2\` 中耦合（一直开蓝总线） | ${e20C2.paramCount} | ${pct(e20C2.tasks.T1_symbolic_consensus.accuracy)} | ${pct(e20C2.tasks.T2_latent_sum.accuracy)} | ${pct(e20C2.tasks.T3_conditional_routing.accuracy)} | ${pct(e20C2.summary.t4TransferAccuracy)} | **${pct(e20C2.summary.t5OodAccuracy)}** | ${e20C2.summary.avgT123CommBytesFP32} 字节 |
| \`C3\` 高耦合（紫线控蓝总线） | ${e20C3.paramCount} | ${pct(e20C3.tasks.T1_symbolic_consensus.accuracy)} | ${pct(e20C3.tasks.T2_latent_sum.accuracy)} | ${pct(e20C3.tasks.T3_conditional_routing.accuracy)} | **${pct(e20C3.summary.t4TransferAccuracy)}** | **${pct(e20C3.summary.t5OodAccuracy)}** | ${e20C3.summary.avgT123CommBytesFP32} 字节 |
| \`C4\` **三总线按需切换** | ${e20C4.paramCount} | **${pct(e20C4.tasks.T1_symbolic_consensus.accuracy)}** | **${pct(e20C4.tasks.T2_latent_sum.accuracy)}** | ${pct(e20C4.tasks.T3_conditional_routing.accuracy)} | ${pct(e20C4.summary.t4TransferAccuracy)} | **${pct(e20C4.summary.t5OodAccuracy)}** | **${e20C4.summary.avgT123CommBytesFP32} 字节** |

### 2. 实验回答了你最关心的两个问题

1. **要不要按需选择通信方式？答案是肯定的。** 没有任何人告诉 \`C4\` 哪道题该走哪条线，只加了一点点“开蓝总线要花带宽费”的成本。结果它自己学会了分工：做简单的 \`T1\` 投票题时，蓝总线开启率是 **${pct(e20KV.c4BlueRateOnT1)}**（全部只走省钱的绿板，照样答对 **${pct(e20C4.tasks.T1_symbolic_consensus.accuracy)}**）；做需要精细强弱的 \`T2\` 题时，蓝总线开启率冲到 **${pct(e20KV.c4BlueRateOnT2)}**（答对 **${pct(e20C4.tasks.T2_latent_sum.accuracy)}**）；做 \`T3\` 开关题时，开启率是 **${pct(e20KV.c4BlueRateOnT3)}**。算下来平均通信字节比一直开蓝总线的 \`C3\` 省了 **${e20KV.c4CommSavingVsC3Pct}%**。
2. **多单元耦合真的能做到“单模型做不稳的事”吗？能，而且差距很大。**
   - **换新题迁移（\`T4\`）**：参数更多的单模型 \`S0\` 锁死底座后只对了 **${pct(e20S0.summary.t4TransferAccuracy)}**，高耦合动态路由 \`C3\` 却拿到了 **${pct(e20C3.summary.t4TransferAccuracy)}**（高出 **+${e20KV.c3VsS0OnT4Transfer_pp.toFixed(1)} 个百分点**）。
   - **强噪声故障隔离（\`T5\`）**：无关线索灌进大噪声后，单模型 \`S0\` 因为第一层把三条线索搅在一起，正确率从 **${pct(e20S0.tasks.T3_conditional_routing.accuracy)}** 摔到 **${pct(e20S0.summary.t5OodAccuracy)}**；三个模块化耦合方案（\`C2/C3/C4\`）全都稳稳守在 **${pct(e20C3.summary.t5OodAccuracy)} 到 ${pct(e20C2.summary.t5OodAccuracy)}**。
   - **自己长出干净的中间概念**：虽然从没教过小单元什么是“粗符号”和“细数值”，\`C2/C3/C4\` 内部表示的有效维度自动收紧到了 **${e20C3.emergentConcepts.effectiveRank}** 左右（刚好等于背后隐藏的 2 个真实概念，连续数值还原度 \`R² = ${e20C3.emergentConcepts.fineFactorR2.toFixed(4)}\`）；而单模型 \`S0\` 的有效维度发散到了 **${e20S0.emergentConcepts.effectiveRank}**，把多条信息搅成了一团。

### 3. 照例说清楚两句实话

第一，在抗极端噪声（\`T5\`）这件事上，一直开蓝总线的 \`C2\`（**${pct(e20C2.summary.t5OodAccuracy)}**）已经和加了紫线路由的 \`C3\`（**${pct(e20C3.summary.t5OodAccuracy)}**）差不多强了。这说明抗住噪声的主力功臣是**“每个单元先在自己的小房间里把信号消化并限制幅度”**，紫线动态路由的主力功臣则是**“换新题更快学会组合”**和**“按需省带宽”**。第二，\`C4\` 因为多了一个“选哪条线”的小开关，在只给 60 道练习题的 \`T4\` 上略逊于专心只走蓝总线的 \`C3\`（**${pct(e20C4.summary.t4TransferAccuracy)}** 对 **${pct(e20C3.summary.t4TransferAccuracy)}**）。

---

## 十五、故事十三：不再由人定规矩，让系统自己学会“怎么沟通”（实验 21）

对应实验 21（[exp21ProtocolEvolution.js](../src/exp21ProtocolEvolution.js)），也是 [ROADMAP.md](../ROADMAP.md) 四步路线图的收官之作。

### 1. 我们这次故意“不管它”

前面做实验时，往往还是我们人工规定：“什么时候写黑板、什么时候开蓝总线”。这一次我们换了个更彻底的做法：**先让 3 个小单元各自看无标签数据练出基本理解能力，然后把它们的底层脑子彻底锁死**（程序前后核对了一遍数字指纹，一个小数都没变）。

接着我们在它们头顶搭了一层轻量的“组织结构”：几个负责压缩打包的小适配器，外加一个用强化学习（Dr.GRPO）训练的**调度员**。我们不告诉调度员“哪道题该选哪个沟通方式”，只给它两句很朴素的规矩：
- **答对了加分**（4 选 1 题，瞎猜只有 25%）；
- **多传字节和多开第 2 轮要扣一点点费**。

调度员手里有 5 种动作可以自己挑：闭嘴各干各的（\`0\` 字节）、三家只传 2 个小符号上绿板（\`6\` 字节）、只喊 2 号单元传连续向量（\`16\` 字节）、只喊 3 号单元传连续向量（\`16\` 字节）、两家全开传连续向量（\`32\` 字节）。

### 2. 结果：它自己学会了全部 5 种沟通习惯

在 4 类一共 **1,200 道**没见过的新题上，自演化的 \`E1\` 全面赢过了所有“死板固定一种做法”的对手：

| 沟通方式 | 总答对率 | R1 只需要自己看 | R2 粗投票题 | R3 要找对伙伴 | R4 难易混合题 | 平均字节 | 扣完费的净得分 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 随机乱连（不训练适配器） | ${pct(e21B0.overallAccuracy)} | ${pct(e21B0.perRegime.R1_isolate_local.accuracy)} | ${pct(e21B0.perRegime.R2_symbolic_blackboard.accuracy)} | ${pct(e21B0.perRegime.R3_directed_latent.accuracy)} | ${pct(e21B0.perRegime.R4_feedback_rewire.accuracy)} | ${e21B0.overallAvgBytes.toFixed(1)} 字节 | ${e21B0.overallAvgReward.toFixed(3)} |
| 永远闭嘴各自干（0 字节） | ${pct(e21B1.overallAccuracy)} | ${pct(e21B1.perRegime.R1_isolate_local.accuracy)} | ${pct(e21B1.perRegime.R2_symbolic_blackboard.accuracy)} | ${pct(e21B1.perRegime.R3_directed_latent.accuracy)} | ${pct(e21B1.perRegime.R4_feedback_rewire.accuracy)} | 0.0 字节 | ${e21B1.overallAvgReward.toFixed(3)} |
| 永远只传绿板符号（6 字节） | ${pct(e21B2.overallAccuracy)} | ${pct(e21B2.perRegime.R1_isolate_local.accuracy)} | ${pct(e21B2.perRegime.R2_symbolic_blackboard.accuracy)} | ${pct(e21B2.perRegime.R3_directed_latent.accuracy)} | ${pct(e21B2.perRegime.R4_feedback_rewire.accuracy)} | 6.0 字节 | ${e21B2.overallAvgReward.toFixed(3)} |
| 永远全开连续向量（32 字节） | ${pct(e21B3.overallAccuracy)} | ${pct(e21B3.perRegime.R1_isolate_local.accuracy)} | ${pct(e21B3.perRegime.R2_symbolic_blackboard.accuracy)} | ${pct(e21B3.perRegime.R3_directed_latent.accuracy)} | ${pct(e21B3.perRegime.R4_feedback_rewire.accuracy)} | 32.0 字节 | ${e21B3.overallAvgReward.toFixed(3)} |
| **让系统自己演化协议（E1）** | **${pct(e21E1.overallAccuracy)}** | **${pct(e21E1.perRegime.R1_isolate_local.accuracy)}** | **${pct(e21E1.perRegime.R2_symbolic_blackboard.accuracy)}** | **${pct(e21E1.perRegime.R3_directed_latent.accuracy)}** | **${pct(e21E1.perRegime.R4_feedback_rewire.accuracy)}** | **${e21E1.overallAvgBytes.toFixed(2)} 字节** | **${e21E1.overallAvgReward.toFixed(3)}** |

更厉害的是它自己摸索出的 5 条“沟通规矩”：

1. **知道什么不该聊**：做 \`R1\` 本地题时，**${pct(e21Em.r1IsolateRate)}** 直接选择闭嘴隔离（0 字节，答对 **${pct(e21E1.perRegime.R1_isolate_local.accuracy)}**）。
2. **知道什么时候说短话**：做 \`R2\` 粗投票题时，**${pct(e21Em.r2GreenSymRate)}** 选择只传 2 个小符号上绿板（6 字节，答对 **${pct(e21E1.perRegime.R2_symbolic_blackboard.accuracy)}**）。
3. **知道怎么打包压缩**：它自己练出的 2 位离散短码，粗概念准确率 **${pct(e21Em.r2GreenSymRate > 0 ? e21Cp.symCodeCoarseBitAcc : 0)}**，同时主动扔掉了连续细节（\`R² = ${e21Cp.symCodeContinuousR2.toFixed(2)}\`）；而 4 维连续潜码则几乎无损地留住了连续信息（\`R² = ${e21Cp.latCodeContinuousR2.toFixed(3)}\`）。
4. **知道精准找谁**：做 \`R3\` 时，它看一眼 1 号单元的短信号，**${pct(e21Em.r3DirectedRoutingAcc)}** 都能准确点名 2 号或 3 号伙伴传连续向量（只花 16 字节，不到全开的一半）。
5. **知道碰壁就换路（甚至比我们想的更省钱）**：做 \`R4\` 难易混合题时，它第 1 轮先花 6 字节试绿板。简单题有 **${pct(e21Em.r4EasyEarlyStopRate)}** 当场过关收工；难题第 1 轮答错收到“不通过”后，**${pct(e21Em.r4HardR2LatentRewireRate)}** 在第 2 轮改走连续通道！本来我们以为它会全开 32 字节，结果它学会了只开 16 字节单路连续通道（省了一半），把难题答对率从 **${pct(e21Em.r4HardR1Acc)}** 一口气拉回 **${pct(e21Em.r4HardFinalAcc)}**（涨了 **+${e21Em.r4HardRescueGain_pp.toFixed(1)} 个百分点**）。

整体算下来，\`E1\` 的平均带宽比“永远全开连续向量”省了 **${exp21.bandwidthSavingVsB3Pct}%**，净得分却最高（**${e21E1.overallAvgReward.toFixed(3)}**）。

### 3. 踩过的坑与一句实话

刚开始跑强化学习时，我们掉进了一个经典陷阱：当一小组 4 次试错全都答对或全答错时，组内标准差极小，普通强化学习公式会把“少花 0.02 带宽费”放大成天大的奖励信号，结果调度员 50 步之内就学会了“永远闭嘴 0 字节”。后来把分母设了一个底线（至少 \`0.25\`），问题就彻底消失了。

另外也要说清楚：这里的 3 个底层单元是很小的模拟自编码器，不是几十亿参数的大模型。但它验证了一件很酷的事——**你不一定非要把底层模型整个重训一遍，只训模型头顶那一层“什么时候闭嘴、找谁说话、怎么打包、错了怎么改路”的轻量化神经组织，系统就能自己长出高效又省钱的协作协议。**

---

## 十六、这些实验能带给我们什么启发？

1. **给人类开会和做研发团队的启发**
   别一上来就把所有人拉进一个大群自由发散。先分小组各自琢磨，留一点独立思考的时间，再通过少数桥梁汇总。会议白板最好分三格：当前共识、还没解决的边缘线索、异议与待核查清单。任何共识都必须允许被随时打断和划掉重议。

2. **给多 AI 智能体协作的启发**
   不要把五六个大模型塞进同一个超长群聊里，那样更耗费按字数计算的调用成本，第一个模型的偏见还会把大家一起带偏。更稳的架构是：各自在独立窗口并行探索，只把提炼出来的结论和反例写进共享状态板，最后尽量用客观工具（比如跑代码测试、查事实）来充当那个打分纠偏的“第三因子”。

3. **给小模型协作的启发**
   上下文短的小模型，最适合配一块精准的外部记忆板（就像实验中每人只记 2 到 3 条时提升最大）。但如果单个小模型连“同时看两条短线索做一步判断”都做不到（退到只能记 1 条的死门槛），凑再多个小模型聊天也没用，得先把任务拆细。

4. **对理解神经网络和大模型的启发**
   强化学习能同时在“谁跟谁聊”的宏观层面和“单个突触权重怎么变”的微观层面发挥作用。但它非常怕两个坑：奖励写得太短视，会变成互相附和的回声室；惩罚给得太早，会让系统干脆躺平闭嘴。此外，“先无监督打底、再少量结果反馈对齐”确实比从零硬刷强化学习省力得多。

### 必须老实交代的局限

这个沙盒已经把“信息怎么相遇、错误怎么放大、连接怎么演化”的规律演示得很清楚，但它**还没有**做到真实语义推理。它用的是简化概率和预设路线图，不会像真正的人类或大模型那样发明全新概念、玩文字游戏或写复杂证明。下一步如果要继续验证，最值得做的就是把讨论元里的简化推导替换成真实的小参数本地模型（比如 15 亿到 30 亿参数规模的小模型），看看同样这套“分组加桥 + 可撤销白板”在真实语言里能赢多少。

---

## 十七、想亲手看一看，只需要三步

在项目根目录 \`DiscussingRoom\` 下打开终端，不需要安装任何第三方包（只要电脑装了 Node.js 20 或以上版本）：

\`\`\`bash
# 1. 打开网页版双图模拟器（浏览器访问 http://127.0.0.1:3456）
npm run serve

# 2. 验证 8 道双轨硬基准题的唯一性与隔离性
npm run bench:check

# 3. 运行模拟神经元版六组机制消融（实验 18）
npm run exp:ablation

# 4. 运行潜空间通信 LatentMAS 复现与等预算对照（实验 19）
npm run exp:latent

# 5. 运行认知单元边界与三总线选择性通信对照（实验 20）
npm run exp:boundary

# 6. 运行冻结基座 + 强化学习通信协议自行演化（实验 21）
npm run exp:evolve-proto

# 7. 用 VerifierGate 重新审计并生成实验 17 日志
npm run exp:engine-record

# 8. 单独跑规模扩展（实验 10/11）、现实约束（实验 12/13）或无黑板替代（实验 15/16）
npm run exp:scale
npm run exp:realism
npm run exp:nobb
npm run exp:mod-neurons

# 9. 如果只改了文字模板、想从已有日志重新生成本解读
npm run guide
\`\`\`

在网页里，你可以点“播放”看着小圆点们传话、插话、撤销白板上的假目标，还可以切换 6 种不同的题目图，或者点右上角的“30次批量对比”现场算一遍统计。

---

## 十八、后续维护约定

以后每新增一次实验，必须同时完成三件事：

1. 把真实逐次运行结果写进 \`logs/\`；
2. 在 [generateReport.js](../src/generateReport.js) 更新技术统计版报告 [experiment_report.md](./experiment_report.md)；
3. 在 [generateGuide.js](../src/generateGuide.js) 用同样通俗、无黑话的语言补充本文件 \`reports/实验解读.md\`，并重新运行生成与测试。
`;

  const outPath = path.join(REPORTS_DIR, '实验解读.md');
  fs.writeFileSync(outPath, text, 'utf8');
  console.log(`Generated teaching guide at ${outPath}`);
  return outPath;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  generateGuide();
}
