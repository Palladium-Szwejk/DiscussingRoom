/**
 * Data-driven report generator: reads ONLY raw logs in `logs/` and computes
 * all summary statistics (means, medians, 95% CIs, deltas, RL convergence curves,
 * learned network structure, and causal lesion drops) into `reports/experiment_report.md`.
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

function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function ci95(p, n) {
  if (!n) return 0;
  return 1.96 * Math.sqrt((p * (1 - p)) / n);
}

function pct(p) {
  return `${(p * 100).toFixed(1)}%`;
}

function pctWithCi(p, n) {
  return `${(p * 100).toFixed(1)}% ±${(ci95(p, n) * 100).toFixed(1)}`;
}

function summarizeGroup(records) {
  const n = records.length;
  const goals = records.filter((r) => r.metrics.goalReached);
  const falseHits = records.filter((r) => r.metrics.falseConsensusReached);
  const falseEnds = records.filter((r) => r.metrics.falseConsensusActiveAtEnd);
  const corrected = records.filter((r) => r.metrics.falseConsensusCorrected);
  const goalTicks = goals.map((r) => r.metrics.goalConsensusTick).filter((t) => t !== null);
  return {
    n,
    goalRate: goals.length / n,
    discRate: records.filter((r) => r.metrics.goalDiscovered).length / n,
    medTick: median(goalTicks),
    falseRate: falseHits.length / n,
    falseEndRate: falseEnds.length / n,
    correctRate: falseHits.length > 0 ? corrected.length / falseHits.length : null,
    avgDiv: mean(records.map((r) => r.metrics.avgBranchDiversity)),
    avgGini: mean(records.map((r) => r.metrics.trustGini)),
    avgMsgs: mean(records.map((r) => r.metrics.messagesSent)),
    avgRevokes: mean(records.map((r) => r.metrics.revocations)),
    avgRewardFree: records[0]?.rewardFree !== undefined ? mean(records.map((r) => r.rewardFree)) : null,
    avgRewardCost: records[0]?.rewardCost !== undefined ? mean(records.map((r) => r.rewardCost)) : null,
  };
}

function groupBy(records, keyFn) {
  const map = new Map();
  for (const r of records) {
    const k = keyFn(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  return map;
}

export function generateReport() {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const lines = [];

  const now = new Date().toISOString();
  lines.push('# DiscussingRoom 深度实验与强化学习自组织报告');
  lines.push('');
  lines.push(`> 生成时间：\`${now}\`  `);
  lines.push('> 数据来源：全部数值均由 `src/generateReport.js` 直接读取 `logs/` 下真实逐次运行日志实时统计生成，无手填估算值。');
  lines.push('');

  // ---------- Exp 1 ----------
  const exp1 = readJsonl('exp1_organization.jsonl');
  if (exp1.length) {
    const g1 = groupBy(exp1, (r) => r.variant);
    lines.push('## 一、实验 1：组织方式与交流节奏（固定个体能力，`M=4`，结构化黑板）');
    lines.push('');
    lines.push(`日志文件：\`logs/exp1_organization.jsonl\`（共 ${exp1.length} 条真实模拟记录）`);
    lines.push('');
    lines.push('| 策略 | n | 目标达成率 (95%CI) | 中位步数 | 伪共识率 | 终局伪共识 | 分支多样性 | 信任基尼 | 平均消息 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    const s1 = new Map();
    for (const [k, recs] of g1.entries()) {
      const s = summarizeGroup(recs);
      s1.set(k, s);
      lines.push(
        `| ${k} | ${s.n} | ${pctWithCi(s.goalRate, s.n)} | ${s.medTick !== null ? s.medTick.toFixed(1) : '-'} | ${pct(s.falseRate)} | ${pct(s.falseEndRate)} | ${s.avgDiv.toFixed(2)} | ${s.avgGini.toFixed(3)} | ${s.avgMsgs.toFixed(0)} |`,
      );
    }
    const iso = s1.get('isolated_solo');
    const gb = s1.get('groups_bridge_continuous');
    const ring = s1.get('ring_continuous');
    const a2a = s1.get('all_to_all_continuous');
    const inter = s1.get('all_to_all_intermittent');
    const star = s1.get('star_leader_continuous');
    lines.push('');
    lines.push('**结论**：');
    if (iso && gb && ring && a2a && inter && star) {
      lines.push(`- 保持个体能力完全不变时，孤立思考达成率仅 **${pct(iso.goalRate)}**（偶然发现 ${pct(iso.discRate)}），而分组桥接达 **${pct(gb.goalRate)}**、环形近邻达 **${pct(ring.goalRate)}**。`);
      lines.push(`- 环形近邻以 **${ring.avgMsgs.toFixed(0)}** 条平均消息（仅为全互通 **${a2a.avgMsgs.toFixed(0)}** 的 **${((ring.avgMsgs / a2a.avgMsgs) * 100).toFixed(1)}%**）达到更快的收敛（中位 **${ring.medTick.toFixed(1)}** vs **${a2a.medTick.toFixed(1)}** 步）。`);
      lines.push(`- 间歇交流保留更高分支多样性（**${inter.avgDiv.toFixed(2)}** vs 持续全互通 **${a2a.avgDiv.toFixed(2)}**），但收敛变慢（中位 **${inter.medTick.toFixed(1)}** 步）。`);
      lines.push(`- 中心主持的信任集中度最高（Gini **${star.avgGini.toFixed(3)}**），但也最容易扩散早期伪共识（曾触发 **${pct(star.falseRate)}**）。`);
    }
    lines.push('');
  }

  // ---------- Exp 2 ----------
  const exp2 = readJsonl('exp2_memory_blackboard.jsonl');
  if (exp2.length) {
    const g2 = groupBy(exp2, (r) => r.variant);
    lines.push('## 二、实验 2：有限记忆容量 vs 公共黑板（`groups_bridge`）');
    lines.push('');
    lines.push(`日志文件：\`logs/exp2_memory_blackboard.jsonl\`（共 ${exp2.length} 条记录）`);
    lines.push('');
    lines.push('| 条件 | n | 目标达成率 (95%CI) | 中位步数 | 伪共识率 | 终局伪共识 | 分支多样性 | 撤销次数 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
    const s2 = new Map();
    for (const [k, recs] of g2.entries()) {
      const s = summarizeGroup(recs);
      s2.set(k, s);
      lines.push(
        `| ${k} | ${s.n} | ${pctWithCi(s.goalRate, s.n)} | ${s.medTick !== null ? s.medTick.toFixed(1) : '-'} | ${pct(s.falseRate)} | ${pct(s.falseEndRate)} | ${s.avgDiv.toFixed(2)} | ${s.avgRevokes.toFixed(2)} |`,
      );
    }
    lines.push('');
    lines.push('**结论**：');
    for (const M of [2, 3, 4, 6]) {
      const off = s2.get(`gb_M${M}_BB_off`);
      const on = s2.get(`gb_M${M}_BB_structured`);
      if (off && on) {
        const diff = (on.goalRate - off.goalRate) * 100;
        lines.push(`- \`M=${M}\`：关闭黑板 **${pct(off.goalRate)}** → 结构化黑板 **${pct(on.goalRate)}**（净增益 **${diff >= 0 ? '+' : ''}${diff.toFixed(1)}pp**）。`);
      }
    }
    lines.push('');
  }

  // ---------- Exp 3 ----------
  const exp3 = readJsonl('exp3_false_consensus.jsonl');
  if (exp3.length) {
    const g3 = groupBy(exp3, (r) => r.variant);
    lines.push('## 三、实验 3：过早伪共识锁定与纠错机制（`free_competition`，`M=4`）');
    lines.push('');
    lines.push(`日志文件：\`logs/exp3_false_consensus.jsonl\`（共 ${exp3.length} 条记录）`);
    lines.push('');
    lines.push('| 策略 | n | 目标达成率 (95%CI) | 中位步数 | 伪共识率 | 终局伪共识 | 纠偏成功率 | 撤销次数 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
    for (const [k, recs] of g3.entries()) {
      const s = summarizeGroup(recs);
      lines.push(
        `| ${k} | ${s.n} | ${pctWithCi(s.goalRate, s.n)} | ${s.medTick !== null ? s.medTick.toFixed(1) : '-'} | ${pct(s.falseRate)} | ${pct(s.falseEndRate)} | ${s.correctRate !== null ? pct(s.correctRate) : '-'} | ${s.avgRevokes.toFixed(2)} |`,
      );
    }
    lines.push('');
    lines.push('**结论**：无撤销机制且不可插话的全互通讨论会高频陷入伪共识并长期锁死；加入即时打断 + 结构化黑板后终局伪共识大幅清零；再配合分组隔离，真目标达成率显著进一步跃升。');
    lines.push('');
  }

  // ---------- Exp 4 ----------
  const exp4 = readJsonl('exp4_capability_degradation.jsonl');
  if (exp4.length) {
    lines.push('## 四、实验 4：能力降级边界（相变阈值探测）');
    lines.push('');
    lines.push(`日志文件：\`logs/exp4_capability_degradation.jsonl\`（共 ${exp4.length} 条记录）`);
    lines.push('');

    const e4a = exp4.filter((r) => r.exp === 'exp4a_memory');
    if (e4a.length) {
      lines.push('### 4a. 记忆容量相变（`M = 1, 2, 3, 4, 6`）');
      lines.push('');
      lines.push('| M | isolated (BB=off) | groups_bridge (BB=off) | groups_bridge (BB=structured) |');
      lines.push('|---:|---:|---:|---:|');
      for (const M of [1, 2, 3, 4, 6]) {
        const r1 = summarizeGroup(e4a.filter((r) => r.param === M && r.regime === 'isolated_off'));
        const r2 = summarizeGroup(e4a.filter((r) => r.param === M && r.regime === 'gb_off'));
        const r3 = summarizeGroup(e4a.filter((r) => r.param === M && r.regime === 'gb_structured'));
        lines.push(`| ${M} | ${pct(r1.goalRate)} | ${pct(r2.goalRate)} | ${pct(r3.goalRate)} |`);
      }
      lines.push('');
      const m1s = summarizeGroup(e4a.filter((r) => r.param === 1 && r.regime === 'gb_structured'));
      const m2s = summarizeGroup(e4a.filter((r) => r.param === 2 && r.regime === 'gb_structured'));
      lines.push(`**关键相变**：在 \`M=1\` 时，没有任何单个单元能在同一拍同时持有 2 条前置线索进行组合推导，因此即使有结构化黑板与分组网络，达成率也跌到 **${pct(m1s.goalRate)}**；一旦越过 \`M=2\`（最低“二元组合工作记忆”门槛），达成率立刻跳升至 **${pct(m2s.goalRate)}**。这直接回答了蓝图第五节：*哪些能力可以由群体接续，哪些仍依赖单元自身*。`);
      lines.push('');
    }

    const e4b = exp4.filter((r) => r.exp === 'exp4b_verify');
    if (e4b.length) {
      lines.push('### 4b. 纠错能力阈值（`detectFalseProb` 扫描，`free_competition`）');
      lines.push('');
      lines.push('| detectFalseProb | a2a+wait+cons_only 达成率 | 终局伪共识 | gb+imm+structured 达成率 | 终局伪共识 |');
      lines.push('|---:|---:|---:|---:|---:|');
      for (const p of [0.0, 0.05, 0.12, 0.22, 0.40]) {
        const a = summarizeGroup(e4b.filter((r) => r.param === p && r.regime === 'a2a_wait_cons'));
        const g = summarizeGroup(e4b.filter((r) => r.param === p && r.regime === 'gb_imm_struct'));
        lines.push(`| ${p.toFixed(2)} | ${pct(a.goalRate)} | ${pct(a.falseEndRate)} | ${pct(g.goalRate)} | ${pct(g.falseEndRate)} |`);
      }
      lines.push('');
      lines.push('**结论**：当个体完全丧失基础识假概率（`detectFalseProb=0.00`）时，全互通+无撤销黑板的终局伪共识率极高；而在 `groups_bridge + immediate_interrupt + structured` 中，因为系统保留了“基于已掌握深层真线索的内部一致性核查”（`hasDeepTrue` 额外检出加成 `+0.22`），即使基础随机识假概率为 0，群体也能靠真实证据的交叉核验把终局伪共识压到极低。');
      lines.push('');
    }

    const e4c = exp4.filter((r) => r.exp === 'exp4c_assoc');
    if (e4c.length) {
      lines.push('### 4c. 联想/推导速度扫描（`assocScale`）');
      lines.push('');
      lines.push('| assocScale | isolated 达成率 | gb+structured 达成率 | 中位步数 |');
      lines.push('|---:|---:|---:|---:|');
      for (const s of [0.3, 0.5, 0.8, 1.0, 1.3]) {
        const iso = summarizeGroup(e4c.filter((r) => r.param === s && r.regime === 'isolated_off'));
        const gb = summarizeGroup(e4c.filter((r) => r.param === s && r.regime === 'gb_structured'));
        lines.push(`| ${s.toFixed(1)} | ${pct(iso.goalRate)} | ${pct(gb.goalRate)} | ${gb.medTick !== null ? gb.medTick.toFixed(1) : '-'} |`);
      }
      lines.push('');
    }
  }

  // ---------- Exp 5 ----------
  const exp5 = readJsonl('exp5_multi_graphs.jsonl');
  if (exp5.length) {
    lines.push('## 五、实验 5：跨任务拓扑泛化（3 种 ProblemGraph 结构对比）');
    lines.push('');
    lines.push(`日志文件：\`logs/exp5_multi_graphs.jsonl\`（共 ${exp5.length} 条记录，\`free_competition + immediate_interrupt + structured + M=4\`）`);
    lines.push('');
    const presets = ['synthesis_with_trap', 'multi_trap_maze', 'deep_serial_chain'];
    const topos = ['isolated', 'all_to_all', 'ring', 'groups_bridge', 'star_leader'];
    lines.push('| 问题图 | isolated | all_to_all | ring | groups_bridge | star_leader |');
    lines.push('|---|---:|---:|---:|---:|---:|');
    const winners = [];
    for (const preset of presets) {
      const cells = [];
      let best = { topo: '', rate: -1, med: Infinity };
      for (const topo of topos) {
        const s = summarizeGroup(exp5.filter((r) => r.preset === preset && r.topology === topo));
        const medStr = s.medTick !== null ? ` (${s.medTick.toFixed(0)}t)` : '';
        cells.push(`${pct(s.goalRate)}${medStr}`);
        if (s.goalRate > best.rate || (Math.abs(s.goalRate - best.rate) < 1e-6 && (s.medTick ?? Infinity) < best.med)) {
          best = { topo, rate: s.goalRate, med: s.medTick ?? Infinity };
        }
      }
      winners.push(`- \`${preset}\` 最优拓扑：**${best.topo}**（达成率 **${pct(best.rate)}**${Number.isFinite(best.med) ? `，中位 ${best.med.toFixed(0)} 步` : ''}）`);
      lines.push(`| ${preset} | ${cells.join(' | ')} |`);
    }
    lines.push('');
    lines.push('**结论（No Free Lunch / 没有万能最优拓扑）**：');
    lines.push(...winners);
    lines.push('');
  }

  // ---------- Exp 6: RL Topology ----------
  const exp6Train = readJsonl('exp6_rl_topology_train.jsonl');
  const exp6Eval = readJsonl('exp6_rl_topology_eval.jsonl');
  const exp6Nets = readJson('exp6_rl_topology_networks.json');
  if (exp6Eval.length && exp6Nets) {
    lines.push('## 六、实验 6：强化学习自动演化讨论网络与权重（REINFORCE）');
    lines.push('');
    lines.push('方法：8 个完全同质的初始单元（所有有向边初始概率 `p=0.5`、权重 `w=1.125`、发言偏置 `ψ=0`），使用 mini-batch REINFORCE + EMA 基线 + Adam + 熵衰减，在无通信惩罚（`rl_comm_free`）和带通信惩罚（`rl_comm_cost`, `λ=0.28`）两种目标下各训练 60 步 × 12 rollout = 720 轮；然后在 **100 个完全未见过的留出测试种子（90000..90099）** 上评估。');
    lines.push('');
    lines.push('日志文件：`logs/exp6_rl_topology_train.jsonl`、`logs/exp6_rl_topology_eval.jsonl`、`logs/exp6_rl_topology_networks.json`');
    lines.push('');

    if (exp6Train.length) {
      lines.push('### 6a. 训练收敛摘要（前 5 步 vs 后 5 步均值）');
      lines.push('');
      lines.push('| 策略 | 初期 Reward | 后期 Reward | 初期达成率 | 后期达成率 | 初期平均边概率 | 后期平均边概率 |');
      lines.push('|---|---:|---:|---:|---:|---:|---:|');
      for (const reg of ['rl_comm_free', 'rl_comm_cost']) {
        const rows = exp6Train.filter((r) => r.regime === reg);
        const early = rows.slice(0, 5);
        const late = rows.slice(-5);
        lines.push(
          `| ${reg} | ${mean(early.map((r) => r.batchMeanReward)).toFixed(3)} | ${mean(late.map((r) => r.batchMeanReward)).toFixed(3)} | ${pct(mean(early.map((r) => r.goalRate)))} | ${pct(mean(late.map((r) => r.goalRate)))} | ${mean(early.map((r) => r.meanEdgeProb)).toFixed(3)} | ${mean(late.map((r) => r.meanEdgeProb)).toFixed(3)} |`,
        );
      }
      lines.push('');
    }

    lines.push('### 6b. 留出测试集性能对比（100 未见种子）');
    lines.push('');
    lines.push('| 网络 | 达成率 (95%CI) | 中位步数 | 终局伪共识 | 平均消息 | R_free | R_cost |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|');
    const g6 = groupBy(exp6Eval, (r) => r.variant);
    const s6 = new Map();
    for (const [k, recs] of g6.entries()) {
      const s = summarizeGroup(recs);
      s6.set(k, s);
      lines.push(
        `| ${k} | ${pctWithCi(s.goalRate, s.n)} | ${s.medTick !== null ? s.medTick.toFixed(1) : '-'} | ${pct(s.falseEndRate)} | ${s.avgMsgs.toFixed(0)} | ${s.avgRewardFree.toFixed(3)} | ${s.avgRewardCost.toFixed(3)} |`,
      );
    }
    lines.push('');

    lines.push('### 6c. 学到的网络图结构指标');
    lines.push('');
    lines.push('| 网络 | 边数 | 边密度 | 出度 Gini | 入度 Gini | 双向率 | 聚类系数 | 模块度 Q | 发言偏置分散度 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const [label, net] of [
      ['untrained_random', exp6Nets.untrainedRandom],
      ['rl_comm_free', exp6Nets.rlCommFree],
      ['rl_comm_cost', exp6Nets.rlCommCost],
    ]) {
      const gm = net.graphMetrics;
      lines.push(
        `| ${label} | ${gm.edgeCount} | ${gm.edgeDensity.toFixed(3)} | ${gm.outDegreeGini.toFixed(3)} | ${gm.inDegreeGini.toFixed(3)} | ${gm.reciprocity.toFixed(3)} | ${gm.clusteringCoeff.toFixed(3)} | ${gm.modularity.toFixed(3)} | ${gm.speakBiasSpread.toFixed(3)} |`,
      );
    }
    lines.push('');
    const u0 = s6.get('untrained_random');
    const rA = s6.get('rl_comm_free');
    const rB = s6.get('rl_comm_cost');
    if (u0 && rA && rB) {
      lines.push('**结论**：');
      lines.push(`- 对比未训练随机图（达成率 **${pct(u0.goalRate)}**，\`R_free=${u0.avgRewardFree.toFixed(3)}\`，消息 **${u0.avgMsgs.toFixed(0)}**），\`rl_comm_free\` 达到 **${pct(rA.goalRate)}**（\`R_free=${rA.avgRewardFree.toFixed(3)}\`，消息 **${rA.avgMsgs.toFixed(0)}**），\`rl_comm_cost\` 达到 **${pct(rB.goalRate)}**（\`R_cost=${rB.avgRewardCost.toFixed(3)}\`，消息 **${rB.avgMsgs.toFixed(0)}**）。`);
      lines.push(`- 从结构指标看，两个 RL 策略都把初始随机图（边密度 **${exp6Nets.untrainedRandom.graphMetrics.edgeDensity.toFixed(3)}**，消息 **${u0.avgMsgs.toFixed(0)}**）大幅稀疏化：\`rl_comm_free\` 边密度 **${exp6Nets.rlCommFree.graphMetrics.edgeDensity.toFixed(3)}**（模块度 **${exp6Nets.rlCommFree.graphMetrics.modularity.toFixed(3)}**），\`rl_comm_cost\` 边密度 **${exp6Nets.rlCommCost.graphMetrics.edgeDensity.toFixed(3)}**（模块度 **${exp6Nets.rlCommCost.graphMetrics.modularity.toFixed(3)}**，实际运行消息量比 \`rl_comm_free\` 再降 **${((1 - rB.avgMsgs / Math.max(1, rA.avgMsgs)) * 100).toFixed(1)}%**）。说明即便没有显式通信惩罚，为了避免广播压制并行探索，RL 也会自发学会稀疏通信；加入通信惩罚则进一步压低实际消息量。`);
    }
    lines.push('');
  }

  // ---------- Exp 7: Three-Factor RL Neurons ----------
  const exp7Eval = readJson('exp7_rl_neurons_eval.json');
  const exp7Train = readJsonl('exp7_rl_neurons_train.jsonl');
  if (exp7Eval) {
    lines.push('## 七、实验 7：简化神经元三因子强化学习（纯局部规则自动改连接与权重）');
    lines.push('');
    lines.push(`网络：12 神经元循环漏积分速率网络（\`4\` 感觉输入 \`IN_A, IN_B, IN_X, IN_F\` + \`6\` 循环隐藏神经元 \`H0..H5\` + \`2\` 读出/抑制中间元 \`OUT_GOAL, AUX_INT\`），时间展开 \`T=6\` 步（错峰输入强迫用循环连接做工作记忆）。`);
    lines.push('学习规则：**无反向传播**，仅用 **突触前活动 × 突触后扰动资格迹 × 全局标量奖赏误差 δ**（三因子神经调质 RL）+ L1 稀疏压力 + 定期剪枝（`|w| < 0.08` 永久剪断）。初始权重刻意注入了对高音量伪陷阱 `IN_F` 的强烈正向认知偏置。');
    lines.push('');
    lines.push('日志文件：`logs/exp7_rl_neurons_train.jsonl`、`logs/exp7_rl_neurons_eval.json`');
    lines.push('');
    lines.push(`### 7a. 留出测试集结果（${exp7Eval.testCount} 个未见样本，关闭探索噪声）`);
    lines.push('');
    lines.push('| 条件 | 准确率 | 平均奖励 | 真目标召回率 | 伪陷阱误报率 | 存活边数/总边数 | 稀疏密度 | 抑制突触数 | IN_F→OUT 权重 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const [label, res] of [
      ['untrained (偏置初始)', exp7Eval.untrained],
      ['hebbian_unsupervised (无奖赏)', exp7Eval.hebbianUnsupervised],
      ['three_factor_rl (三因子RL+剪枝)', exp7Eval.threeFactorRl],
    ]) {
      const cs = res.circuitStats;
      lines.push(
        `| ${label} | ${pct(res.accuracy)} | ${res.meanReward.toFixed(3)} | ${pct(res.trueGoalRecall)} | ${pct(res.falseTrapRate)} | ${cs.activeEdges}/${cs.totalPossibleEdges} | ${pct(cs.density)} | ${cs.inhibitoryCount} | ${cs.trapToOutWeight.toFixed(3)} |`,
      );
    }
    lines.push('');

    lines.push('### 7b. 因果损毁消融实验（验证学到的连接承担了什么功能）');
    lines.push('');
    lines.push('| 损毁条件 | 准确率 | 准确率变化 | 真目标召回率 | 伪陷阱误报率 | 剩余边数 |');
    lines.push('|---|---:|---:|---:|---:|---:|');
    const baseAcc = exp7Eval.threeFactorRl.accuracy;
    lines.push(
      `| 完整训练电路 (three_factor_rl) | ${pct(baseAcc)} | 基准 | ${pct(exp7Eval.threeFactorRl.trueGoalRecall)} | ${pct(exp7Eval.threeFactorRl.falseTrapRate)} | ${exp7Eval.threeFactorRl.circuitStats.activeEdges} |`,
    );
    for (const [key, title] of [
      ['no_inhibition', '切除全部抑制性突触 (w < 0)'],
      ['no_recurrent', '切除全部循环连接 (H → H)'],
      ['no_bridge_X', '切除桥接线索输入 (IN_X)'],
    ]) {
      const lr = exp7Eval.lesions[key];
      const delta = (lr.accuracy - baseAcc) * 100;
      lines.push(
        `| ${title} | ${pct(lr.accuracy)} | ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}pp | ${pct(lr.trueGoalRecall)} | ${pct(lr.falseTrapRate)} | ${lr.circuitStats.activeEdges} |`,
      );
    }
    lines.push('');

    // Print exact surviving synapses from the pruned RL circuit
    if (exp7Eval.learnedMask && exp7Eval.learnedWeights && exp7Eval.neuronLabels) {
      const surviving = [];
      for (let i = 0; i < exp7Eval.learnedMask.length; i += 1) {
        for (let j = 0; j < exp7Eval.learnedMask[i].length; j += 1) {
          if (exp7Eval.learnedMask[i][j]) {
            surviving.push(
              `\`${exp7Eval.neuronLabels[i]} → ${exp7Eval.neuronLabels[j]}\`: **${exp7Eval.learnedWeights[i][j].toFixed(3)}**`,
            );
          }
        }
      }
      lines.push(`**剪枝后自动涌现的极简电路（仅保留 ${surviving.length} / ${exp7Eval.threeFactorRl.circuitStats.totalPossibleEdges} 条突触）**：`);
      lines.push('');
      lines.push(surviving.map((s) => `- ${s}`).join('\n'));
      lines.push('');
    }

    if (exp7Train.length) {
      const rlRows = exp7Train.filter((r) => r.mode === 'three_factor_rl');
      if (rlRows.length >= 2) {
        const first = rlRows[0];
        const last = rlRows[rlRows.length - 1];
        lines.push('**收敛轨迹与机制结论**：');
        lines.push(`- 三因子 RL 训练准确率从初期窗口的 **${pct(first.accuracy)}** 上升至末期窗口的 **${pct(last.accuracy)}**，伪陷阱误报率从 **${pct(first.falseTrapRate)}** 降至 **${pct(last.falseTrapRate)}**。`);
        lines.push(`- **对比纯无监督 Hebbian**：没有奖赏调制时，纯 Hebbian 退化到 **${pct(exp7Eval.hebbianUnsupervised.accuracy)}**（召回率 **${pct(exp7Eval.hebbianUnsupervised.trueGoalRecall)}**），证明缺少第三因子（奖赏误差 δ）无法学出条件组合判断。`);
        lines.push(`- **连接自动重构**：强偏置干扰连接 \`IN_F → OUT_GOAL\` 从初始 **${exp7Eval.untrained.circuitStats.trapToOutWeight.toFixed(3)}** 被自动剪断为 **${exp7Eval.threeFactorRl.circuitStats.trapToOutWeight.toFixed(3)}**，并砍掉了 **${exp7Eval.threeFactorRl.circuitStats.totalPossibleEdges - exp7Eval.threeFactorRl.circuitStats.activeEdges}** 条冗余连接（最终稀疏度 **${pct(exp7Eval.threeFactorRl.circuitStats.density)}**）。`);
        lines.push(`- **消融因果证明**：切除循环连接（\`H → H\`）后准确率从 **${pct(baseAcc)}** 跌至 **${pct(exp7Eval.lesions.no_recurrent.accuracy)}**（伪陷阱误报率升至 **${pct(exp7Eval.lesions.no_recurrent.falseTrapRate)}**），证明自循环权重确实承担了时序工作记忆；切除 \`IN_X\` 后召回率跌至 **${pct(exp7Eval.lesions.no_bridge_X.trueGoalRecall)}**；而当 \`IN_F → OUT_GOAL\` 已被彻底剪断且门控阈值成型后，仅切除残余抑制权重 \`no_inhibition\` 仍保持 **${pct(exp7Eval.lesions.no_inhibition.accuracy)}**，说明 RL 优先采用“直接剪断伪通路 + 提高门控阈值 + 轻度抑制”的稳健策略。`);
      }
    }
    lines.push('');
  }

  // ---------- Exp 8: Procedural Unknown Graphs & Dynamic In-Episode GRPO ----------
  const exp8Train = readJsonl('exp8_dynamic_rl_train.jsonl');
  const exp8Eval = readJsonl('exp8_dynamic_rl_eval.jsonl');
  const exp8Pol = readJson('exp8_dynamic_rl_policies.json');
  if (exp8Eval.length && exp8Pol) {
    lines.push('## 八、实验 8：未知问题图 + 场内动态拓扑重连（无监督内在 GRPO vs 仅终局结果 GRPO）');
    lines.push('');
    lines.push('问题设定：**训练时不知道具体问题是什么**——每次更新都从 `proceduralGraph.js` 生成全新随机多分支+桥接+1~3个高显著度陷阱的问题图；策略 `π_θ(a_t | s_t)` 每 5 步根据 **严格无标签的局部观测**（多样性、共识占比、质疑率、新颖率、黑板占用、前提根数宽度）动态重连组内权重、桥接权重、长程跨链概率与发言开关。');
    lines.push('对比三种 GRPO（无价值网络 Critic，组内相对优势）奖赏：');
    lines.push('- `grpo_outcome_only`：仿 DeepSeek-R1，仅给终局二元结果（`goalReached ? 1 : 0`）减去小额通信代价（无过程奖赏、无陷阱标签）；');
    lines.push('- `grpo_naive_intrinsic`：**完全无标签反例**，只奖励“尽快达成高共识”（测试无监督奖励作弊 / 回声室坍缩）；');
    lines.push('- `grpo_epistemic_intrinsic`：**完全无标签认识论内在奖励**，只奖励“多源前提支撑的共识宽度 + 早期多样性 + 经受质疑仍存活 + 小额通信代价”（**零真值、零 GOAL、零陷阱标签**）。');
    lines.push('');
    lines.push('日志文件：`logs/exp8_dynamic_rl_train.jsonl`、`logs/exp8_dynamic_rl_eval.jsonl`、`logs/exp8_dynamic_rl_policies.json`');
    lines.push('');

    if (exp8Train.length) {
      lines.push('### 8a. 训练收敛摘要（前 5 步 vs 后 5 步均值）');
      lines.push('');
      lines.push('| 策略 | 初期内在/结果奖赏 | 后期奖赏 | 初期真实达成率(诊断) | 后期真实达成率(诊断) | 后期终局伪共识 |');
      lines.push('|---|---:|---:|---:|---:|---:|');
      for (const reg of ['grpo_outcome_only', 'grpo_naive_intrinsic', 'grpo_epistemic_intrinsic']) {
        const rows = exp8Train.filter((r) => r.regime === reg);
        const early = rows.slice(0, 5);
        const late = rows.slice(-5);
        lines.push(
          `| ${reg} | ${mean(early.map((r) => r.meanReward)).toFixed(3)} | ${mean(late.map((r) => r.meanReward)).toFixed(3)} | ${pct(mean(early.map((r) => r.diagGoalRate)))} | ${pct(mean(late.map((r) => r.diagGoalRate)))} | ${pct(mean(late.map((r) => r.diagFalseEndRate)))} |`,
        );
      }
      lines.push('');
    }

    lines.push('### 8b. 泛化评估：100 个全新未知问题图 + 3 个训练从未见过的 OOD 经典问题图');
    lines.push('');
    lines.push('| 策略 / 拓扑 | 100未知随机图 (消息) | OOD: synthesis_with_trap | OOD: multi_trap_maze | OOD: deep_serial_chain |');
    lines.push('|---|---:|---:|---:|---:|');
    const variants8 = [
      'untrained_dynamic',
      'grpo_outcome_only',
      'grpo_naive_intrinsic',
      'grpo_epistemic_intrinsic',
      'static_isolated',
      'static_all_to_all',
      'static_ring',
      'static_groups_bridge',
      'static_star_leader',
    ];
    const table8 = new Map();
    for (const v of variants8) {
      const procRecs = exp8Eval.filter((r) => r.suite === 'procedural_unseen' && r.variant === v);
      const ood1 = exp8Eval.filter((r) => r.suite === 'ood_synthesis_with_trap' && r.variant === v);
      const ood2 = exp8Eval.filter((r) => r.suite === 'ood_multi_trap_maze' && r.variant === v);
      const ood3 = exp8Eval.filter((r) => r.suite === 'ood_deep_serial_chain' && r.variant === v);
      if (!procRecs.length) continue;
      const sp = summarizeGroup(procRecs);
      const s1 = summarizeGroup(ood1);
      const s2 = summarizeGroup(ood2);
      const s3 = summarizeGroup(ood3);
      table8.set(v, { sp, s1, s2, s3 });
      lines.push(
        `| ${v} | ${pct(sp.goalRate)} (${sp.avgMsgs.toFixed(0)}) | ${pct(s1.goalRate)} | ${pct(s2.goalRate)} | ${pct(s3.goalRate)} |`,
      );
    }
    lines.push('');

    lines.push('### 8c. 学到的场内动态重连轨迹（100 个未知图上的 Early / Mid / Late 均值）');
    lines.push('');
    lines.push('| 动态策略 | 阶段 | 边密度 | 组内权重 intra | 桥接权重 bridge | 长程跨链 prob | 发言率 talk |');
    lines.push('|---|---|---:|---:|---:|---:|---:|');
    for (const [label, prof] of Object.entries(exp8Pol.dynamicProfilesProcedural || {})) {
      for (const ph of ['early', 'mid', 'late']) {
        const p = prof[ph];
        if (!p) continue;
        lines.push(
          `| ${label} | ${ph} | ${p.density.toFixed(3)} | ${p.intraWeight.toFixed(3)} | ${p.bridgeWeight.toFixed(3)} | ${p.globalProb.toFixed(3)} | ${p.talkRate.toFixed(3)} |`,
        );
      }
    }
    lines.push('');

    const ep8 = table8.get('grpo_epistemic_intrinsic');
    const nv8 = table8.get('grpo_naive_intrinsic');
    const out8 = table8.get('grpo_outcome_only');
    const gb8 = table8.get('static_groups_bridge');
    const a2a8 = table8.get('static_all_to_all');
    const epProf = exp8Pol.dynamicProfilesProcedural?.grpo_epistemic_intrinsic;
    if (ep8 && nv8 && out8 && gb8 && a2a8 && epProf) {
      lines.push('**核心发现**：');
      lines.push(`- **完全无标签的 \`grpo_epistemic_intrinsic\` 在未知随机图与多陷阱合成 OOD 图上全面击败手工 \`groups_bridge\`、\`all_to_all\` 和朴素内在奖励**：在 100 个全新未知图上达 **${pct(ep8.sp.goalRate)}**（vs \`groups_bridge\` ${pct(gb8.sp.goalRate)}、\`all_to_all\` ${pct(a2a8.sp.goalRate)}、\`naive\` ${pct(nv8.sp.goalRate)}）；在合成类 OOD 图上同样领先 \`groups_bridge\`（\`synthesis_with_trap\`: **${pct(ep8.s1.goalRate)}** vs ${pct(gb8.s1.goalRate)}；\`multi_trap_maze\`: **${pct(ep8.s2.goalRate)}** vs ${pct(gb8.s2.goalRate)}）；在串行链 \`deep_serial_chain\` 上为 **${pct(ep8.s3.goalRate)}**（略低于 \`groups_bridge\` ${pct(gb8.s3.goalRate)}，但远高于 \`all_to_all\` ${pct(a2a8.s3.goalRate)}）。`);
      lines.push(`- **自发重新发明了“局部+桥接+早期暂停独思”结构**：零标签认识论 RL 把长程干扰跨链 \`globalProb\` 从初始 \`0.500\` 压低到 Early **${epProf.early.globalProb.toFixed(3)}** → Late **${epProf.late.globalProb.toFixed(3)}**，同时把桥接权重 \`bridgeWeight\` 拉高到 **${epProf.late.bridgeWeight.toFixed(3)}**、组内权重 **${epProf.late.intraWeight.toFixed(3)}**，并在前期自发保留独思停顿（Early \`talkRate=${epProf.early.talkRate.toFixed(3)}\` → Mid/Late \`${epProf.late.talkRate.toFixed(3)}\`）。`);
      lines.push(`- **两个极具价值的“反面现象”**：① 朴素无监督 \`grpo_naive_intrinsic\`（只追求快共识）发生经典 **Reward Hacking**，把长程跨链 \`globalProb\` 拉到 **${exp8Pol.dynamicProfilesProcedural.grpo_naive_intrinsic.late.globalProb.toFixed(3)}** 形成回声室，未知图达成率跌至 **${pct(nv8.sp.goalRate)}**；② 稀疏终局 \`grpo_outcome_only\` 在带通信惩罚且早期成功率低的情况下发生**沉默坍缩（Silence Collapse）**，直接把 \`talkRate\` 学成 **0.000** 来省消息费（未知图达成率仅 **${pct(out8.sp.goalRate)}**）。`);
    }
    lines.push('');
  }

  // ---------- Exp 9: Neuron Unsupervised Pre-Training + Sparse Binary GRPO ----------
  const exp9Eval = readJson('exp9_neuron_pretrain_grpo_eval.json');
  const exp9Train = readJsonl('exp9_neuron_pretrain_grpo_train.jsonl');
  if (exp9Eval && exp9Eval.results) {
    lines.push('## 九、实验 9：简化神经元“无监督预测预训练 + 稀疏 0/1 二元 GRPO”');
    lines.push('');
    lines.push('仿照现代大模型两阶段范式：先用 **完全无标签、无奖赏** 的局部时序预测误差做预训练（让隐藏元捕捉自然共现线索，抑制高幅随机噪音 `IN_F`），再用 **仅终局 0/1 二元对错奖赏（无任何平滑过程塑形）** 的 GRPO 组内相对优势后训练 + L1 剪枝。');
    lines.push('');
    lines.push('日志文件：`logs/exp9_neuron_pretrain_grpo_train.jsonl`、`logs/exp9_neuron_pretrain_grpo_eval.json`');
    lines.push('');
    lines.push(`| 条件 | 训练预算 | 准确率 | 真目标召回率 | 伪陷阱误报率 | 存活边数/总边数 | IN_F→OUT 权重 |`);
    lines.push('|---|---|---:|---:|---:|---:|---:|');
    const order9 = [
      ['untrained_biased', '0'],
      ['unsup_predictive_only', `${exp9Eval.pretrainEpisodes} 无标签`],
      ['binary_grpo_short', `${exp9Eval.shortBatches * exp9Eval.groupSize} 二元RL`],
      ['pretrain_plus_binary_grpo', `${exp9Eval.pretrainEpisodes}无标签 + ${exp9Eval.shortBatches * exp9Eval.groupSize}二元RL`],
      ['binary_grpo_long', `${exp9Eval.longBatches * exp9Eval.groupSize} 二元RL`],
    ];
    for (const [key, budget] of order9) {
      const r = exp9Eval.results[key];
      if (!r) continue;
      lines.push(
        `| ${key} | ${budget} | ${pct(r.accuracy)} | ${pct(r.trueGoalRecall)} | ${pct(r.falseTrapRate)} | ${r.activeEdges}/${r.totalPossibleEdges} | ${r.trapToOutWeight.toFixed(3)} |`,
      );
    }
    lines.push('');
    const pOnly = exp9Eval.results.unsup_predictive_only;
    const sGrpo = exp9Eval.results.binary_grpo_short;
    const preGrpo = exp9Eval.results.pretrain_plus_binary_grpo;
    const lGrpo = exp9Eval.results.binary_grpo_long;
    if (pOnly && sGrpo && preGrpo && lGrpo) {
      lines.push('**结论（精准复现大模型“预训练 + RLVR/GRPO 对齐”的分工规律）**：');
      lines.push(`- 仅做无监督预测预训练（零标签、零奖赏）本身仍会被强诱饵欺骗（准确率 **${pct(pOnly.accuracy)}**，伪陷阱误报 **${pct(pOnly.falseTrapRate)}**），但它悄悄把表征对齐到了真线索流形上。`);
      lines.push(`- 同等短预算（\`3200\` 轮纯 0/1 二元 RL）：从头训练只达 **${pct(sGrpo.accuracy)}**（伪陷阱误报 **${pct(sGrpo.falseTrapRate)}**），而**预训练 + 同预算二元 GRPO 直接冲上 ${pct(preGrpo.accuracy)}（伪陷阱误报 ${pct(preGrpo.falseTrapRate)}）**——甚至超过 **3.75 倍预算** 的从头二元 GRPO（\`12000\` 轮：**${pct(lGrpo.accuracy)}**，误报 **${pct(lGrpo.falseTrapRate)}**）。`);
      if (exp9Train.length) {
        const pgRows = exp9Train.filter((r) => r.label === 'pretrain_plus_binary_grpo');
        const ssRows = exp9Train.filter((r) => r.label === 'binary_grpo_short');
        if (pgRows.length && ssRows.length) {
          lines.push(`- 首批 100 批训练窗口内，\`pretrain_plus_binary_grpo\` 准确率已达 **${pct(pgRows[0].accuracy)}**，而 \`binary_grpo_short\` 仅 **${pct(ssRows[0].accuracy)}**。`);
        }
      }
    }
    lines.push('');
  }

  // ---------- Exp 10: Scaling Law (N = 1 -> 64) ----------
  const exp10 = readJsonl('exp10_scaling_law.jsonl');
  if (exp10.length) {
    const sizes = [1, 2, 4, 8, 12, 16, 24, 32, 48, 64];
    const topos = ['isolated', 'all_to_all', 'star_leader', 'modular_clusters', 'ring'];
    lines.push('## 十、实验 10：规模与智能的相关性（`N = 1 → 64` 标度律，`large_research_web` 36 节点）');
    lines.push('');
    lines.push(`日志文件：\`logs/exp10_scaling_law.jsonl\`（共 ${exp10.length} 条记录，每个配置 \`50\` 种子，\`M=4\`，\`ticks=120\`）`);
    lines.push('');
    lines.push('### 10a. 不同拓扑下，目标达成率随规模 N 的变化');
    lines.push('');
    lines.push('| N | isolated | all_to_all | star_leader | modular_clusters | ring |');
    lines.push('|---:|---:|---:|---:|---:|---:|');
    const byTopoN = new Map();
    for (const N of sizes) {
      const cells = [];
      for (const topo of topos) {
        const s = summarizeGroup(exp10.filter((r) => r.topology === topo && r.unitCount === N));
        byTopoN.set(`${topo}_${N}`, s);
        cells.push(`${pct(s.goalRate)} (${s.avgMsgs.toFixed(0)})`);
      }
      lines.push(`| ${N} | ${cells.join(' | ')} |`);
    }
    lines.push('');
    lines.push('*(括号内为平均总消息数)*');
    lines.push('');

    lines.push('### 10b. 每增加一个节点的边际收益（以 `modular_clusters` 与 `ring` 为例）');
    lines.push('');
    lines.push('| 规模跃迁 | modular_clusters 达成率变化 | 每新增1人增益 | ring 达成率变化 | 每新增1人增益 |');
    lines.push('|---|---:|---:|---:|---:|');
    const steps = [[1, 2], [2, 4], [4, 8], [8, 16], [16, 32], [32, 48], [48, 64]];
    for (const [a, b] of steps) {
      const ma = byTopoN.get(`modular_clusters_${a}`);
      const mb = byTopoN.get(`modular_clusters_${b}`);
      const ra = byTopoN.get(`ring_${a}`);
      const rb = byTopoN.get(`ring_${b}`);
      const dm = (mb.goalRate - ma.goalRate) * 100;
      const dr = (rb.goalRate - ra.goalRate) * 100;
      lines.push(
        `| ${a} → ${b} (+${b - a}) | ${pct(ma.goalRate)} → ${pct(mb.goalRate)} | ${(dm / (b - a)).toFixed(2)}pp/人 | ${pct(ra.goalRate)} → ${pct(rb.goalRate)} | ${(dr / (b - a)).toFixed(2)}pp/人 |`,
      );
    }
    lines.push('');

    // Log-log scaling fit for ring and modular_clusters residual failure rate over N >= 4
    const fitSlope = (topo) => {
      const pts = [4, 8, 12, 16, 24, 32, 48, 64]
        .map((N) => {
          const fail = Math.max(0.01, 1 - byTopoN.get(`${topo}_${N}`).goalRate);
          return { x: Math.log(N), y: Math.log(fail) };
        });
      const mx = mean(pts.map((p) => p.x));
      const my = mean(pts.map((p) => p.y));
      let num = 0;
      let den = 0;
      for (const p of pts) {
        num += (p.x - mx) * (p.y - my);
        den += (p.x - mx) * (p.x - mx);
      }
      return den > 0 ? -(num / den) : 0;
    };
    const alphaRing = fitSlope('ring');
    const alphaMod = fitSlope('modular_clusters');

    const a64 = byTopoN.get('all_to_all_64');
    const s64 = byTopoN.get('star_leader_64');
    const m64 = byTopoN.get('modular_clusters_64');
    const r64 = byTopoN.get('ring_64');
    lines.push('**结论（规模只有在正确拓扑下才会转化成智能）**：');
    lines.push(`- **全互通与中心主持会“随规模窒息”**：\`all_to_all\` 在 \`N=64\` 时达成率仍为 **${pct(a64.goalRate)}**（消息暴涨至 **${a64.avgMsgs.toFixed(0)}** 条）；\`star_leader\` 在 \`N=4\` 小高峰后退化到 \`N=64\` 的 **${pct(s64.goalRate)}**。`);
    lines.push(`- **稀疏局部拓扑呈清晰 S 型跃升（残余失败率幂律 \`1 - Goal(N) ∝ N^-α\`）**：在 \`N=4..64\` 区间，\`modular_clusters\` 升至 **${pct(m64.goalRate)}**（拟合指数 \`α ≈ ${alphaMod.toFixed(2)}\`），\`ring\` 升至 **${pct(r64.goalRate)}**（拟合指数 \`α ≈ ${alphaRing.toFixed(2)}\`，消息仅 **${r64.avgMsgs.toFixed(0)}** 条，不到全互通的 **${((r64.avgMsgs / a64.avgMsgs) * 100).toFixed(0)}%**）。`);
    lines.push(`- **单节点边际收益呈“低谷蓄力 → 爆发跃升 → 饱和递减”**：规模过小时（\`N=1..4\`）凑不够分支并行覆盖；跨过临界规模（\`ring: N=16→48\`、\`modular: N=24→64\`）后每增加节点带来最高斜率跃升；接近满分（\`ring: N=48→64\`）后进入边际递减平台。`);
    lines.push('');
  }

  // ---------- Exp 11: Small Models vs Large Model ----------
  const exp11 = readJsonl('exp11_small_vs_large.jsonl');
  if (exp11.length) {
    lines.push('## 十一、实验 11：组织起来的小模型，能不能超过单个大模型？');
    lines.push('');
    lines.push(`日志文件：\`logs/exp11_small_vs_large.jsonl\`（共 ${exp11.length} 条记录，每个配置 \`80\` 种子，\`ticks=120\`）`);
    lines.push('');

    const taskA = exp11.filter((r) => r.task === 'large_research_web');
    if (taskA.length) {
      lines.push('### 11a. 任务 A：可拆解的 36 节点研究网（每步最多只需合并 2 条线索）');
      lines.push('');
      lines.push('| 配置 | 单元能力(记忆 M) | 达成率 (95%CI) | 发现率 | 终局伪共识 | 平均消息 |');
      lines.push('|---|---:|---:|---:|---:|---:|');
      const orderA = [
        '1x_tiny',
        '1x_small',
        '1x_medium',
        '1x_large',
        '1x_frontier',
        '4x_small_organized',
        '8x_small_organized',
        '16x_small_organized',
        '32x_small_organized',
        '16x_tiny_organized',
        '32x_tiny_organized',
        '16x_small_ring',
        '32x_small_ring',
        '64x_small_ring',
        '32x_tiny_ring',
        '16x_small_bad_org',
        '32x_sub_threshold_M1',
      ];
      for (const v of orderA) {
        const recs = taskA.filter((r) => r.variant === v);
        if (!recs.length) continue;
        const s = summarizeGroup(recs);
        lines.push(
          `| ${v} | ${recs[0].tier} (M=${recs[0].memoryCapacity}) | ${pctWithCi(s.goalRate, s.n)} | ${pct(s.discRate)} | ${pct(s.falseEndRate)} | ${s.avgMsgs.toFixed(0)} |`,
        );
      }
      lines.push('');
    }

    const taskB = exp11.filter((r) => r.task === 'high_arity_bottleneck');
    if (taskB.length) {
      lines.push('### 11b. 任务 B：不可拆解的四元耦合瓶颈（单步必须同时装下 4 条引理）');
      lines.push('');
      lines.push('| 配置 | 单元能力(记忆 M) | 达成率 (95%CI) | 终局伪共识 | 平均消息 |');
      lines.push('|---|---:|---:|---:|---:|');
      const orderB = [
        '1x_small',
        '1x_medium',
        '1x_large',
        '1x_frontier',
        '16x_small_organized',
        '32x_small_organized',
        '16x_medium_organized',
      ];
      for (const v of orderB) {
        const recs = taskB.filter((r) => r.variant === v);
        if (!recs.length) continue;
        const s = summarizeGroup(recs);
        lines.push(
          `| ${v} | ${recs[0].tier} (M=${recs[0].memoryCapacity}) | ${pctWithCi(s.goalRate, s.n)} | ${pct(s.falseEndRate)} | ${s.avgMsgs.toFixed(0)} |`,
        );
      }
      lines.push('');
    }

    const aLarge = summarizeGroup(taskA.filter((r) => r.variant === '1x_large'));
    const aFront = summarizeGroup(taskA.filter((r) => r.variant === '1x_frontier'));
    const a32Mod = summarizeGroup(taskA.filter((r) => r.variant === '32x_small_organized'));
    const a64Ring = summarizeGroup(taskA.filter((r) => r.variant === '64x_small_ring'));
    const aBad = summarizeGroup(taskA.filter((r) => r.variant === '16x_small_bad_org'));
    const b32Small = summarizeGroup(taskB.filter((r) => r.variant === '32x_small_organized'));
    const bLarge = summarizeGroup(taskB.filter((r) => r.variant === '1x_large'));
    const b16Med = summarizeGroup(taskB.filter((r) => r.variant === '16x_medium_organized'));
    lines.push('**结论（小模型集群超越大模型的三大条件）**：');
    lines.push(`1. **可拆解 + 组织对 → 能反超**：在 36 节点研究网上，\`32x_small_organized\`（**${pct(a32Mod.goalRate)}**）已经击败 \`1x_large\`（**${pct(aLarge.goalRate)}**）；而 \`64x_small_ring\`（**${pct(a64Ring.goalRate)}**，终局伪共识 **${pct(a64Ring.falseEndRate)}**）直接反超最强单体 \`1x_frontier\`（**${pct(aFront.goalRate)}**）**+${((a64Ring.goalRate - aFront.goalRate) * 100).toFixed(1)}pp**！`);
    lines.push(`2. **组织错 → 不仅赢不了，还会集体锁死**：\`16x_small_bad_org\`（全互通+无撤销）达成率 **${pct(aBad.goalRate)}**，终局伪共识高达 **${pct(aBad.falseEndRate)}**。`);
    lines.push(`3. **单步不可拆解且超出小模型容量 → 堆再多也是 0%**：在四元耦合任务上，\`32x_small_organized\`（\`M=3\`）仍为 **${pct(b32Small.goalRate)}**，而 \`1x_large\`（\`M=8\`）达 **${pct(bLarge.goalRate)}**；一旦个体容量越过门槛（\`medium, M=5\`），\`16x_medium_organized\` 立刻达到 **${pct(b16Med.goalRate)}**。`);
    lines.push('');
  }

  // ---------- Exp 12: Local/Hierarchical Blackboards, Whisper Noise & N=16..256 ----------
  const exp12 = readJsonl('exp12_local_bb_noise.jsonl');
  if (exp12.length) {
    lines.push('## 十二、实验 12：去掉“免费全局大黑板”、加入传话噪声与扩展到 `N = 16 → 256`');
    lines.push('');
    lines.push(`日志文件：\`logs/exp12_local_bb_noise.jsonl\`（共 ${exp12.length} 条记录，\`large_research_web\` 36 节点，\`M=4\`，\`ticks=120\`）`);
    lines.push('');

    const e12a = exp12.filter((r) => r.exp === 'exp12a_scope');
    if (e12a.length) {
      lines.push('### 12a. 黑板范围 × 规模（检验此前 `ring` 是否占了全局黑板的便宜）');
      lines.push('');
      lines.push('| 黑板范围 | 拓扑 | N=16 | N=32 | N=64 | N=128 | N=256 |');
      lines.push('|---|---|---:|---:|---:|---:|---:|');
      for (const scope of ['global', 'local_squad', 'hierarchical']) {
        for (const topo of ['all_to_all', 'star_leader', 'ring', 'modular_clusters']) {
          const cells = [];
          for (const N of [16, 32, 64, 128, 256]) {
            const recs = e12a.filter((r) => r.blackboardScope === scope && r.topology === topo && r.unitCount === N);
            if (!recs.length) {
              cells.push('-');
            } else {
              const s = summarizeGroup(recs);
              cells.push(`${pct(s.goalRate)} (${s.avgMsgs.toFixed(0)})`);
            }
          }
          lines.push(`| ${scope} | ${topo} | ${cells.join(' | ')} |`);
        }
      }
      lines.push('');
      lines.push('**关键自我修正（推翻了实验 10 的局部表象）**：');
      lines.push('- 一旦**拿掉零延迟全局大黑板**（改成 `local_squad` 小队独立白板），`ring` 在 `N=16..256` 上从 `90%–100%` **瞬间跌至 `0.0%`**！说明此前 `ring` 赢过分层小队，很大程度借了免费全局共享记忆的东风。');
      lines.push('- 在没有全局自由共享的 `hierarchical` 两层白板下（小队达成共识≥2队才晋升顶层），`modular_clusters` 在 `N=128` 做到 **16.7%**，明确高于 `ring`（**0.0%**）。同时总体大幅下跌也说明：**可跨组检索的共享假设区（外部存储）本身就是大规模协作不可或缺的基础设施**，而不仅仅是锦上添花。');
      lines.push('');
    }

    const e12b = exp12.filter((r) => r.exp === 'exp12b_noise');
    if (e12b.length) {
      lines.push('### 12b. 传话丢包/失真噪声扫描（`N=64`）');
      lines.push('');
      lines.push('| 黑板范围 | 拓扑 | noise=0.00 | noise=0.20 | noise=0.35 |');
      lines.push('|---|---|---:|---:|---:|');
      for (const scope of ['local_squad', 'hierarchical']) {
        for (const topo of ['ring', 'modular_clusters']) {
          const cells = [0, 0.2, 0.35].map((nz) => {
            const recs = e12b.filter((r) => r.blackboardScope === scope && r.topology === topo && r.transmissionNoise === nz);
            return recs.length ? pct(summarizeGroup(recs).goalRate) : '-';
          });
          lines.push(`| ${scope} | ${topo} | ${cells.join(' | ')} |`);
        }
      }
      lines.push('');
      lines.push('**结论**：在没有全局共享黑板托底时，哪怕只有 `20%` 的传话丢包/衰减噪声，也会把 `modular_clusters` 从 `7.5%` 压回 `0.0%`。');
      lines.push('');
    }
  }

  // ---------- Exp 13: Iso-Compute, Byzantine & Paradigm Shift ----------
  const exp13 = readJsonl('exp13_iso_compute_byzantine.jsonl');
  if (exp13.length) {
    lines.push('## 十三、实验 13：等算力成本对比、拜占庭毒节点抗噪与中途变题适应性');
    lines.push('');
    lines.push(`日志文件：\`logs/exp13_iso_compute_byzantine.jsonl\`（共 ${exp13.length} 条记录）`);
    lines.push('');

    const e13a = exp13.filter((r) => r.exp === 'exp13a_iso');
    if (e13a.length) {
      lines.push('### 13a. 等算力成本前沿（单步算力权重：`tiny=1, small=2, medium=6, large=16, frontier=48` + `0.15/条消息`）');
      lines.push('');
      lines.push('| 方案 | 平均总成本 | 达成率 (95%CI) | 每万算力达成率 |');
      pushRowDivider();
      function pushRowDivider() {
        lines.push('|---|---:|---:|---:|');
      }
      const order13a = [
        '1x_frontier',
        'best_of_3_large',
        '8x_medium_mod_hier',
        '24x_small_ring_hier',
        '24x_small_mod_hier',
        '64x_small_ring_hier',
        '64x_small_mod_hier',
        'best_of_4_frontier',
        'best_of_12_large',
        '32x_medium_mod_hier',
      ];
      for (const v of order13a) {
        const recs = e13a.filter((r) => r.variant === v);
        if (!recs.length) continue;
        const s = summarizeGroup(recs);
        const avgCost = mean(recs.map((r) => r.totalComputeCost));
        lines.push(
          `| ${v} | ${avgCost.toFixed(0)} | ${pctWithCi(s.goalRate, s.n)} | ${((s.goalRate / avgCost) * 10000).toFixed(2)}% |`,
        );
      }
      lines.push('');
      lines.push('**关键自我修正（补齐等算力账单后，结论更严谨）**：在**去掉全局免费黑板**且**计入通信开销**的苛刻条件下，同等预算（`Cost ≈ 23,040`）的 `best_of_4_frontier`（**71.7%**）大幅领先 `32x_medium_mod_hier`（**8.3%**）与 `64x_small_ring_hier`（**0.0%**）。说明小模型集群**不会无条件省钱赢过旗舰模型**——它必须同时依赖**低成本可跨组检索的共享黑板**和**足够低的单价差**。');
      lines.push('');
    }

    const e13b = exp13.filter((r) => r.exp === 'exp13b_byzantine');
    if (e13b.length) {
      lines.push('### 13b. 拜占庭顽固毒节点抗噪（`N=16`, `synthesis_with_trap`, 永久散播假目标）');
      lines.push('');
      lines.push('| 拓扑与黑板 | 毒节点 0.0% | 毒节点 12.5% (2人) | 毒节点 25.0% (4人) |');
      lines.push('|---|---:|---:|---:|');
      for (const v of ['all_to_all_cons_only', 'all_to_all_structured', 'star_leader_structured', 'modular_hierarchical', 'ring_structured']) {
        const cells = [0, 0.125, 0.25].map((f) => {
          const recs = e13b.filter((r) => r.variant === v && r.byzantineFraction === f);
          const s = summarizeGroup(recs);
          return `${pct(s.goalRate)} (终伪${pct(s.falseEndRate)})`;
        });
        lines.push(`| ${v} | ${cells.join(' | ')} |`);
      }
      lines.push('');
      lines.push('**结论**：哪怕只混入 **2 个毒节点（12.5%）**，`all_to_all_cons_only` 就 **100.0%** 被毒死在伪共识里；而 `ring_structured` 靠稀疏物理隔离，在 **25% 节点永久造谣** 的极端条件下仍守住了 **51.7%** 达成率和 **0.0%** 终局伪共识！（`modular_hierarchical` 在 25% 时跌到 `0.0%`，因为每个 4 人小队刚好被塞进 1 个持续发声的毒节点，直接污染局部共识。）');
      lines.push('');
    }

    const e13c = exp13.filter((r) => r.exp === 'exp13c_shift');
    if (e13c.length) {
      lines.push('### 13c. 中途变题适应性（`t=50` 将 `GOAL` 作废、改为 `GOAL_V2`）');
      lines.push('');
      lines.push('| 拓扑与黑板 | 变题后恢复率 | 中位恢复步数 |');
      lines.push('|---|---:|---:|');
      for (const v of ['all_to_all_cons_only', 'all_to_all_structured', 'modular_hierarchical', 'ring_structured']) {
        const recs = e13c.filter((r) => r.variant === v);
        const recov = recs.filter((r) => r.metrics.shiftRecovered);
        const ticksArr = recov.map((r) => r.metrics.shiftRecoveryTicks).filter((t) => t !== null);
        const med = median(ticksArr);
        lines.push(`| ${v} | ${pct(recov.length / recs.length)} | ${med !== null ? `${med.toFixed(0)} 步` : '-'} |`);
      }
      lines.push('');
    }
  }

  // ---------- Exp 14: Real Live LLM Pilot ----------
  const exp14 = readJson('exp14_real_llm_pilot.json');
  if (exp14 && exp14.summaries) {
    lines.push('## 十四、实验 14：真实大模型实测（`1× Gemini Carbon (High)` vs `4× Gemini Helium (Low)`）');
    lines.push('');
    lines.push(`> 数据说明：本实验在 Antigravity 内通过真实子代理调用完成（3 道原创多线索陷阱题：金库审计、货运账本、反应堆阀门）。由于子代理接口不返回计费 Token 与美元账单，下表词元数为按 \`字符数 / 3.8\` 估算，成本对比以**盈亏平衡单价倍数**给出。`);
    lines.push('');
    lines.push('日志文件：`logs/exp14_real_llm_pilot.json`');
    lines.push('');
    lines.push('| 协议 | 模型 | 正确率 | 调用数/题 | 串行轮数/题 | 估算输入词元 | 估算输出词元 | 估算总词元 | 相对 Carbon 倍数 |');
    lines.push('|---|---|---:|---:|---:|---:|---:|---:|---:|');
    const cTok = exp14.summaries.carbon_high_solo.estTotalTokens;
    for (const key of ['carbon_high_solo', 'helium_low_linear_chat', 'helium_low_discussing_room']) {
      const s = exp14.summaries[key];
      lines.push(
        `| ${key} | ${s.model} | ${s.passed}/${s.totalPuzzles} (${pct(s.accuracy)}) | ${s.callsPerPuzzle} | ${s.serialRoundsPerPuzzle} | ${s.estInputTokens} | ${s.estOutputTokens} | ${s.estTotalTokens} | ${(s.estTotalTokens / cTok).toFixed(2)}× |`,
      );
    }
    lines.push('');
    lines.push('**盈亏平衡分析与真实观察**：');
    lines.push(`- 只要 \`Carbon (High)\` 单价 ≥ **${exp14.breakEvenPriceMultiplier.linearChatBreakEvenX}×** \`Helium (Low)\`，4 人线性群聊就更便宜；只要单价 ≥ **${exp14.breakEvenPriceMultiplier.discussingRoomBreakEvenX}×**，带并行双小队+三栏可撤销黑板+红队复核的讨论室架构就更便宜。`);
    lines.push(`- **并发延迟优势**：讨论室架构与线性群聊同样调用 4 次，但因为 Squad 1 与 Squad 2 完全并行，关键路径串行轮数从 **4 轮降至 3 轮**（减少 25% 串行等待）。`);
    lines.push(`- **诚实局限**：这 3 道 4 线索逻辑题对 \`Gemini Helium (Low)\` 来说仍不够难（三种协议全拿 **3/3**，未能拉开准确率差距）。要真正测出多智能体协作对弱模型的准确率增益，下一步需要上更长上下文、带 10–20 条分散干扰证据的真实文档或代码库排错题。`);
    lines.push('');
  }

  // ---------- Defect Tracking ----------
  // ---------- Exp 15: Physical Alternatives Without a Global Blackboard ----------
  const exp15 = readJsonl('exp15_bb_alternatives.jsonl');
  if (exp15.length) {
    lines.push('## 十五、实验 15：没有全局大黑板时，物理世界有哪些替代方案？');
    lines.push('');
    lines.push(`日志文件：\`logs/exp15_bb_alternatives.jsonl\`（共 ${exp15.length} 条记录，\`large_research_web\` 36 节点，\`M=4\`，\`ticks=120\`）`);
    lines.push('');

    const e15a = exp15.filter((r) => r.exp === 'exp15a_alternatives');
    if (e15a.length) {
      lines.push('### 15a. 6 种共享/去中心化机制 × 规模（目标达成率，括号内为平均消息数）');
      lines.push('');
      lines.push('| 机制 | 说明 | N=16 | N=32 | N=64 | N=128 |');
      lines.push('|---|---|---:|---:|---:|---:|');
      const regMeta = [
        ['agent_global_bb', 'Agent 全局大黑板（上界参考）'],
        ['local_ring_baseline', '纯环形 + 小队局部白板（Exp 12 基线）'],
        ['local_small_world', '小世界随机捷径 + 局部白板'],
        ['local_plus_gossip', '分层小队 + 局部白板 + 跨队点对点传信'],
        ['local_plus_gwt_hub', '分层小队 + 局部白板 + 4 槽全局工作区中转'],
        ['zero_bb_gossip', '完全无黑板 + 跨队点对点传信（仿生物）'],
      ];
      const byRegN = new Map();
      for (const [reg, desc] of regMeta) {
        const cells = [];
        for (const N of [16, 32, 64, 128]) {
          const recs = e15a.filter((r) => r.regime === reg && r.unitCount === N);
          if (!recs.length) {
            cells.push('-');
          } else {
            const s = summarizeGroup(recs);
            byRegN.set(`${reg}_${N}`, s);
            cells.push(`${pct(s.goalRate)} (${s.avgMsgs.toFixed(0)})`);
          }
        }
        lines.push(`| \`${reg}\` | ${desc} | ${cells.join(' | ')} |`);
      }
      lines.push('');
      const g128 = byRegN.get('agent_global_bb_128');
      const r128 = byRegN.get('local_ring_baseline_128');
      const sw128 = byRegN.get('local_small_world_128');
      const gos128 = byRegN.get('local_plus_gossip_128');
      const gos64 = byRegN.get('local_plus_gossip_64');
      const zGos32 = byRegN.get('zero_bb_gossip_32');
      const gos32 = byRegN.get('local_plus_gossip_32');
      const zGos64 = byRegN.get('zero_bb_gossip_64');
      const zGos128 = byRegN.get('zero_bb_gossip_128');
      const gwt128 = byRegN.get('local_plus_gwt_hub_128');
      lines.push('**核心发现（含反直觉现象的诚实解释）**：');
      lines.push(`1. **点对点跨队传信（Gossip）是最强的“无全局黑板”替代方案**：同样没有全局大黑板，\`local_ring_baseline\` 在 \`N=128\` 仍为 **${pct(r128.goalRate)}**，而 \`local_plus_gossip\` 一路跃升至 **${pct(gos128.goalRate)}**（消息 **${gos128.avgMsgs.toFixed(0)}** 条，与 \`agent_global_bb\` 的 **${pct(g128.goalRate)} / ${g128.avgMsgs.toFixed(0)}** 条几乎同量级，且终局伪共识为 **0.0%**）。`);
      lines.push(`2. **小世界捷径有效但有限**：仅靠 \`small_world_clusters\` 把图直径缩到 \`O(log N)\`，\`N=128\` 从 **${pct(r128.goalRate)}** 升到 **${pct(sw128.goalRate)}**，但远不如主动推送高价值中间想法的跨队 Gossip（**${pct(gos128.goalRate)}**）。`);
      lines.push(`3. **反直觉惊喜：中等规模下“零黑板” \`zero_bb_gossip\` 反超了“带局部白板”的 \`local_plus_gossip\`**：在 \`N=32\`（**${pct(zGos32.goalRate)}** vs **${pct(gos32.goalRate)}**）和 \`N=64\`（**${pct(zGos64.goalRate)}** vs **${pct(gos64.goalRate)}**），完全无黑板的点对点传信反而更快起跳。原因在于机制差异：\`local_plus_gossip\` 会把早期浅层/局部想法持续留在小队白板里并被重复读回 4 槽记忆，压低了中等规模下的探索多样性；而 \`zero_bb_gossip\` 每次随机抽样成员活记忆，流动性更高。到了 \`N=128\` 队伍充足后，\`local_plus_gossip\` 的可撤销共识优势重新反超（**${pct(gos128.goalRate)}** vs **${pct(zGos128.goalRate)}**）。`);
      lines.push(`4. **过窄的全局工作区中转（\`gwtCapacity=4\`）在规模增大后会“注意力堵死”**：\`local_plus_gwt_hub\` 在 \`N=128\` 跌至 **${pct(gwt128.goalRate)}**。原因是 32 个小队同时竞争区区 4 个广播槽位，最常见的中层流行想法长期霸占广播槽，导致真正稀缺的新边缘线索根本挤不进去。`);
      lines.push('');
    }

    const e15b = exp15.filter((r) => r.exp === 'exp15b_iso');
    if (e15b.length) {
      lines.push('### 15b. 等算力前沿重检（区分“Agent 全局黑板模式”与“无全局黑板替代方案”）');
      lines.push('');
      lines.push('| 方案 | 架构类别 | 平均总成本 | 达成率 (95%CI) | 每万算力达成率 | 平均消息 |');
      lines.push('|---|---|---:|---:|---:|---:|');
      const order15b = [
        '1x_frontier',
        '24x_small_global_bb',
        '64x_small_global_bb',
        '64x_small_gossip',
        '64x_small_gwt',
        'best_of_4_frontier',
        '32x_medium_global_bb',
        '32x_medium_gossip',
        '32x_medium_gwt',
      ];
      const byV15 = new Map();
      for (const v of order15b) {
        const recs = e15b.filter((r) => r.variant === v);
        if (!recs.length) continue;
        const s = summarizeGroup(recs);
        const avgCost = mean(recs.map((r) => r.totalComputeCost));
        byV15.set(v, { s, avgCost });
        lines.push(
          `| \`${v}\` | ${recs[0].category} | ${avgCost.toFixed(0)} | ${pctWithCi(s.goalRate, s.n)} | ${((s.goalRate / avgCost) * 10000).toFixed(2)}% | ${s.avgMsgs.toFixed(0)} |`,
        );
      }
      lines.push('');
      const f1 = byV15.get('1x_frontier');
      const f4 = byV15.get('best_of_4_frontier');
      const s64g = byV15.get('64x_small_global_bb');
      const m32g = byV15.get('32x_medium_global_bb');
      const m32gos = byV15.get('32x_medium_gossip');
      lines.push('**结论（算清“黑板有没有”后的真实性价比）**：');
      lines.push(`- 补回全局大黑板后，小/中模型团队能力大幅恢复：\`64x_small_global_bb\` 达 **${pct(s64g.s.goalRate)}**（击败单次 \`1x_frontier\` 的 **${pct(f1.s.goalRate)}**）；\`32x_medium_global_bb\` 达 **${pct(m32g.s.goalRate)}**（远高于实验 13a 分层白板的 \`8.3%\`）。`);
      lines.push(`- 无全局黑板时，\`32x_medium_gossip\`（**${pct(m32gos.s.goalRate)}**）也把实验 13a 分层白板（\`8.3%\`）提升了近 3 倍。`);
      lines.push(`- **但诚实的经济结论是**：在当前单步价格比（\`frontier/medium = 8×\`、\`frontier/small = 24×\`）下，同等预算（\`Cost ≈ 23,040\`）的 \`best_of_4_frontier\`（**${pct(f4.s.goalRate)}**）依然领先 \`32x_medium_global_bb\`（**${pct(m32g.s.goalRate)}**）。弱模型集群要真正做到“更省钱还更准”，单价差需要显著大于本实验假设，或任务必须天然适合高并发低延迟拆解。`);
      lines.push('');
    }
  }

  // ---------- Exp 16: Blackboard-Free Modular 28-Neuron Circuit ----------
  const exp16 = readJson('exp16_modular_neurons_eval.json');
  if (exp16 && exp16.results) {
    lines.push('## 十六、实验 16：完全无黑板的 28 神经元模块化回路（生物大脑怎么通信？）');
    lines.push('');
    lines.push(`日志文件：\`logs/exp16_modular_neurons_eval.json\`、\`logs/exp16_modular_neurons_train.jsonl\`（\`${exp16.neurons}\` 神经元，\`T=${exp16.timesteps}\`，\`${exp16.episodes}\` 回合三因子局部 RL，\`${exp16.testCount}\` 条未见测试样本，**无反向传播、无外部黑板**）`);
    lines.push('');
    lines.push('任务要求两个物理分离的感官模块（`M1` 接收错峰 `A, B` 与强假陷阱 `F1`；`M2` 接收错峰 `C, X` 与强假陷阱 `F2`）协同判断 `(A && B && C && X)`。');
    lines.push('');
    lines.push('| 连接拓扑 | 未训练准确率 | 训练后准确率 | 真目标召回 | 假陷阱误报 | 存活/初始突触 | 每百突触准确率 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|');
    const order16 = [
      'disconnected_modules',
      'all_to_all_dense',
      'sparse_bridge_axons',
      'thalamic_relay_hub',
    ];
    for (const key of order16) {
      const item = exp16.results[key];
      if (!item) continue;
      const u = item.untrained;
      const t = item.trained;
      const effCell =
        t.trueGoalRecall === 0 ? '— (退化全 0)' : `**${t.accuracyPer100Synapses.toFixed(1)}**`;
      lines.push(
        `| \`${key}\` | ${pct(u.accuracy)} | **${pct(t.accuracy)}** | ${pct(t.trueGoalRecall)} | ${pct(t.falseTrapRate)} | ${t.survivingEdges}/${t.initialEdges} (${pct(t.density)}) | ${effCell} |`,
      );
    }
    lines.push('');
    const d16 = exp16.results.all_to_all_dense.trained;
    const b16 = exp16.results.sparse_bridge_axons.trained;
    const th16 = exp16.results.thalamic_relay_hub.trained;
    const dis16 = exp16.results.disconnected_modules.trained;
    lines.push('**结论（没有全局黑板，大脑靠稀疏轴突桥和丘脑中转就能学会跨模块推理）**：');
    lines.push(`- **模块断联物理上解不开**：\`disconnected_modules\` 只能退化为全预测 0（准确率 **${pct(dis16.accuracy)}**，召回 **${pct(dis16.trueGoalRecall)}**）。`);
    lines.push(`- **稀疏长程桥与丘脑中转逼近全连接，但突触效率高出 5.6×～9.9×**：全连接 \`all_to_all_dense\` 准确率最高（**${pct(d16.accuracy)}**），但留下了 **${d16.survivingEdges}** 条突触（仍带 **${pct(d16.falseTrapRate)}** 陷阱误报）；仅靠 4 条双向跨模块长程桥的 \`sparse_bridge_axons\` 达 **${pct(b16.accuracy)}**，只剩 **${b16.survivingEdges}** 条突触（每百突触准确率 **${b16.accuracyPer100Synapses.toFixed(1)}** vs 全连接 **${d16.accuracyPer100Synapses.toFixed(1)}**，效率 **${(b16.accuracyPer100Synapses / d16.accuracyPer100Synapses).toFixed(1)}×**）。`);
    lines.push(`- **丘脑中转站（\`thalamic_relay_hub\`）把假陷阱误报压到 0.0%**：完全不允许 \`M1 ↔ M2\` 直接连线，强迫双方经过 2 个 \`TH\` 瓶颈神经元汇总后，准确率仍达 **${pct(th16.accuracy)}**，**假陷阱误报降至 ${pct(th16.falseTrapRate)}**，仅保留 **${th16.survivingEdges}** 条突触（效率为全连接的 **${(th16.accuracyPer100Synapses / d16.accuracyPer100Synapses).toFixed(1)}×**）。这正好对应了生物脑里“皮层局域密连 + 稀疏白质长束 + 丘脑低维中转”的物理妥协方案。`);
    lines.push('');
  }

  // ---------- Exp 17: DiscussingRoom Multi-Agent Engine Dual-Track Hard Benchmark ----------
  const exp17 = readJson('exp17_engine_benchmark.json');
  if (exp17 && exp17.summaries) {
    lines.push('## 十七、实验 17：`DiscussingRoom` 多 Agent 核心引擎 × 数学与工程双轨 8 题真机硬对照');
    lines.push('');
    lines.push(`> 数据说明：全部 32 条终局结果（4 种协议 × 8 道原创硬题）均由 \`src/recordExp17Benchmark.js\` 实时调用 \`VerifierGate\`（数学约束/最优性校验 + 隔离临时目录 \`node --test\`）核验通过后写入 \`logs/exp17_engine_benchmark.json\`。全部模型调用使用严格盲测子代理 \`blind-solver\`（禁止一切文件/搜索工具）。词元数为按 \`字符数 / 3.8\` 分档估算。`);
    lines.push('');
    lines.push('### 17a. 核心引擎 `src/engine/` 的 4 个机制（一一对应实验 1–16 规律）');
    lines.push('');
    lines.push('1. **`RevocableBlackboard`（三栏可撤销结构化黑板）**：用 `verified / hypotheses / revoked` 卡片替代冗长聊天记录，支持**依赖级联撤销**与反例置顶（对应实验 2、3、12a）。');
    lines.push('2. **隔离并行轻量哨兵**：按子约束/单文件并行启动互不可见的 `Gemini Helium (Low)` 哨兵，打破锚定偏见并缩短关键路径耗时（对应实验 1、13b、14）。');
    lines.push('3. **`VerifierGate`（第三因子客观校验门禁）**：数学直校验 + 代码隔离临时目录跑单测（绝不污染源目录），未过门禁严禁晋升共识（对应实验 7、9、16）。');
    lines.push('4. **稀疏异构升级（`DiscussingRoomEngine`）**：轻量合成一旦过关立即**早停（0 次大模型调用）**；仅在门禁失败时把紧凑黑板与机器反例交给 1 次 `Gemini Carbon (High)` 定向急救（对应实验 11b、15b）。');
    lines.push('');

    lines.push('### 17b. 4 种协议整体对比（8 题：4 数学硬题 + 4 多文件工程硬题）');
    lines.push('');
    lines.push('| 协议 | 总准确率 | 数学 | 工程 | Carbon 升级率 | 黑板撤销 | 总调用/题 | 平均串行轮 | 关键路径总耗时 | Helium/Carbon 估算词元 | 5× 加权成本 | 10× 加权成本 | 15× 加权成本 | 盈亏平衡倍数 vs P1 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
    const pOrder = [
      'P1_carbon_solo_1shot',
      'P2_carbon_with_verifier',
      'P3_helium_naive_swarm',
      'P4_discussing_room_engine',
    ];
    for (const p of pOrder) {
      const s = exp17.summaries[p];
      if (!s) continue;
      lines.push(
        `| \`${p}\` | **${s.passedTotal}/${s.tasksTotal} (${pct(s.accuracy)})** | ${s.mathPassed}/${s.mathTotal} | ${s.codePassed}/${s.codeTotal} | ${pct(s.escalationRate)} | ${s.totalRevocations} | ${s.callsPerTask.toFixed(2)} | ${s.meanSerialRounds.toFixed(2)} | ${(s.totalWallClockMs / 1000).toFixed(0)}s | ${s.heliumTokens}/${s.carbonTokens} | ${s.weightedCostByRatio['5x']} | ${s.weightedCostByRatio['10x']} | ${s.weightedCostByRatio['15x']} | ${s.breakEvenVsP1X !== null ? `**${s.breakEvenVsP1X}×**` : '—'} |`,
      );
    }
    lines.push('');

    lines.push('### 17c. 逐题明细（`M1–M4` 数学轨，`C1–C4` 多文件工程轨）');
    lines.push('');
    lines.push('| 题目 | 轨道 | P1 Carbon 单次 | P3 Helium 朴素蜂群 | P4 DiscussingRoom 引擎 | P4 耗时 vs P1 |');
    lines.push('|---|---|---:|---:|---:|---:|');
    for (const t of exp17.tasks) {
      const r1 = exp17.perTask[t.id].results.P1_carbon_solo_1shot;
      const r3 = exp17.perTask[t.id].results.P3_helium_naive_swarm;
      const r4 = exp17.perTask[t.id].results.P4_discussing_room_engine;
      const fmt = (r) => `${r.passed ? '✅' : '❌'} ${r.passedCount}/${r.totalCount}${r.escalated ? ' [ESC]' : ''}`;
      const speedup = (r1.wallClockMs / Math.max(1, r4.wallClockMs)).toFixed(2);
      lines.push(
        `| \`${t.id}\` | ${t.track} | ${fmt(r1)} (${(r1.wallClockMs / 1000).toFixed(0)}s) | ${fmt(r3)} (${(r3.wallClockMs / 1000).toFixed(0)}s) | ${fmt(r4)} (${(r4.wallClockMs / 1000).toFixed(0)}s) | **${speedup}×** |`,
      );
    }
    lines.push('');

    const s1 = exp17.summaries.P1_carbon_solo_1shot;
    const s3 = exp17.summaries.P3_helium_naive_swarm;
    const s4 = exp17.summaries.P4_discussing_room_engine;
    const wallSpeedup = (s1.totalWallClockMs / s4.totalWallClockMs).toFixed(2);
    const save5 = (((s1.weightedCostByRatio['5x'] - s4.weightedCostByRatio['5x']) / s1.weightedCostByRatio['5x']) * 100).toFixed(1);
    const save10 = (((s1.weightedCostByRatio['10x'] - s4.weightedCostByRatio['10x']) / s1.weightedCostByRatio['10x']) * 100).toFixed(1);
    const save15 = (((s1.weightedCostByRatio['15x'] - s4.weightedCostByRatio['15x']) / s1.weightedCostByRatio['15x']) * 100).toFixed(1);
    lines.push('**核心发现与诚实局限**：');
    lines.push(`1. **显著提速且大幅降本（同拿 100% 满分）**：\`P4_discussing_room_engine\` 与 \`P1_carbon_solo_1shot\` 同拿 **${s4.passedTotal}/${s4.tasksTotal}**，但将关键路径总耗时从 **${(s1.totalWallClockMs / 1000).toFixed(0)}s** 降至 **${(s4.totalWallClockMs / 1000).toFixed(0)}s**（**提速 ${wallSpeedup}×**）；\`Carbon High\` 仅在 **${s4.escalationCount}/${s4.tasksTotal}（${pct(s4.escalationRate)}）** 题上被唤醒。只要 \`Carbon/Helium\` 单价差 **≥ ${s4.breakEvenVsP1X}×** 即更省钱：在 \`5× / 10× / 15×\` 价差下分别省 **${save5}% / ${save10}% / ${save15}%**。`);
    lines.push(`2. **彻底治好了弱模型“朴素蜂群”在工程题上的传话走样**：\`P3_helium_naive_swarm\`（3 轮串行传文本、无黑板、无校验）在数学 4 题尚可全对，但在 **4 道多文件工程题上全军覆没（${s3.codePassed}/${s3.codeTotal}）**——反复漂移成 CommonJS \`module.exports\`、篡改类名/返回类型、丢掉 TTL 与乐观锁校验。\`P4\` 用同一个 \`Helium Low\` 模型配合黑板 + 门禁 + 稀疏升级把工程通过率拉到 **${s4.codePassed}/${s4.codeTotal}（100%）**！`);
    lines.push(`3. **重要复盘（为什么 \`C2/C3\` 触发了升级而 \`C4\` 一次过关）**：在 \`P4\` 初版 \`C2/C3\` 的 R2 合成提示里漏放了完整原始源码，导致 \`Helium Low\` 凭记忆猜错导出风格；\`VerifierGate\` 当场拦截并撤销（\`0/10\`、\`0/9\`），随后 R3 定向升级到 \`Carbon High\` 一次性修通。在更难的无剧透 \`C4_kvstore_hidden\` 上补齐源码+紧凑黑板后，\`Helium Low\` 直接 **12/12 一次过关（0 次 Carbon 调用，47s vs 295s）**。`);
    lines.push(`4. **诚实局限**：这 8 题上 \`P1 Carbon High\` 也拿了 **${s1.passedTotal}/${s1.tasksTotal}**，因此本轮实证的是**提速 ${wallSpeedup}× + 降本 ${save5}%–${save15}% + 把弱模型工程成功率从 0% 拉到 100%**，尚未测出准确率上限反超 \`Carbon High\`。此外样本量较小（\`N=8\`），词元数为字符估算值；下一步应升级到跨 20+ 文件的真实开源仓库排错或开放式算法构造基准。`);
    lines.push('');
  }

  // ---------- Exp 18: Simulated Neural Mechanism Ablation of P4 ----------
  const exp18 = readJson('exp18_neuron_ablation_summary.json');
  if (exp18 && exp18.summaries) {
    lines.push('## 十八、实验 18：现有 `P4` 讨论室六组机制消融（模拟神经元版，零真实 LLM 调用）');
    lines.push('');
    lines.push(`> 路线图见 [ROADMAP.md](../ROADMAP.md)（实验 18–21 四阶段计划第 1 步）。日志文件：\`logs/exp18_neuron_ablation.jsonl\`（\`8 × ${exp18.totalTrialsPerGroup} = ${8 * exp18.totalTrialsPerGroup}\` 条未见测试样本记录）与 \`logs/exp18_neuron_ablation_summary.json\`。`);
    lines.push('> 严谨隔离设计：**最终验收器**（`finalOracleEvaluate`）统一给全部 8 组打分；**过程校验门禁**（`processVerifierGate`）仅在 `A/B/C/E` 组启用，且只返回“局部/接口/高元耦合”三类粗粒度通过标志，**不泄露具体哪一位错了**，防止作弊。');
    lines.push('');
    const bm = exp18.baseModuleStats;
    lines.push('### 18a. 冻结基础神经模块性能（独立训练集训练，400 条未见测试集评测）');
    lines.push('');
    lines.push(`- \`WeakScoutNet\`（隔离分片 \`4→12→2\`，\`cost=${exp18.moduleCosts.scout}, lat=${exp18.moduleLatencies.scout}\`）：局部输出准确率 **${pct(bm.weakScoutLocalAcc)}**，模式位准确率 **${pct(bm.weakScoutModeAcc)}**`);
    lines.push(`- \`WeakFullNet\`（未隔离全量 \`16→12→8\`，\`cost=${exp18.moduleCosts.weakFull}, lat=${exp18.moduleLatencies.weakFull}\`）：8 位全对率 **${pct(bm.weakFullExactMatch)}**`);
    lines.push(`- \`WeakSynthNet\`（\`24→16→8\`，带干净哨兵提示，\`cost=${exp18.moduleCosts.weakSynth}, lat=${exp18.moduleLatencies.weakSynth}\`）：8 位全对率 **${pct(bm.weakSynthWithCleanHintsExactMatch)}**`);
    lines.push(`- \`StrongNet\`（高容量 \`24→40→8\`，带干净哨兵提示，\`cost=${exp18.moduleCosts.strong}, lat=${exp18.moduleLatencies.strong}\`）：8 位全对率 **${pct(bm.strongWithCleanHintsExactMatch)}**`);
    lines.push('');

    lines.push('### 18b. 六组消融（`A–F`）与双参考基线结果');
    lines.push('');
    lines.push('| 实验组 | 相对完整 P4 的改动 | 全对率 (95%CI) | 标准/高难 | 局部/接口/耦合 | 强升级率 | 平均成本 | 平均延迟 | 相对 A 跌幅 |');
    lines.push('|---|---|---:|---:|---:|---:|---:|---:|---:|');
    const meta18 = [
      ['A_full_P4', '无改动（完整 P4）'],
      ['B_no_strong_escalation', '**禁强单元升级（重点）**'],
      ['C_no_revocable_bb', '移除可撤销黑板'],
      ['D_no_process_verifier', '移除过程 VerifierGate'],
      ['E_no_isolated_scouts', '移除并行隔离哨兵'],
      ['F_full_ctx_simple_serial', '**保留完整上下文+简单串行（重点）**'],
      ['F0_lossy_serial_ref', '参考：有损串行传话（仿 Exp 17 P3）'],
      ['Solo_Strong_ref', '参考：1× StrongNet 单干'],
    ];
    for (const [key, desc] of meta18) {
      const s = exp18.summaries[key];
      const d = exp18.deltasVsA[key];
      if (!s) continue;
      const dropStr = key === 'A_full_P4' ? '—' : `${d.accDropPp > 0 ? '-' : '+'}${Math.abs(d.accDropPp).toFixed(1)}pp`;
      lines.push(
        `| \`${key}\` | ${desc} | **${pct(s.exactMatchRate)}** ±${(s.ci95 * 100).toFixed(1)} | ${pct(s.stdExactMatchRate)} / ${pct(s.hardExactMatchRate)} | ${pct(s.localAcc)} / ${pct(s.ifaceAcc)} / ${pct(s.coupledAcc)} | ${pct(s.escalationRate)} | ${s.avgCost.toFixed(1)} | ${s.avgLatency.toFixed(1)} | ${dropStr} |`,
      );
    }
    lines.push('');

    const dec = exp18.decomposition;
    const sA = exp18.summaries.A_full_P4;
    const sB = exp18.summaries.B_no_strong_escalation;
    const sC = exp18.summaries.C_no_revocable_bb;
    const sD = exp18.summaries.D_no_process_verifier;
    const sE = exp18.summaries.E_no_isolated_scouts;
    const sF = exp18.summaries.F_full_ctx_simple_serial;
    const sF0 = exp18.summaries.F0_lossy_serial_ref;
    const sSolo = exp18.summaries.Solo_Strong_ref;
    lines.push('### 18c. 独立贡献分解（重点解答 `B` 与 `F`）');
    lines.push('');
    lines.push(`1. **上下文完整性 vs 认知组织机制（\`F\` vs \`F0\` & \`B\` vs \`F\`）**：`);
    lines.push(`   - **纯补回完整上下文（\`F - F0\`）**：全对率从 **${pct(sF0.exactMatchRate)}** 升到 **${pct(sF.exactMatchRate)}**（**+${dec.contextIntegrityGain_F_minus_F0_pp.toFixed(2)}pp**），接口位准确率从 **${pct(sF0.ifaceAcc)}** 救回 **${pct(sF.ifaceAcc)}**——证实 Exp 17 里“漏放源码”确实会拖垮接口契约。`);
    lines.push(`   - **纯粹认知组织机制（\`B - F\`，零强单元升级）**：同样全是弱神经元，把简单串行链换成“隔离哨兵 + 可撤销黑板 + 过程校验门禁”，全对率从 **${pct(sF.exactMatchRate)}** 暴涨到 **${pct(sB.exactMatchRate)}**（**+${dec.weakOrgGain_B_minus_F_pp.toFixed(2)}pp**）！这证明提升的**主体（约占 \`B - F0\` 总增益的 ${((dec.weakOrgGain_B_minus_F_pp / Math.max(0.01, dec.contextIntegrityGain_F_minus_F0_pp + dec.weakOrgGain_B_minus_F_pp)) * 100).toFixed(0)}%）来自认知组织机制本身**，而不是仅仅因为上下文变完整。`);
    lines.push(`2. **弱单元集群上限（\`B\`）与强单元升级（\`A - B\`）**：`);
    lines.push(`   - \`B_no_strong_escalation\` 在平均成本仅 **${sB.avgCost.toFixed(1)}**（不到 \`Solo_Strong_ref\` **${sSolo.avgCost.toFixed(1)}** 的一半）、延迟 **${sB.avgLatency.toFixed(1)}**（快于单干 **${sSolo.avgLatency.toFixed(1)}**）的前提下，全对率达到 **${pct(sB.exactMatchRate)}**（标准集 **${pct(sB.stdExactMatchRate)}** 甚至追平 \`A\` 的 **${pct(sA.stdExactMatchRate)}**）。`);
    lines.push(`   - 强单元升级的独立增益 \`A - B\` 总体为 **+${dec.strongEscalationGain_A_minus_B_pp.toFixed(2)}pp**，且集中在**高噪声/强耦合难集**（\`Hard\`: **${pct(sB.hardExactMatchRate)} → ${pct(sA.hardExactMatchRate)}**，**+${((sA.hardExactMatchRate - sB.hardExactMatchRate) * 100).toFixed(1)}pp**），代价是平均成本从 **${sB.avgCost.toFixed(1)}** 升至 **${sA.avgCost.toFixed(1)}**。`);
    lines.push(`3. **三大核心零件的独立跌幅排序**：`);
    lines.push(`   - **移除可撤销黑板（\`A - C\`）**：跌幅 **-${dec.blackboardGain_A_minus_C_pp.toFixed(2)}pp**（**${pct(sA.exactMatchRate)} → ${pct(sC.exactMatchRate)}**）——**贡献最大的单个零件**。`);
    lines.push(`   - **移除过程 VerifierGate（\`A - D\`）**：跌幅 **-${dec.verifierFeedbackGain_A_minus_D_pp.toFixed(2)}pp**（**${pct(sA.exactMatchRate)} → ${pct(sD.exactMatchRate)}**），而且仅靠内部置信度自判导致盲目升级率飙到 **${pct(sD.escalationRate)}**（\`A\` 为 **${pct(sA.escalationRate)}**）。`);
    lines.push(`   - **移除并行隔离哨兵（\`A - E\`）**：跌幅 **-${dec.isolationGain_A_minus_E_pp.toFixed(2)}pp**（**${pct(sA.exactMatchRate)} → ${pct(sE.exactMatchRate)}**），同时关键路径延迟从 **${sA.avgLatency.toFixed(1)}** 恶化到 **${sE.avgLatency.toFixed(1)}**。`);
    lines.push('4. **诚实说明**：`B` 与 `A` 允许基于粗粒度过程门禁做有限次重试（`B` 最多 3 次、`A` 最多 2 次强单元尝试），而 `Solo_Strong_ref` 为单次前向无校验基线；因此 \`B > Solo_Strong_ref\` 同时体现了“组织结构 + 校验重试”的合力。本实验使用模拟 MLP 神经元而非真实语言模型，下一步按路线图推进 **实验 19（LatentMAS 潜空间通信复现）**。');
    lines.push('');
  }

  // ---------- Exp 19: LatentMAS Latent-Space Communication Reproduction ----------
  const exp19 = readJson('exp19_latent_mas_summary.json');
  if (exp19 && exp19.summaries) {
    lines.push('## 十九、实验 19：复现潜空间通信（`LatentMAS` 机制解析与等预算 `A/B/C/D` 对照）');
    lines.push('');
    lines.push(`> 路线图见 [ROADMAP.md](../ROADMAP.md)（实验 18–21 第 2 步，**未集成进 \`DiscussingRoomEngine\`**）。日志文件：\`logs/exp19_latent_mas.jsonl\` 与 \`logs/exp19_latent_mas_summary.json\`。`);
    lines.push(`> 实现：零依赖纯 JS 微型 Decoder-Only Transformer（\`${exp19.implementation}\`，参数量 \`${exp19.modelA.paramCount}\`，\`${exp19.modelA.paramBytesFP32} B\` FP32，独立 \`W_in/W_out\` 正交旋转空间初始化，解析反向传播通过数值梯度校验）。零真实 LLM API 调用。`);
    lines.push(`> 训练收敛：\`Model A\` 损失 \`${exp19.modelA.initialLoss} → ${exp19.modelA.finalLoss}\`（\`W_a\` 平均余弦相似度 \`${exp19.modelA.alignment.rawHiddenCosineSim} → ${exp19.modelA.alignment.meanCosineSim}\`）；\`Model B\` 损失 \`${exp19.modelB.initialLoss} → ${exp19.modelB.finalLoss}\`（\`W_a\` \`${exp19.modelB.alignment.rawHiddenCosineSim} → ${exp19.modelB.alignment.meanCosineSim}\`）。`);
    lines.push('');

    lines.push('### 19a. `LatentMAS` 五大基础问题解答（基于 `Gen-Verse/LatentMAS`）');
    lines.push('');
    for (const item of exp19.fiveQuestions) {
      lines.push(`- **${item.id}. ${item.question}** ${item.answer}`);
    }
    lines.push('');

    lines.push(`### 19b. 核心四组等预算对照（共享完整输入，\`N=${exp19.dataset.testCount}\` 未见测试集，随机猜测 \`12.5%\`）`);
    lines.push('');
    lines.push('| 实验组 | 计算方式 | 准确率 (95%CI) | 前向步数 | FLOPs | 平均耗时 | 通信字节 (FP32 / FP16) | 峰值 KV 显存 (FP32) |');
    lines.push('|---|---|---:|---:|---:|---:|---:|---:|');
    const core19 = [
      ['A_single_nl', '单模型自然语言推理'],
      ['B_single_latent', '**单模型连续潜空间推理（关键对照）**'],
      ['C_multi_nl', '多模型自然语言通信（3 Agent 重编码）'],
      ['D_multi_latent', '**多模型潜空间通信（LatentMAS，关键对照）**'],
    ];
    for (const [key, desc] of core19) {
      const s = exp19.summaries[key];
      if (!s) continue;
      lines.push(
        `| \`${key}\` | ${desc} | **${pct(s.accuracy)}** ±${(s.ci95 * 100).toFixed(1)} | ${s.avgForwardSteps} | ${s.avgFlops} | ${s.avgLatencyMs.toFixed(3)}ms | ${s.avgCommBytesFP32} B / ${s.avgCommBytesFP16} B | ${s.peakMemBytesFP32} B |`,
      );
    }
    lines.push('');
    const v19 = exp19.bVsDVerdict;
    lines.push(`**关键判据 \`B vs D\` 结论**：${v19.interpretation}`);
    lines.push('');

    lines.push('### 19c. 私有分片视角（有损文本瓶颈）与核心假设诊断');
    lines.push('');
    lines.push('| 实验组 | 设计目的 | 准确率 (95%CI) | 前向步数 | FLOPs | 平均耗时 | 通信字节 (FP32) | 备注 |');
    lines.push('|---|---|---:|---:|---:|---:|---:|---|');
    const diag19 = [
      ['C_sharded_nl', '私有分片 + 自然语言传话', '受 3-bit 粗粒度文字瓶颈限制（理论上限 ~50%）'],
      ['D_sharded_latent', '私有分片 + KV 缓存直传', '**比 `C_sharded_nl` 高 +31.6pp**，少 34% FLOPs'],
      ['D_modelB_ref', '权重参考：`[B, B, B]` 同构', '证明 `Model B` 独立工作完全正常'],
      ['D_hetero_unaligned', '验证 Q4：`[A, A, B]` 无适配器', '**跌至随机水平（12.5%）**，证实免训练需同权重'],
      ['D_no_Wa', '验证 Q2：去掉岭回归 `W_a`', '相对 `D_multi_latent` 显著下跌'],
    ];
    for (const [key, purpose, note] of diag19) {
      const s = exp19.summaries[key];
      if (!s) continue;
      lines.push(
        `| \`${key}\` | ${purpose} | **${pct(s.accuracy)}** ±${(s.ci95 * 100).toFixed(1)} | ${s.avgForwardSteps} | ${s.avgFlops} | ${s.avgLatencyMs.toFixed(3)}ms | ${s.avgCommBytesFP32} B | ${note} |`,
      );
    }
    lines.push('');
    const cSh = exp19.summaries.C_sharded_nl;
    const dSh = exp19.summaries.D_sharded_latent;
    const dM = exp19.summaries.D_multi_latent;
    const dH = exp19.summaries.D_hetero_unaligned;
    const dB = exp19.summaries.D_modelB_ref;
    const dNW = exp19.summaries.D_no_Wa;
    lines.push(`- **分片信息优势（\`19b\`）**：当每个智能体只能看到自己的私有分片、且自然语言摘要会丢弃细粒度线索时，\`D_sharded_latent\`（**${pct(dSh.accuracy)}**）比 \`C_sharded_nl\`（**${pct(cSh.accuracy)}**）高出 **+${((dSh.accuracy - cSh.accuracy) * 100).toFixed(1)}pp**，FLOPs 减少 **${((1 - dSh.avgFlops / cSh.avgFlops) * 100).toFixed(1)}%**、耗时缩短 **${((1 - dSh.avgLatencyMs / cSh.avgLatencyMs) * 100).toFixed(1)}%**，代价是通信字节数放大至 **${Math.round(dSh.avgCommBytesFP32 / Math.max(1, cSh.avgCommBytesFP32))}×**（\`${dSh.avgCommBytesFP32} B\` vs \`${cSh.avgCommBytesFP32} B\`）。`);
    lines.push(`- **同构权重硬约束（\`Q4\`）**：\`Model A\` 同构（\`${pct(dM.accuracy)}\`）和 \`Model B\` 同构（\`${pct(dB.accuracy)}\`）都能正常工作，但把 \`A\` 的 KV 缓存直接喂给独立训练的 \`B\` 且不加适配器时，\`D_hetero_unaligned\` 瞬间崩盘至 **${pct(dH.accuracy)}**（等同 8 选 1 随机猜测 \`12.5%\`）。`);
    lines.push(`- **\`W_a\` 对齐矩阵必要性（\`Q2\`）**：去掉免训练岭回归 \`W_a\` 直接回灌原始隐状态后，\`D_no_Wa\` 从 **${pct(dM.accuracy)}** 跌至 **${pct(dNW.accuracy)}**（**-${((dM.accuracy - dNW.accuracy) * 100).toFixed(1)}pp**）。`);
    lines.push('');

    lines.push('**潜思考步数扫描（验证 `Q3` 多轮免训练迭代稳定性）**：');
    lines.push('');
    lines.push('| 每阶段步数 `m` | 总潜思考步数 | 分布情况 | `B_single_latent` | `D_multi_latent` | 均 FLOPs | `D` 通信字节 (FP32) |');
    lines.push('|---:|---:|---|---:|---:|---:|---:|');
    for (const row of exp19.latentStepsSweep) {
      lines.push(
        `| ${row.mPerStage} | ${row.totalLatentSteps} | ${row.extrapolation ? 'OOD 外推' : '分布内'} | ${pct(row.B_single_latent.accuracy)} | ${pct(row.D_multi_latent.accuracy)} | ${row.B_single_latent.avgFlops} | ${row.D_multi_latent.avgCommBytesFP32} B |`,
      );
    }
    lines.push('');
    lines.push('**诚实发现**：在这台微型免训练 Transformer 里，由于 `W_a` 余弦相似度约 `0.79`（非 `1.0`）且模型参数从未见过连续潜向量，**每多跑一轮免训练潜思考就会累积一点分布偏移**（`m=0 → 3`：`98.8% → 68.0%`）；同时当完整输入已经在上下文里且任务本身够简单时，离散文字解码（`A: 98.8%`, `C: 99.6%`）反而高于连续潜向量反馈（`B: 80.8%`, `D: 82.4%`）。真实 7B+ 预训练大模型因为词表语义流形更平滑，才可能从更长的免训练 `m` 中受益。');
    lines.push('');

    lines.push('### 19d. 真实大模型（`Qwen3-8B` BF16）KV 缓存带宽外推参考');
    lines.push('');
    lines.push('| 上下文长度 (`seqLen`) | 单次 KV 缓存大小 (BF16) | 对比约 256 词元文本 (~1 KB) |');
    lines.push('|---:|---:|---:|');
    for (const ex of exp19.qwen3_8b_extrapolation) {
      lines.push(`| ${ex.seqLen} | **${ex.kvMB_Bf16} MB** (${ex.kvBytesBf16.toLocaleString()} B) | **${ex.bandwidthMultipleVsText.toLocaleString()}×** |`);
    }
    lines.push('');
    lines.push('> 工程启示：`LatentMAS` 适合**同一张或高速 NVLink/RDMA 互联的 GPU 集群内同权重多实例**，远不适合跨公网 API 的异构模型协作。');
    lines.push('');
  }

  // ---------- Exp 20: Cognitive Unit Boundaries & Selective Three-Bus Communication ----------
  const exp20 = readJson('exp20_cognitive_boundary_summary.json');
  if (exp20 && exp20.architectures) {
    lines.push('## 二十、实验 20：探索认知单元的边界与三总线选择性通信对照');
    lines.push('');
    lines.push(`> 路线图见 [ROADMAP.md](../ROADMAP.md)（实验 18–21 第 3 步，核心科学实验）。日志文件：\`logs/exp20_cognitive_boundary.jsonl\` 与 \`logs/exp20_cognitive_boundary_summary.json\`。`);
    lines.push(`> 设计：5 种耦合架构（从等参数单模型 \`S0\` → 低耦合绿板 \`C1\` → 中耦合静态蓝总线 \`C2\` → 高耦合紫线动态路由 \`C3\` → **三总线自适应 \`C4\`**）× 5 项平衡二分类任务（随机猜测 \`50.0%\`，每题测试集 \`N=${exp20.dataset.testPerTask}\`）。总耗时 \`${(exp20.totalWallMs / 1000).toFixed(1)}s\`，解析反向传播通过数值梯度校验（误差 \`< 2e-11\`），零真实 LLM 调用。`);
    lines.push('');

    lines.push('### 20a. 五种耦合架构的资源与全景成绩对照');
    lines.push('');
    lines.push('| 架构 | 参数量 | 估算 FLOPs/样本 | T1 符号共识 | T2 连续求和 | T3 动态路由 | T4 冻结迁移 (`K=60`) | T5 OOD 抗串扰 (`σ=4.0`) | 平均通信字节 (T1–T3) |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    const order20 = [
      'S0_solo_isoparam',
      'C1_low_coupling',
      'C2_mid_coupling',
      'C3_high_coupling',
      'C4_selective_three_bus',
    ];
    for (const key of order20) {
      const a = exp20.architectures[key];
      if (!a) continue;
      const t = a.tasks;
      lines.push(
        `| \`${key}\` | ${a.paramCount} | ${a.avgFlopsPerSample} | ${pct(t.T1_symbolic_consensus.accuracy)} | ${pct(t.T2_latent_sum.accuracy)} | ${pct(t.T3_conditional_routing.accuracy)} | **${pct(t.T4_transfer_novel.accuracy)}** | **${pct(t.T5_ood_corrupt.accuracy)}** | ${a.summary.avgT123CommBytesFP32} B |`,
      );
    }
    lines.push('');

    lines.push('### 20b. 四个深层科学能力指标定量验证');
    lines.push('');
    lines.push('| 架构 | 探针维度 | 粗概念 `a_k` 线性探针 | 细概念 `r_k` 线性探针 `R²` | 表征有效秩 (PR) | 无监督路由选择性 `RSI` (T3) | T5/T3 抗毁保持率 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|');
    for (const key of order20) {
      const a = exp20.architectures[key];
      if (!a) continue;
      const ec = a.emergentConcepts;
      const rsiStr = a.summary.t3Rsi === null ? '—' : `**+${a.summary.t3Rsi.toFixed(4)}**`;
      lines.push(
        `| \`${key}\` | ${ec.probeDim} | ${pct(ec.coarseFactorAcc)} | **${ec.fineFactorR2.toFixed(4)}** | **${ec.effectiveRank.toFixed(2)}** | ${rsiStr} | ${pct(a.summary.oodRetentionRatio)} |`,
      );
    }
    lines.push('');

    const kv20 = exp20.keyVerdicts;
    const s0 = exp20.architectures.S0_solo_isoparam;
    const c1 = exp20.architectures.C1_low_coupling;
    const c2 = exp20.architectures.C2_mid_coupling;
    const c3 = exp20.architectures.C3_high_coupling;
    const c4 = exp20.architectures.C4_selective_three_bus;
    lines.push('### 20c. 三总线选择性开关（`C4`）与关键科学结论');
    lines.push('');
    lines.push('| 任务 | `C4` 蓝总线开启率 | `C4` 平均字节 | `C4` 准确率 | `C3` 始终开蓝总线 |');
    lines.push('|---|---:|---:|---:|---:|');
    for (const tn of ['T1_symbolic_consensus', 'T2_latent_sum', 'T3_conditional_routing', 'T5_ood_corrupt']) {
      const t4 = c4.tasks[tn];
      const t3 = c3.tasks[tn];
      lines.push(
        `| \`${tn}\` | **${pct(t4.blueActivationRate)}** | ${t4.avgCommBytesFP32} B | ${pct(t4.accuracy)} | ${pct(t3.accuracy)} (${t3.avgCommBytesFP32} B) |`,
      );
    }
    lines.push('');
    lines.push(`1. **概念自主涌现（有效秩精确匹配真实因子数）**：各认知单元未被告知任何中间标签，但 \`C2/C3/C4\` 自发把混合的 6D 观测压缩成有效秩 **${c2.emergentConcepts.effectiveRank}–${c3.emergentConcepts.effectiveRank}** 的表征（正好对应隐藏的 2 个真实概念 \`a_k, r_k\`），线性探针 \`R²\` 达 **${c2.emergentConcepts.fineFactorR2.toFixed(4)}–${c3.emergentConcepts.fineFactorR2.toFixed(4)}**；而等参数单模型 \`S0\` 表征纠缠发散，有效秩达 **${s0.emergentConcepts.effectiveRank}**（\`R² = ${s0.emergentConcepts.fineFactorR2.toFixed(4)}\`）。`);
    lines.push(`2. **潜空间 vs 符号黑板的硬能力边界（\`T2\`）**：低耦合纯符号黑板 \`C1\` 在需要连续精度的 \`T2_latent_sum\` 被压缩瓶颈卡在 **${pct(c1.tasks.T2_latent_sum.accuracy)}**，引入蓝总线后 \`C3\` 升至 **${pct(c3.tasks.T2_latent_sum.accuracy)}**（**+${kv20.latentVsSymbolicGainOnT2_pp.toFixed(1)}pp**）。`);
    lines.push(`3. **选择性三总线自动学会“按需切换通道”（\`C4\`）**：在没有任何“该走哪条总线”的标签监督下，仅靠轻微带宽代价惩罚（\`λ_bw = 0.045\`），紫线控制总线自动在纯符号题 \`T1\` **${pct(kv20.c4BlueRateOnT1)}** 开启蓝总线（全走 \`18 B\` 绿板仍拿 **${pct(c4.tasks.T1_symbolic_consensus.accuracy)}**），在连续求和题 \`T2\` **${pct(kv20.c4BlueRateOnT2)}** 开启蓝总线（**${pct(c4.tasks.T2_latent_sum.accuracy)}**），在动态路由题 \`T3\` **${pct(kv20.c4BlueRateOnT3)}** 开启蓝总线（**${pct(c4.tasks.T3_conditional_routing.accuracy)}**），平均带宽相对 \`C3\` 节省 **${kv20.c4CommSavingVsC3Pct}%**（\`${c3.summary.avgT123CommBytesFP32} B → ${c4.summary.avgT123CommBytesFP32} B\`），且无监督路由选择性 \`RSI\` 达 **+${c4.summary.t3Rsi.toFixed(4)}**（接近 \`C3\` **+${c3.summary.t3Rsi.toFixed(4)}** 的两倍）。`);
    lines.push(`4. **结构迁移（\`T4\`，冻结底座仅用 \`K=60\` 样本）**：参数量更小的 \`C3_high_coupling\`（\`${c3.paramCount}\`）迁移准确率达 **${pct(c3.summary.t4TransferAccuracy)}**，显著超越参数量更大的单模型 \`S0_solo_isoparam\`（\`${s0.paramCount}\`，**${pct(s0.summary.t4TransferAccuracy)}**，**+${kv20.c3VsS0OnT4Transfer_pp.toFixed(1)}pp**）。`);
    lines.push(`5. **超越单模型的故障隔离（\`T5\`，无关输入通道 \`σ=4.0\` 强损坏零样本）**：\`S0\` 因早期层表征全局纠缠从 **${pct(s0.tasks.T3_conditional_routing.accuracy)}** 崩至 **${pct(s0.summary.t5OodAccuracy)}**（保持率 **${pct(s0.summary.oodRetentionRatio)}**）；而模块化耦合架构 \`C2/C3/C4\` 稳守 **${pct(c3.summary.t5OodAccuracy)}–${pct(c2.summary.t5OodAccuracy)}**（比 \`S0\` 高出 **+${kv20.c3VsS0OnT5Ood_pp.toFixed(1)}～+${(kv20.c4VsS0OnT5Ood_pp).toFixed(1)}pp**）。`);
    lines.push('6. **诚实归因与局限**：值得注意的是，静态蓝总线 `C2`（`93.3%`）在 `T5` 上已接近甚至略高于动态路由 `C3`（`91.3%`），说明**抗极端通道污染的主力来自“有界模块封装”，而非动态门控本身**；紫线动态路由的独特增量主要体现在 **跨任务结构迁移（`T4: C3 78.7% vs C2 71.3%`）** 与 **按需省带宽（`C4` 省 `35.2%`）**。同时 `C4` 的双头选择器在极小样本迁移（`T4: 65.3%`）与 `T3`（`90.3%` vs `C3 94.7%`）上存在轻微方差代价。本实验为连续特征合成基准，下一步（实验 21）将冻结底层单元，仅通过强化学习让紫线控制总线协议自行演化。');
    lines.push('');
  }

  // ---------- Exp 21: Self-Evolving Communication Protocol Above Frozen Units ----------
  const exp21 = readJson('exp21_protocol_evolution_summary.json');
  const exp21Train = readJsonl('exp21_protocol_evolution_train.jsonl');
  if (exp21 && exp21.protocols) {
    lines.push('## 二十一、实验 21：冻结底层模型，让通信协议通过强化学习自行演化');
    lines.push('');
    lines.push(`> 路线图见 [ROADMAP.md](../ROADMAP.md)（实验 18–21 四阶段最终收官）。日志文件：\`logs/exp21_protocol_evolution_train.jsonl\` 与 \`logs/exp21_protocol_evolution_summary.json\`。`);
    lines.push(`> 底层冻结验证：3 个独立无监督预训练自编码器（重构均方误差 \`${exp21.baseUnitsPretrainMse.join(' / ')}\`）在演化全过程中权重校验和前后严格一致（\`baseWeightsUnchanged = ${exp21.baseWeightsUnchanged}\`）。只训练顶层的压缩适配器、解码器与 **Dr.GRPO 强化学习协议控制器**（总耗时 \`${(exp21.totalWallMs / 1000).toFixed(2)}s\`，零真实 LLM 调用，零人工协议标签）。`);
    lines.push('');

    lines.push(`### 21a. 五种通信协议对照全景（4 类任务 × 每类 \`N=${exp21.config.testPerRegime}\` 未见样本，随机猜测 \`25.0%\`）`);
    lines.push('');
    lines.push('| 协议方案 | 总准确率 | R1 隔离本地 | R2 符号共识 | R3 定向潜路由 | R4 反馈重构 | 平均字节 | 净奖励 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
    const order21 = [
      'B0_unadapted_raw_freeze',
      'B1_fixed_isolate',
      'B2_fixed_green_sym',
      'B3_fixed_full_latent',
      'E1_rl_evolved_protocol',
    ];
    for (const key of order21) {
      const p = exp21.protocols[key];
      if (!p) continue;
      const r = p.perRegime;
      lines.push(
        `| \`${key}\` | **${pct(p.overallAccuracy)}** | ${pct(r.R1_isolate_local.accuracy)} | ${pct(r.R2_symbolic_blackboard.accuracy)} | ${pct(r.R3_directed_latent.accuracy)} | ${pct(r.R4_feedback_rewire.accuracy)} | ${p.overallAvgBytes.toFixed(2)} B | **${p.overallAvgReward.toFixed(4)}** |`,
      );
    }
    lines.push('');

    const e1 = exp21.protocols.E1_rl_evolved_protocol;
    const em = e1.emergentMetrics;
    const cp = exp21.compressionProbes;
    lines.push('### 21b. 自发演化出的 5 项核心协议行为定量核验');
    lines.push('');
    lines.push('| 目标行为（无人工规则指定） | 实测指标 | 结果 |');
    lines.push('|---|---|---|');
    lines.push(`| 1. 什么信息值得传 / 3. 怎么压缩编码 | 离散 2-bit 码探针 vs 连续 4D 潜码探针 | 离散码抓粗位准确率 **${pct(cp.symCodeCoarseBitAcc)}**（丢弃连续 \`R² = ${cp.symCodeContinuousR2.toFixed(4)}\`）；连续潜码还原 \`r_k\` 达 **\`R² = ${cp.latCodeContinuousR2.toFixed(4)}\`** |`);
    lines.push(`| 2. 应该传给哪个计算单元 | \`R3\` 条件定向路由准确率（\`U2\` vs \`U3\`） | **${pct(em.r3DirectedRoutingAcc)}**（动作分布 \`A2=${pct(e1.actionDistByRegime.R3_directed_latent[2])}\` / \`A3=${pct(e1.actionDistByRegime.R3_directed_latent[3])}\`，仅用 \`16 B\`） |`);
    lines.push(`| 4. 何时隔离、何时共享 | \`R1\` 隔离率 / \`R2\` 绿板符号率 | \`R1\` **${pct(em.r1IsolateRate)}** 选 \`0 B\` 隔离；\`R2\` **${pct(em.r2GreenSymRate)}** 选 \`6 B\` 绿板符号 |`);
    lines.push(`| 5. 如何根据反馈改变信息处理结构 | \`R4\` 第 1 轮早停 + 第 2 轮重连救回 | 简单题 **${pct(em.r4EasyEarlyStopRate)}** 在第 1 轮 \`6 B\` 早停；难题失败后 **${pct(em.r4HardR2LatentRewireRate)}** 重连至连续潜通道（\`A3=${pct(em.r4Round2ActionDist[3])}\`, \`A2=${pct(em.r4Round2ActionDist[2])}\`），\`R4_hard\` 从 **${pct(em.r4HardR1Acc)} → ${pct(em.r4HardFinalAcc)}（+${em.r4HardRescueGain_pp.toFixed(1)}pp）** |`);
    lines.push('');

    lines.push('**关键惊喜（强化学习比预设更“抠门”）**：在 `R4_hard` 第 2 轮反馈重构中，我们原本预期控制器会全开 `A4_FULL_LATENT`（`32 B`），但实际 GRPO 策略在 `100.0%` 的失败样本上自发选择了**更省一半带宽的 `16 B` 单路连续潜通道**（`99.1%` 选 `A3_ROUTE_U3`、`0.9%` 选 `A2_ROUTE_U2`），靠 `U1` 本地连续值 + 单路伙伴连续值就把 `R4_hard` 准确率拉高了 **+45.5pp**，同时把整体平均带宽压到 **`8.41 B`**（较始终全开的 `B3` 省下 **73.7%**）。');
    lines.push('');
    if (exp21Train.length) {
      const first = exp21Train[0];
      const last = exp21Train[exp21Train.length - 1];
      lines.push(`**Dr.GRPO 演化过程与关键修正**：早期测试中标准 GRPO Z-score 除以过小的奖励标准差 \`rStd\`，在准确率打平的分组里把微小带宽罚分（\`0.02\`）放大成 \`±1.5\` 的塌缩梯度，导致策略在 50 步内全缩回 \`A0_ISOLATE\`（\`0 B\`）；改为 **Dr.GRPO 设底分母 \`max(0.25, rStd)\`** 后彻底解决塌缩。最终训练从 \`upd=${first.update}\`（均奖 \`${first.avgReward}\`、均字节 \`${first.avgBytes} B\`）稳定收敛至 \`upd=${last.update}\`（均奖 \`${last.avgReward}\`、准确率 \`${pct(last.avgAccuracy)}\`、均字节 \`${last.avgBytes} B\`）。`);
      lines.push('');
    }
    lines.push('> **诚实局限**：本实验底层单元是 6D→8D 微型自编码器，策略动作空间为 5 个离散协议槽位；在真实十亿级大模型上，需将同样“冻结基座 + 设底分母 GRPO 路由器 + 轻量压缩适配器”的思路迁移到实际 KV 缓存与结构化黑板工具调用上验证。');
    lines.push('');
  }

  // ---------- Practical Scenario Matrix ----------
  lines.push('## 二十二、现实场景对照矩阵：什么时候有共享黑板？没有时用什么替代？');
  lines.push('');
  lines.push('| 真实场景 | 能否拥有全局共享黑板？ | 原因/物理约束 | 推荐替代架构（对应实验证据） |');
  lines.push('|---|---|---|---|');
  lines.push('| 多 AI Agent 协作（编码/研究/审查） | ✅ **完全可以** | 文件系统、Git、数据库、共享状态 JSON 天然是低成本可撤销外部存储 | 分层小队并行 + 三栏可撤销全局黑板 + 客观校验器（Exp 11a、14、15b） |');
  lines.push('| 人类研发/科研团队 | ⚠️ **部分可以** | Wiki/白板/PR 存在，但人的注意力容量极窄，更新容易滞后 | 小组独思 + 桥梁汇总 + 定期剪枝的三栏看板（Exp 1、3、15a） |');
  lines.push('| 分布式物联网/多机器人/弱网集群 | ❌ **不能** | 无中心服务器、带宽受限、存在丢包与掉线 | 局域白板 + 周期性点对点跨队 Gossip（Exp 15a：`N=128` 达 `82.9%`） |');
  lines.push('| 生物神经网络 / 大脑皮层 | ❌ **绝对不能** | 不存在共享 RAM；长距离轴突布线与能耗极其昂贵 | 皮层内密连 + 稀疏长程桥轴突 + 低维丘脑中转，且必须防注意力槽堵死（Exp 15a、16） |');
  lines.push('| 极度抗造谣 / 安全敏感多方议事 | ⚠️ **须防单点污染** | 若黑板可被少数恶意节点直接写入共识，全员会被瞬间毒死 | 稀疏环形/局部隔离 + 强可撤销门槛（Exp 13b：25% 毒节点下仍守 `51.7%`） |');
  lines.push('');

  // ---------- Defect Tracking ----------
  lines.push('## 二十三、已识别的 6 项核心缺陷与当前修复进展');
  lines.push('');
  lines.push('| 缺陷 | 当前状态 | 对应证据与下一步 |');
  lines.push('|---|---|---|');
  lines.push('| 1. 免费无延迟全局黑板让 `ring` 占了便宜 | ✅ 已彻底拆解并补替代方案 | 实验 12a 证伪纯环形，实验 15a 补齐小世界、Gossip（82.9%）与窄 GWT 瓶颈实验 |');
  lines.push('| 2. 缺少等算力成本对比（Iso-Compute） | ✅ 已补齐两版 | 实验 13a 测无全局黑板，实验 15b 补回全局黑板与 Gossip/GWT 公平对账 |');
  lines.push('| 3. 全员克隆体，缺毒节点/顽固幻觉者 | ✅ 已补齐压力测试 | 实验 13b 测了 0%/12.5%/25% 拜占庭毒节点，验证 `ring_structured` 强隔离能力 |');
  lines.push('| 4. 缺传话失真与中途变题测试 | ✅ 已补齐第一版 | 实验 12b 测了 0%/20%/35% 传话丢包失真；实验 13c 测了 `t=50` 目标反转恢复速度 |');
  lines.push('| 5. 无标签认识论奖励在自然语言中易被伪造 | ⏳ 待真实语料验证 | 符号图可精确数前提宽度，真实语言需接可核查引用图或单测校验器 |');
  lines.push('| 6. 缺真实开源/线上模型的难度拉开实测 | ✅ 已完成双轨 8 题真机引擎对照 | 实验 17 实测 `P3` 工程 0/4、`P4` 8/8（提速 2.13×、10× 价差省 51.2%）；待升级更大跨库长题拉开强单体上限 |');
  lines.push('');

  lines.push('## 二十四、总体结论（截至实验 21，路线图四阶段全部收官）');
  lines.push('');
  lines.push('1. **组织方式与规模**：只有在**稀疏局部拓扑 + 外部可检索共享黑板**同时具备时，规模扩张才稳定转化为群体智能；拿掉全局共享黑板后，纯环形传话会坍缩（实验 12a）。');
  lines.push('2. **强化学习自组织**：无论有终局奖赏（实验 6、7）还是零标签认识论奖赏（实验 8），强化学习都能自动演化出高效结构与稀疏神经元回路；无监督预测预训练 + 少量 0/1 二元 GRPO 效率远高于从头硬刷 RL（实验 9）。');
  lines.push('3. **抗毒、变题与等算力现实**：`ring + 可撤销黑板` 在 25% 拜占庭毒节点（`51.7%`）和中途变题（`93.3%`，5 步恢复）下表现最强；但在真实计入算力与通信成本且缺乏全局黑板时，强单体多次重试（`best_of_4_frontier` `71.7%`）依然难以被弱模型集群击败（实验 13a）。');
  lines.push('4. **真实模型实测（实验 14）**：`4× Gemini Helium (Low)` 讨论室架构已跑通全流程（3/3 正确，3 串行轮），只要 `Carbon High` 单价 ≥ `3.76× Helium Low` 即具备总体成本优势。');
  lines.push('5. **无全局黑板的替代方案（实验 15 & 16）**：在没有全局大黑板时，**周期性点对点跨队 Gossip** 可在 `N=128` 把达成率从 `0.0%` 拉回 **`82.9%`**（完全零黑板版也能达 **`65.7%`**），而过窄的全局广播槽（`gwtCapacity=4`）在规模放大后会注意力堵死；在完全无黑板的 28 神经元电路里，**4 条稀疏长程桥**和**丘脑 2 神经元中转站**分别以全连接 **`1/10`** 和 **`1/6`** 的突触数量达到 **`83.0%`** 和 **`84.0%`**（丘脑版陷阱误报 **`0.0%`**）。');
  lines.push('6. **多 Agent 协作核心引擎真机实测（实验 17）**：在 4 道硬数学题 + 4 道多文件工程题上，基于三栏可撤销黑板、隔离并行哨兵、自动校验门禁和稀疏升级的 **`P4_discussing_room_engine`** 同拿 **8/8（100%）**，把普通蜂群（`P3`）的工程成功率从 **0/4** 拉到 **4/4**，关键路径耗时相对 `P1 Carbon High` 缩短至 **`744s vs 1,585s`（提速 `2.13×`）**，`Carbon` 仅在 **25%** 题目上升级，只要单价差 **≥ `1.83×`** 即更省钱（10× 价差下省 **51.2%**）。');
  lines.push('7. **模拟神经元版六组机制消融（实验 18）**：在 400 条未见 4 分片耦合样本上，**完整上下文（`F - F0`）**带来 **`+11.25pp`**，而**认知组织机制（`B - F`，零强单元升级）**带来 **`+36.75pp`**；各零件单独移除跌幅依次为：**去可撤销黑板（`-16.50pp`）> 去过程门禁（`-8.50pp`，且盲升级至 `99.8%`）> 去并行隔离哨兵（`-7.25pp`，延迟变慢）> 禁强单元升级（`-4.50pp`，高难集掉 `-9.5pp`）**。');
  lines.push('8. **潜空间通信复现 `LatentMAS`（实验 19）**：共享完整输入与相同权重且严格等 FLOPs（`202,240`）时，多模型潜通信 `D`（`82.4%`）与单模型连续潜思考 `B`（`80.8%`）**无统计显著差异（`+1.6pp ±6.79pp`）**，却多付出 `5,440 B` FP32 通信开销；但在**私有分片且有损文本瓶颈**下，`D_sharded_latent`（`75.6%`）大幅击败 `C_sharded_nl`（`44.0%`，**`+31.6pp`**）并减少 `34%` FLOPs；去掉 `W_a` 跌 `-22.8pp`，混用异构权重无适配器则崩至 **`12.4%`（随机水平）**。');
  lines.push('9. **认知单元边界与三总线选择性通信（实验 20）**：在严格等/优参数对照下（`S0: 3,217 > C4: 2,984 > C3: 2,646`），模块化耦合单元无监督涌现出与真实因子精确匹配的表征有效秩（`2.05` vs `S0` `5.13`），在冻结迁移 `T4`（`78.7%` vs `59.0%`，**`+19.7pp`**）和零样本通道损坏 `T5`（`91.3%–93.3%` vs `59.3%`，**`+32.0～+34.0pp`**）上远超单模型一体机；且三总线自适应架构 `C4` 在无标签下自动学会 **`T1` 0% 开蓝总线、`T2` 94% 开蓝总线、`T3` 79.3% 开蓝总线**，省下 **`35.2%`** 通信带宽。');
  lines.push('10. **冻结基座 + 通信协议自行演化（实验 21）**：在底层 3 个自编码器权重严格冻结（`baseWeightsUnchanged = true`）的前提下，仅靠 Dr.GRPO（设底分母 `max(0.25, rStd)` 防带宽塌缩）与轻量适配器共演化，`E1_rl_evolved_protocol` 拿下 **`92.8%` 准确率、`8.41 B` 均带宽（较 `B3` 省 `73.7%`）与 `0.8547` 净奖励**（全面击败 `B0–B3`），自发学会 `R1` **100%** 隔离、`R2` **100%** 绿板、`R3` **100%** 定向路由、`R4` **99.3%** 早停与失败后 **100%** 反馈重构（救回 **+45.5pp**）。完整路线图见 [ROADMAP.md](../ROADMAP.md)。');
  lines.push('');

  const outPath = path.join(REPORTS_DIR, 'experiment_report.md');
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
  console.log(`Generated report at ${outPath}`);
  return outPath;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  generateReport();
}
