> [English README](./README.md) | 简体中文说明 | [社区复现排行榜](./community_results/README.md)

# DiscussingRoom 讨论室模型 · 多 Agent 自组织与强化学习演化实验平台

对应 [Blueprint.md](./Blueprint.md)（[中文原稿](./Blueprint.zh-CN.md)）的零依赖 Node.js + 浏览器双图验证与多 Agent 编排引擎。全仓库围绕同一个核心问题展开：

> **当每个单元只能看到一小部分、记住一小部分、处理一小部分时，怎样的组织方式能让整体完成任何一个单元都无法独立完成的思考？**

---

## 实验报告入口（推荐先看）

全部 **21 项实验**的原始日志（`logs/`，共 32 个文件、`15.74 MB`）完整保留，**正面成果与失败/边界结论一并公开**：

| 报告 | 面向读者与语言 | 内容摘要 |
|---|---|---|
| **[reports/RESULTS_HIGHLIGHTS.md](./reports/RESULTS_HIGHLIGHTS.md)** | **English · 核心成果总览** | 5 大研究主线的精华数据、机制边界、失败条件与后续展望 |
| **[reports/experiment_report.md](./reports/experiment_report.md)** | **中文 · 完整技术统计报告** | 由 `src/generateReport.js` 直接读取 `logs/` 自动生成的完整数据表、置信区间与消融分析 |
| **[reports/实验解读.md](./reports/实验解读.md)** | **中文 · 零门槛教学解读** | 面向少代码/初学者的生动讲解：实验做了什么、代码怎么写、得到了什么启发 |

---

## 已取得的核心成果总览（Exp 1–21）

> 证据分层说明：**`[模拟]`** = 确定性仿真 / 符号图 / 局部 RL 神经元 / 纯 JS 微型 Transformer（共 19 项）；**`[真机 LLM]`** = 真实盲测子代理对照（Exp 14 `N=3`、Exp 17 `N=8`，Token 按 `chars / 3.8` 估算）。

| 研究主线 | 类型 | 已验证的核心结果 | 边界条件 / 局限 |
|---|---|---|---|
| **1. 组织结构、记忆相变与可撤销黑板**（Exp 1–5, 10–13） | `[模拟]` | 固定个体能力（`M=4`），`groups_bridge` 达成率 **100.0%** vs `isolated` **0.0%**；`M=2` 时结构化黑板净增 **+44.0pp**；`M=1 → M=2` 出现 **0.0% → 77.5%** 二元组合记忆相变；即时打断 + 可撤销黑板将终局伪共识 **41.7% → 0.0%**；25% 拜占庭节点下 `ring_structured` 保持 **51.7%** | 去全局黑板后，纯环形网络在 `N=128` 跌至 **0.0%**（Exp 12a） |
| **2. 自组织演化与无黑板替代方案**（Exp 6–9, 15–16） | `[模拟]` | 三因子局部 RL（无反向传播）攻克交错任务并稀疏剪枝（Exp 7）；未知问题图上无监督认识论 GRPO 击败朴素共识奖励（Exp 8）；无全局黑板时跨队 Gossip 在 `N=128` 恢复至 **82.9%**（完全无黑板 **65.7%**，Exp 15a）；28 神经元无黑板模块化回路中 2 神经元丘脑中转达 **84.0%**（0% 陷井），突触效率高出全连接 **5.6×–9.9×**（Exp 16） | 窄容量（4 槽）GWT 中心在 `N=128` 饱和至 **0.0%**；自然语言防刷分仍待验证 |
| **3. 真机多 Agent 核心引擎对照**（Exp 14, Exp 17） | `[真机 LLM]` | `DiscussingRoomEngine`（`P4`：并行隔离哨兵 + 可撤销黑板 + `VerifierGate` + 稀疏升级）将弱模型多文件代码排错从 **0/4（`P3`）救回 4/4**（总分 **8/8**）；相比强模型单跑（`P1`），墙钟延迟提速 **2.13×**（`744s` vs `1,585s`），`10×` 价差下估算成本 **-51.2%**，仅触发 `25%` 强模型升级 | 样本量小（`N=8`）；`P1` 已触及 **8/8 天花板**；Token 为字符估算；`C2/C3` 第二轮提示词曾遗漏完整源码 |
| **4. 机制消融、潜空间通信与认知边界**（Exp 18–20） | `[模拟]` | 神经消融中移除可撤销黑板跌最多（**-16.5pp**，Exp 18）；分片私有视角下 `LatentMAS` 潜空间 `D` 胜离散文本 `C` **+31.6pp**（省 **34.4%** FLOPs，Exp 19）；模块化耦合（`C3/C4`）在冻结迁移（`T4`）胜一体机 `S0` **+19.7pp**，OOD 扰动（`T5`）胜 **+32–34pp**，三总线 `C4` 自学会按任务开闭蓝线省 **35.2% 带宽**（Exp 20） | **共享完整上下文等 FLOPs 下 `B ≈ D`**（`80.8%` vs `82.4%`，无显著差异）；异构未对齐权重坍缩至 **12.4%**；`m=0→3` 多步潜空间会漂移 |
| **5. 冻结底座之上的通信协议自演化**（Exp 21） | `[模拟]` | 在 **3 个完全冻结**的无监督自编码器（`baseWeightsUnchanged = true`）之上，Dr.GRPO（`max(0.25, rStd)`）取得 **92.8%** 准确率、**8.41 B** 平均带宽（比 `B3` 降 **73.7%**）与 **0.8547** 净奖励，击败全部固定基线（`B0–B3`），无标签自主学会隔离/2-bit 黑板/定向路由与 `R4_hard` 潜空间重连（**31.8% → 77.3%，+45.5pp**） | 目前仅在 6D→8D 自编码器、5 个离散动作、单训练种子验证 |

---

## 一键复现与动手实验（零依赖）

环境要求：**Node.js >= 20**（无需 `npm install`）。**在 [社区复现与证伪排行榜](./community_results/README.md) 上，负面结果与证伪实验享有同等荣誉。**

### 1. 一条命令复现 `Exp 17`（支持 `Ollama` / `vLLM` / OpenAI 兼容 API）

```bash
# 先离线演练参数与题目列表（不联网、无需 Key）
npm run reproduce:exp17 -- --dry-run --tasks=M1,C4 --protocols=P1,P3,P4

# 连接本地 Ollama（自动记录真实 Token、SHA-256 轨迹、Wilson 置信区间与可审计 JSON）
npm run reproduce:exp17 -- --weak=qwen3:4b --strong=qwen3:32b --provider=ollama --protocols=P1,P3,P4

# 或连接任意 OpenAI 兼容 API（密钥仅在内存中读取，绝不写入日志或提交文件）
$env:OPENAI_BASE_URL="https://api.example.com/v1"
$env:OPENAI_API_KEY="sk-..."
npm run reproduce:exp17 -- --weak=small-model --strong=large-model --provider=custom --protocols=P1,P3,P4
```

跑完后执行校验，并把终端打印的排行榜表格行贴到 [community_results/README.md](./community_results/README.md) 提 PR 即可：

```bash
npm run validate:community
```

### 2. 直接在代码里调用 `createOpenAICompatibleAdapter`

```js
import { DiscussingRoomEngine, createOpenAICompatibleAdapter } from './src/engine/index.js';
import { MATH_TASKS } from './benchmarks/mathTrack.js';

const adapter = createOpenAICompatibleAdapter({
  baseUrl: 'http://127.0.0.1:11434/v1', // 默认 Ollama；也兼容 vLLM / OpenAI 接口
  temperature: 0,
});

const engine = new DiscussingRoomEngine({
  adapter,
  config: { heliumModel: 'qwen3:4b', carbonModel: 'qwen3:32b' },
});

const outcome = await engine.runTask(MATH_TASKS[0], 'P4_discussing_room_engine');
console.log(outcome.verifierResult, outcome.escalated, outcome.blackboardStats);
```

### 3. 本地零成本运行自组织与协议演化实验（30 秒，无需 API）

```bash
npm run serve             # 启动双图交互可视化（http://127.0.0.1:3456）
npm run bench:check       # 验证双轨 8 道硬基准题唯一性与隔离性
npm test                  # 运行自动化测试（37 项：确定性、梯度、适配器、引擎与报告）

npm run exp:rl-topo       # Exp 6: 宏观拓扑 REINFORCE 自组织
npm run exp:dynamic       # Exp 8: 未知图 + 无监督认识论 GRPO 动态重连
npm run exp:mod-neurons   # Exp 16: 无黑板 28 神经元模块化回路局部 RL
npm run exp:ablation      # Exp 18: 模拟神经元版 P4 六组机制消融
npm run exp:latent        # Exp 19: 纯 JS 复现 LatentMAS 潜空间通信对照
npm run exp:boundary      # Exp 20: 认知单元边界与三总线选择性通信
npm run exp:evolve-proto  # Exp 21: 冻结底座 + Dr.GRPO 让通信协议自行演化
```

---

## 未来展望与开放研究前沿（`[待验证]`）

我们希望把这个实验台真正交到更多人手里，推动以下 5 个方向：

1. **在真实大模型上运行协议自演化（Issue #8）**：把 `src/engine/orchestrator.js` 里的静态升级规则替换为可学习的 Dr.GRPO 三总线控制器，让多 Agent 自己决定何时隔离、何时写黑板、何时拉起强模型或传潜状态。
2. **真实 `4B–8B` `LatentMAS` 与异构权重适配器（Issues #3, #7）**：在 PyTorch/vLLM 复现等 FLOPs 的 `B vs D` 与分片 `C vs D`，并训练 `Hybrid-LatentMAS` 跨模型 KV 适配器解决异构坍缩。
3. **打破 `8/8` 强模型天花板与真机逐项消融（Issues #1, #2, #6）**：补充 `20+` 文件的耦合工程排错基准题，使用固定开源权重 + 真实 tokenizer 重跑 `Exp 17` 与 `Exp 18` 真机消融。
4. **自然语言防刷分（Anti-Goodharting）与大规模抗拜占庭 Gossip（Issues #5, #10）**：检验无监督认识论奖励在自然语言辩论中是否会被引用堆砌钻空子，以及 `N=16–64` 真实模型在 25% 毒节点下的韧性。
5. **统计加固（Issue #4）**：为 `Exp 18–21` 补齐 `N >= 5` 多种子扫描，并将 `src/generateReport.js` 的置信区间从 Wald 升级为 Wilson 区间。

完整研究问题映射见 [docs/RESEARCH_QUESTIONS.md](./docs/RESEARCH_QUESTIONS.md)，10 个可独立认领的社区任务见 [docs/GITHUB_ISSUE_DRAFTS.md](./docs/GITHUB_ISSUE_DRAFTS.md)。

---

## 目录结构

- `Blueprint.md` / `Blueprint.zh-CN.md` / `ROADMAP.md` — 英文结构化蓝图（含 Mermaid 双图）、简体中文原稿与 Exp 18–21 路线图
- `reports/` — [RESULTS_HIGHLIGHTS.md](./reports/RESULTS_HIGHLIGHTS.md)（英文精华）、[experiment_report.md](./reports/experiment_report.md)（中文技术报告）、[实验解读.md](./reports/实验解读.md)（零门槛教学解读）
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
- `src/engine/` — **`DiscussingRoom` 多 Agent 核心引擎**（`blackboard.js` 三栏可撤销黑板、`verifier.js` 数学与隔离单测门禁、`ledger.js` 成本/耗时账本、`orchestrator.js` 异构分级调度器、`adapters/openaiCompatible.js` 零依赖 OpenAI/Ollama/vLLM 适配器）
- `src/runCommunityBench.js` — 一键外部复现运行器（自动生成校验通过的 v1.0 JSON 与排行榜行）
- `community_results/` — [社区复现与证伪排行榜](./community_results/README.md)
- `.github/` — GitHub Actions CI（Node 20/22）、复现/基准 Issue 模板与 PR 清单
- `benchmarks/` — **双轨 8 题原创硬基准**（`mathTrack.js` 4 道数学/组合优化题、`codeTrack.js` + `code_tasks/` 4 个多文件 Node.js 工程排错题、`verifyBenchmarks.js` 唯一性与隔离验证）
- `src/recordExp17Benchmark.js` — **Exp 17**：真实 `Gemini Carbon (High)` vs `Gemini Helium (Low)` 4 协议真机硬对照与 `VerifierGate` 全量审计
- `src/exp18AblationNeurons.js` — **Exp 18**：模拟神经元版 `P4` 六组机制消融（A–F + F0/Solo 参考，独立最终验收器）
- `src/miniTransformer.js` — 零依赖微型 Decoder-Only Transformer（独立 `W_in/W_out`、精确反向传播、增量 KV 缓存、免训练岭回归对齐矩阵 `W_a`）
- `src/exp19LatentMAS.js` — **Exp 19**：复现 `LatentMAS` 潜空间通信（5 大机制问题、等 FLOPs `A/B/C/D` 对照、分片视角、异构权重与无 `W_a` 诊断）
- `src/exp20CognitiveBoundary.js` — **Exp 20**：探索认知单元边界与三总线选择性通信 5 架构 × 5 任务对照（概念涌现、动态路由、冻结迁移与 OOD 故障隔离）
- `src/exp21ProtocolEvolution.js` — **Exp 21**：冻结无监督预训练底层单元，仅通过 Dr.GRPO 强化学习与适配器共演化通信协议（5 项自主协议行为验证）
- `src/generateReport.js` & `src/generateGuide.js` — 仅从 `logs/` 读取真实原始数据，分别自动生成 `reports/experiment_report.md` 与 `reports/实验解读.md`
- `src/runAllSuite.js` — 一键运行 Exp 1–13、15–16 并重新生成两份报告
- `src/server.js` + `public/` — 零依赖双图交互可视化页面（支持切换 3 种问题图预设与 30 次批量对比）
- `logs/` — 真实逐次运行原始数据日志（32 个文件，JSONL / JSON）
- `schemas/` & `src/validateResultSubmission.js` — v1.0 外部实验结果交换规范与校验器
- `docs/` — 研究问题、复现指南、局限性说明、相关研究索引、Issue 草案与开源就绪报告
- `test/sim.test.js` — 确定性、不变量、RL 收敛与报告生成自动化测试

## 更多快速命令

```bash
npm run exp:all          # 运行 Exp 1–13、15–16 并刷新两份报告
npm run exp:deep         # Exp 1-5
npm run exp:rl-neuron    # Exp 7: 微观神经元三因子局部 RL
npm run exp:neuron-pretrain  # Exp 9: 神经元预训练 + 二元 GRPO
npm run exp:scale        # Exp 10 & 11: N=1..64 规模曲线与小模型 vs 大模型
npm run exp:realism      # Exp 12 & 13: 局部/分层黑板、噪声、等算力、抗毒与变题
npm run exp:nobb         # Exp 15: 无全局黑板替代方案与等算力重检
npm run exp:engine-record    # 重新审计 Exp 17 真机对照并刷新日志
npm run report           # 从 logs/ 重新生成技术报告 + 教学版实验解读
npm run guide            # 单独从 logs/ 重新生成教学版实验解读
npm run trace -- --seed=42   # 查看单种子逐拍对比轨迹
```

> 维护约定：今后每次新增实验，需同步写入 `logs/`、更新 `reports/experiment_report.md`、`reports/RESULTS_HIGHLIGHTS.md` 与 `reports/实验解读.md`。
