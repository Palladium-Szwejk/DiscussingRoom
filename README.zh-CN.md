> [English README](./README.md) | 简体中文说明

# DiscussingRoom 讨论室模型 · 验证与强化学习自组织实验

对应 [Blueprint.md](./Blueprint.md)（[中文原稿](./Blueprint.zh-CN.md)）的零依赖 Node.js + 浏览器双图验证平台。

## 目录结构

- `src/rng.js` — 确定性种子 PRNG（Mulberry32）
- `src/problemGraph.js` — 3 种问题图预设（`synthesis_with_trap`、`multi_trap_maze`、`deep_serial_chain`）
- `src/network.js` — 讨论网络拓扑（`isolated`、`all_to_all`、`ring`、`groups_bridge`、`star_leader`、`modular_clusters`、`small_world_clusters`）
- `src/simulation.js` — 离散时间主模拟器（支持局部/分层白板、跨队 Gossip、小容量 GWT 中转、噪声、毒节点与中途变题，Node/浏览器共用）
- `src/runDeepExperiments.js` — Exp 1–5 批量对照与能力降级/跨任务实验（逐次写 JSONL 日志）
- `src/rlTopology.js` — **Exp 6**：REINFORCE 策略梯度自动演化讨论网络拓扑、权重与发言偏置
- `src/rlNeurons.js` — **Exp 7**：12 神经元循环网络**三因子局部强化学习**（无反向传播 + 结构剪枝 + 因果损毁消融）
- `src/proceduralGraph.js` — 随机未知问题图生成器（每次训练/测试面对全新未知问题）
- `src/rlDynamicRoom.js` — **Exp 8**：未知问题图 + 场内动态拓扑重连（无监督认识论内在 GRPO vs 朴素共识内在 GRPO vs 仅终局结果 GRPO）
- `src/rlNeuronsUnsup.js` — **Exp 9**：简化神经元**无监督预测预训练 + 稀疏 0/1 二元 GRPO 后训练**
- `src/scalingExperiments.js` — **Exp 10 & Exp 11**：`N=1→64` 规模标度律与“小模型组织 vs 单个大模型”对照实验
- `src/realismExperiments.js` — **Exp 12 & Exp 13**：去全局黑板（局部/分层白板）、传话衰减噪声、`N=16→256`、等算力前沿、拜占庭毒节点与中途变题
- `src/llmPilotPuzzles.js` & `src/recordExp14Pilot.js` — **Exp 14**：真实大模型实测（`1× Gemini Carbon (High)` vs `4× Gemini Helium (Low)`）
- `src/noBlackboardExperiments.js` — **Exp 15**：无全局黑板物理替代方案（小世界捷径、跨队 Gossip、窄 GWT 广播瓶颈、零黑板 Gossip）与等算力重检
- `src/rlModularNeurons.js` — **Exp 16**：完全无黑板 28 神经元模块化回路三因子局部 RL（断联 vs 全连接 vs 4 条长程桥 vs 丘脑中转站）
- `src/engine/` — **`DiscussingRoom` 多 Agent 核心引擎**（`blackboard.js` 三栏可撤销黑板、`verifier.js` 数学与隔离单测门禁、`ledger.js` 成本/耗时账本、`orchestrator.js` 异构分级调度器）
- `benchmarks/` — **双轨 8 题原创硬基准**（`mathTrack.js` 4 道数学/组合优化题、`codeTrack.js` + `code_tasks/` 4 个多文件 Node.js 工程排错题、`verifyBenchmarks.js` 唯一性与隔离验证）
- `src/recordExp17Benchmark.js` — **Exp 17**：真实 `Gemini Carbon (High)` vs `Gemini Helium (Low)` 4 协议真机硬对照与 `VerifierGate` 全量审计
- `src/exp18AblationNeurons.js` — **Exp 18**：模拟神经元版 `P4` 六组机制消融（A–F + F0/Solo 参考，独立最终验收器）
- `src/miniTransformer.js` — 零依赖微型 Decoder-Only Transformer（独立 `W_in/W_out`、精确反向传播、增量 KV 缓存、免训练岭回归对齐矩阵 `W_a`）
- `src/exp19LatentMAS.js` — **Exp 19**：复现 `LatentMAS` 潜空间通信（5 大机制问题、等 FLOPs `A/B/C/D` 对照、分片视角、异构权重与无 `W_a` 诊断）
- `src/exp20CognitiveBoundary.js` — **Exp 20**：探索认知单元边界与三总线选择性通信 5 架构 × 5 任务对照（概念涌现、动态路由、冻结迁移与 OOD 故障隔离）
- `src/exp21ProtocolEvolution.js` — **Exp 21**：冻结无监督预训练底层单元，仅通过 Dr.GRPO 强化学习与适配器共演化通信协议（5 项自主协议行为验证）
- `ROADMAP.md` — 实验 18–21 四阶段后续探索路线图
- `src/generateReport.js` — 仅从 `logs/` 读取真实原始数据，自动统计并生成 `reports/experiment_report.md`
- `src/generateGuide.js` — 仅从 `logs/` 读取真实原始数据，生成零门槛教学版 `reports/实验解读.md`
- `src/runAllSuite.js` — 一键运行 Exp 1–13、15–16 并重新生成两份报告
- `src/server.js` + `public/` — 零依赖双图交互可视化页面（支持切换 3 种问题图预设与 30 次批量对比）
- `logs/` — 真实逐次运行原始数据日志（JSONL / JSON）
- `reports/experiment_report.md` — 技术统计版实验报告
- `reports/实验解读.md` — 教学版实验解读（面向少代码/初学者，随每次新实验同步更新）
- `test/sim.test.js` — 确定性、不变量、RL 收敛与报告生成自动化测试

## 快速运行

要求 Node.js >= 20（无需 `npm install`）：

```bash
# 运行 Exp 1–13、15–16，写入 logs/ 并生成 reports/experiment_report.md 与 reports/实验解读.md
npm run exp:all

# 分项运行
npm run exp:deep       # Exp 1-5
npm run exp:rl-topo    # Exp 6: 宏观拓扑 REINFORCE 自组织
npm run exp:rl-neuron  # Exp 7: 微观神经元三因子局部 RL
npm run exp:neuron-pretrain  # Exp 9: 神经元预训练 + 二元 GRPO
npm run exp:scale            # Exp 10 & 11: N=1..64 规模曲线与小模型 vs 大模型
npm run exp:realism          # Exp 12 & 13: 局部/分层黑板、噪声、等算力、抗毒与变题
npm run exp:nobb             # Exp 15: 无全局黑板替代方案与等算力重检
npm run exp:mod-neurons      # Exp 16: 无黑板 28 神经元模块化回路局部 RL
npm run bench:check          # 验证双轨 8 道硬基准题唯一性与隔离性
npm run exp:engine-record    # 重新审计 Exp 17 真机对照并刷新日志
npm run exp:ablation         # Exp 18: 模拟神经元版 P4 六组机制消融
npm run exp:latent           # Exp 19: 复现 LatentMAS 潜空间通信与等预算 A/B/C/D 对照
npm run exp:boundary         # Exp 20: 探索认知单元边界与三总线选择性通信对照
npm run exp:evolve-proto     # Exp 21: 冻结底层单元 + GRPO 让通信协议自行演化
npm run report         # 从 logs/ 重新生成技术报告 + 教学版实验解读
npm run guide          # 单独从 logs/ 重新生成教学版实验解读

# 运行单元测试与统计/RL 验证
npm test

# 查看单种子逐拍对比轨迹
npm run trace -- --seed=42

# 启动双图交互可视化（http://127.0.0.1:3456）
npm run serve
```

完整技术数据与结论见 [reports/experiment_report.md](./reports/experiment_report.md)，零门槛教学版见 [reports/实验解读.md](./reports/实验解读.md)。

> 维护约定：今后每次新增实验，需同步写入 `logs/`、更新 `reports/experiment_report.md`，并更新 `reports/实验解读.md`。
