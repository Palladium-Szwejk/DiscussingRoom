# DiscussingRoom

[![CI](https://github.com/Palladium-Szwejk/DiscussingRoom/actions/workflows/ci.yml/badge.svg)](https://github.com/Palladium-Szwejk/DiscussingRoom/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Dependencies: Zero](https://img.shields.io/badge/dependencies-zero-brightgreen.svg)](./package.json)
[![Node >= 20](https://img.shields.io/badge/node-%3E%3D20-blue.svg)](./package.json)

> **English** | [简体中文 (README.zh-CN.md)](./README.zh-CN.md) | [Community Scoreboard](./community_results/README.md)

**DiscussingRoom** is a zero-dependency Node.js research lab and multi-agent orchestration engine (`src/engine/`) investigating one unifying question:

> *"When each unit can observe only a slice, remember only a slice, and process only a slice, what forms of organization enable the whole to accomplish thinking that no single unit can perform alone?"*

---

## Experiment Reports Hub (Start Here)

All 21 experiments and their unmodified raw logs (`logs/`, 32 files, `15.74 MB`) are preserved in full — **including negative and boundary results**. Pick the report that matches your depth and language:

| Report | Audience & Language | What You Will Find |
|---|---|---|
| **[reports/RESULTS_HIGHLIGHTS.md](./reports/RESULTS_HIGHLIGHTS.md)** | **English · Executive Summary** | Distilled findings across all 5 research arcs (Exp 1–21), exact verified numbers, honest caveats, and outlook |
| **[reports/experiment_report.md](./reports/experiment_report.md)** | **中文 · 完整技术统计报告** | Full tables, CIs, ablations, and statistics auto-generated strictly from `logs/` by `src/generateReport.js` |
| **[reports/实验解读.md](./reports/实验解读.md)** | **中文 · 零门槛教学解读** | Vivid, beginner-friendly walkthrough of what each experiment tested, how the code works, and key takeaways |
| **[Blueprint.md](./Blueprint.md)** ([中文原稿](./Blueprint.zh-CN.md)) | **Conceptual Origin** | Dual-graph formalism (*Discussion Network* × *ProblemGraph*), revocable blackboard, and spectrum from humans to neurons |

---

## Key Achievements Across 21 Experiments

| Research Arc | Tier | Verified Headline Result | Honest Boundary / Caveat |
|---|---|---|---|
| **1. Organization & Revocable Memory** (`Exp 1–5, 10–13`) | `[Sim]` | Holding unit ability fixed (`M=4`), `groups_bridge` hits **100.0%** vs `isolated` **0.0%**; structured BB adds **+44.0pp** at `M=2`; `M=1 → M=2` phase transition jumps **0.0% → 77.5%**; revocable BB + immediate interrupt cuts final false consensus **41.7% → 0.0%**; `ring_structured` holds **51.7%** under 25% Byzantine nodes (`Exp 13b`) | Without a global BB, pure rings collapse to **0.0%** at `N=128` (`Exp 12a`) |
| **2. Self-Organization & No-BB Circuits** (`Exp 6–9, 15–16`) | `[Sim]` | Three-factor local RL solves staggered tasks without backprop (`Exp 7`); label-free epistemic GRPO beats naive consensus on unseen graphs (`Exp 8`); peer-to-peer gossip rescues `N=128` without global BB (**0.0% → 82.9%**, `Exp 15a`); 2-neuron thalamic relay reaches **84.0%** (`0.0%` traps) at **5.6×–9.9×** efficiency/synapse (`Exp 16`) | Narrow 4-slot broadcast hub saturates to **0.0%**; NL epistemic Goodharting is untested |
| **3. Live Multi-Agent Engine** (`Exp 14`, `Exp 17`) | `[Live LLM]` | `DiscussingRoomEngine` (`P4`) rescued weak-model multi-file code debugging from **0/4 (`P3`) → 4/4** (**8/8** overall), running **2.13× faster** (`744s` vs `1,585s`) and **-51.2% est. cost** (`10×` ratio) vs solo strong (`P1`), with only `25%` escalation | Small `N=8`; `P1` hit **8/8 ceiling**; `chars/3.8` token estimates; `C2/C3` R2 omitted full source files |
| **4. Ablation, Latent Space & Boundaries** (`Exp 18–20`) | `[Sim]` | Neural ablation shows revocable BB is the largest lever (**-16.5pp**, `Exp 18`); on sharded private views, `LatentMAS` `D` beats text `C` by **+31.6pp** (`-34.4%` FLOPs, `Exp 19`); modular units (`C3/C4`) beat entangled solo `S0` by **+19.7pp** on transfer (`T4`) and **+32–34pp** on OOD corruption (`T5`), while Three-Bus `C4` saves **35.2% bandwidth** (`Exp 20`) | **Exact iso-FLOP shared-context `B ≈ D`** (`80.8%` vs `82.4%`, n.s.); unaligned hetero weights collapse to **12.4%**; `m=0→3` drifts |
| **5. Self-Evolving Protocols** (`Exp 21`) | `[Sim]` | Above **frozen** base autoencoders (`baseWeightsUnchanged = true`), Dr.GRPO (`max(0.25, rStd)`) hits **92.8%** acc, **8.41 B** avg payload (**-73.7%** vs `B3`), and **0.8547** net reward — beating all fixed baselines (`B0–B3`) and autonomously rescuing `R4_hard` **31.8% → 77.3% (+45.5pp)** | Toy 6D→8D autoencoders, 5 discrete actions, single training seed |

Full per-experiment breakdown & links: **[reports/RESULTS_HIGHLIGHTS.md](./reports/RESULTS_HIGHLIGHTS.md)**.

---

## Reproduce or Break It Yourself (Zero Dependencies)

Requires **Node.js >= 20**. No `npm install` needed. **Negative results and falsifications get equal credit on the [Community Reproduction Scoreboard](./community_results/README.md).**

### 1. Reproduce `Exp 17` in 1 Command (Ollama / vLLM / OpenAI-Compatible API)

```bash
# Dry run offline first (no network, no API key required)
npm run reproduce:exp17 -- --dry-run --tasks=M1,C4 --protocols=P1,P3,P4

# Run against local Ollama (auto-records real API tokens, SHA-256 trace, Wilson CI, and validated v1.0 JSON)
npm run reproduce:exp17 -- --weak=qwen3:4b --strong=qwen3:32b --provider=ollama --protocols=P1,P3,P4

# Or any remote OpenAI-compatible endpoint (API key is never logged or saved)
$env:OPENAI_BASE_URL="https://api.example.com/v1"
$env:OPENAI_API_KEY="sk-..."
npm run reproduce:exp17 -- --weak=small-model --strong=large-model --provider=custom --protocols=P1,P3,P4
```

Then validate and open a PR pasting the printed scoreboard row into [community_results/README.md](./community_results/README.md):

```bash
npm run validate:community
```

### 2. Use `DiscussingRoomEngine` Directly in Your Own Code

```js
import { DiscussingRoomEngine, createOpenAICompatibleAdapter } from './src/engine/index.js';
import { MATH_TASKS } from './benchmarks/mathTrack.js';

const adapter = createOpenAICompatibleAdapter({
  baseUrl: 'http://127.0.0.1:11434/v1', // Ollama default (or vLLM / OpenAI-compatible)
  temperature: 0,
});

const engine = new DiscussingRoomEngine({
  adapter,
  config: { heliumModel: 'qwen3:4b', carbonModel: 'qwen3:32b' },
});

const outcome = await engine.runTask(MATH_TASKS[0], 'P4_discussing_room_engine');
console.log(outcome.verifierResult, outcome.escalated, outcome.blackboardStats);
```

### 3. Run Self-Organization & Protocol Evolution Locally (30 Seconds, No API Needed)

```bash
npm run serve             # Interactive dual-graph visualizer (http://127.0.0.1:3456)
npm run bench:check       # Verify dual-track 8-task benchmark uniqueness & isolation
npm test                  # Run full suite (determinism, gradients, adapter, engine, reports)

npm run exp:rl-topo       # Exp 6:  REINFORCE macro topology evolution
npm run exp:dynamic       # Exp 8:  Label-free epistemic GRPO with dynamic rewiring
npm run exp:mod-neurons   # Exp 16: Zero-blackboard 28-neuron modular circuit RL
npm run exp:ablation      # Exp 18: 6-group neural ablation of P4
npm run exp:latent        # Exp 19: Pure-JS LatentMAS (iso-FLOP A/B/C/D, sharded, hetero)
npm run exp:boundary      # Exp 20: Cognitive unit boundaries & Three-Bus routing
npm run exp:evolve-proto  # Exp 21: Frozen base units + Dr.GRPO self-evolving protocol
```

---

## Future Outlook & Open Research Frontiers (`[Open]`)

DiscussingRoom is designed to be pushed further by independent labs and builders. The five highest-leverage open frontiers are:

1. **Learned Protocol Controllers on Live LLMs (`Exp 21` → `src/engine/`)** — Replace the static escalation heuristic in `src/engine/orchestrator.js` with a lightweight Dr.GRPO Three-Bus controller that dynamically chooses isolation, symbolic blackboard, or latent/strong routing per task.
2. **Real `4B–8B` `LatentMAS` & Cross-Model Adapters** — Replicate Exp 19's iso-FLOP `B vs D` and sharded `C vs D` tests in PyTorch/vLLM, and train `Hybrid-LatentMAS` adapters to stop heterogeneous-weight collapse (`12.4%`).
3. **Breaking the `8/8` Solo Ceiling + Live Ablation** — Author `20+`-file coupled repositories where a strong single model fails, pin real tokenizer/billing counts, and isolate `RevocableBlackboard` vs `VerifierGate` vs scouts on live LLMs.
4. **Anti-Goodharting Epistemic Rewards & Live Byzantine Gossip** — Stress-test label-free rewards against citation stuffing and scale live-LLM gossip/ring resistance to `N = 16–64` agents with 25% adversarial nodes.
5. **Statistical Hardening** — Add `--seeds=N` multi-seed sweeps across `Exp 18–21` and migrate `src/generateReport.js` from Wald CIs to Wilson score intervals.

**Claimable Tasks** (full specs in [docs/GITHUB_ISSUE_DRAFTS.md](./docs/GITHUB_ISSUE_DRAFTS.md) · research mapping in [docs/RESEARCH_QUESTIONS.md](./docs/RESEARCH_QUESTIONS.md)):

| Issue | Track | Hardware / Difficulty | Claim |
|---|---|---|---|
| **#1** Re-run `Exp 17` on pinned open-weight models + real tokenizers | Reproduction | 8–24 GB VRAM · Medium | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?template=reproduction_report.md&title=%5BReproduction%5D+Exp+17+open-weight+models) |
| **#2** Add `20+`-file code benchmarks breaking `8/8` solo ceiling | Benchmark | CPU + LLM calibration · Med–Hard | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?template=new_benchmark_task.md&title=%5BBenchmark%5D+20%2B-file+code+task) |
| **#3** Replicate `Exp 19` (`LatentMAS` iso-FLOP `B vs D`) on `4B–8B` LLMs | Research | 16–48 GB VRAM · Hard | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?template=reproduction_report.md&title=%5BReproduction%5D+Exp+19+LatentMAS+4B-8B) |
| **#4** Multi-seed sweeps & Wilson CIs for `Exp 18–21` & report generator | Statistics | CPU only · Good first issue | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?title=Multi-seed+sweeps+and+Wilson+CIs+for+Exp+18-21) |
| **#5** Anti-Goodharting natural-language epistemic rewards | RL / Safety | LLM / GPU · Hard | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?title=Anti-Goodharting+NL+epistemic+rewards) |
| **#6** Live-LLM ablation of `RevocableBlackboard` / `VerifierGate` / scouts | Ablation | API / GPU · Medium | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?template=reproduction_report.md&title=%5BReproduction%5D+Exp+18+live-LLM+ablation) |
| **#7** Cross-model KV adapters (`Hybrid-LatentMAS`) | Research | GPU (PyTorch) · Hard | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?title=Cross-model+KV+adapters+Hybrid-LatentMAS) |
| **#8** Optional Dr.GRPO `ProtocolController` in `src/engine/` | Engine | CPU + LLM · Med–Hard | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?title=Pluggable+Dr.GRPO+ProtocolController) |
| **#9** Zero-dep `fetch` OpenAI-compatible / Ollama / vLLM adapter | DX / Engine | Shipped (`src/engine/adapters/`) | [Scoreboard](./community_results/README.md) |
| **#10** Live-LLM Byzantine / gossip stress test (`N=16–64`) | Security / Scale | High-throughput `vLLM` · Hard | [Open Issue](https://github.com/Palladium-Szwejk/DiscussingRoom/issues/new?template=reproduction_report.md&title=%5BReproduction%5D+Byzantine+gossip+N16-64) |

---

## Epistemic Status (Read Before Citing Results)

| Tier | Experiments | What It Actually Is | What You Should **Not** Infer |
|---|---|---|---|
| **1. Deterministic Simulation** | Exp 1–13, 15–16, 18–21 (19 exps) | Symbolic dual-graph sandbox, local-RL micro-neurons, pure-JS MLPs, and an 8,640-param Transformer | Do not extrapolate percentages directly to production LLMs, biological brains, or human teams. |
| **2. Small-N Live LLM Pilot / Benchmark** | Exp 14 (`N=3`), Exp 17 (`N=8`) | Real blind subagent runs using preview tiers (`Gemini Carbon (High)` vs `Gemini Helium (Low)`) with estimated token counts (`chars / 3.8`) | Small sample size, ceiling accuracy (`8/8` for solo strong model), and non-billing token estimates. |
| **3. Unverified Hypotheses** | [docs/RESEARCH_QUESTIONS.md](./docs/RESEARCH_QUESTIONS.md) & [docs/GITHUB_ISSUE_DRAFTS.md](./docs/GITHUB_ISSUE_DRAFTS.md) | Real 4B–8B PyTorch `LatentMAS`, `20+`-file repo debugging, natural-language epistemic rewards, live-LLM RL protocol evolution | Not yet empirically established in this repository. |

See [docs/LIMITATIONS.md](./docs/LIMITATIONS.md) for the full audit of statistical caveats and confounding variables.

---

## Experiments 1–21 Index

| Exp | Tier | Topic | Primary Script | Key Caution |
|---|---|---|---|---|
| 1–5 | Sim | Topology, memory × blackboard, false consensus, degradation, multi-graph | `src/runDeepExperiments.js` | Symbolic graph sandbox; free global blackboard |
| 6 | Sim | REINFORCE topology/weight/bias evolution | `src/rlTopology.js` | Fixed 10-node graph |
| 7 | Sim | 12-neuron three-factor local RL (no backprop) + lesions | `src/rlNeurons.js` | Toy staggered AND+trap task |
| 8 | Sim | Label-free epistemic GRPO with dynamic rewiring | `src/rlDynamicRoom.js` | Epistemic count easy on graphs, hard in NL |
| 9 | Sim | Unsupervised predictive pretraining + sparse binary GRPO | `src/rlNeuronsUnsup.js` | Toy neuron task |
| 10–11 | Sim | Scaling `N=1..64` & small teams vs single large unit | `src/scalingExperiments.js` | Free global blackboard assumption |
| 12–13 | Sim | Local/hierarchical BB, noise, iso-compute, Byzantine, goal shift | `src/realismExperiments.js` | Synthetic cost ratios |
| 14 | Live LLM (`N=3`) | `1× Carbon (High)` vs `4× Helium (Low)` logic pilot | `src/recordExp14Pilot.js` | Ceiling `3/3` across all protocols; char-est tokens |
| 15 | Sim | No-BB alternatives (small-world, gossip, narrow GWT) + iso-compute | `src/noBlackboardExperiments.js` | At `8×` price ratio, `best_of_4_frontier` still wins |
| 16 | Sim | 28-neuron blackboard-free modular circuit (bridges vs thalamic hub) | `src/rlModularNeurons.js` | Toy modular AND+trap |
| 17 | Live LLM (`N=8`) | `src/engine/` dual-track hard benchmark (4 math + 4 code) | `src/recordExp17Benchmark.js` | `P1` hits `8/8`; `C2/C3` R2 source-omission confound; char-est tokens |
| 18 | Sim | 6-group neural ablation of `P4` (`A–F` + `F0`/`Solo`) | `src/exp18AblationNeurons.js` | `A/B` allow verifier retries; `Solo` is 1-shot |
| 19 | Sim | Pure-JS `LatentMAS` reproduction (`A/B/C/D`, sharded, hetero, `W_a`) | `src/exp19LatentMAS.js` | 8.6K-param Transformer; `W_a` drift over `m=0→3` |
| 20 | Sim | Cognitive unit boundaries & Three-Bus selective routing (`S0, C1–C4`) | `src/exp20CognitiveBoundary.js` | Synthetic 6D streams; single seed |
| 21 | Sim | Frozen base autoencoders + Dr.GRPO self-evolving protocol | `src/exp21ProtocolEvolution.js` | 6D→8D AEs; 5 discrete protocol actions; single seed |

Full reproducibility instructions live in [docs/REPRODUCIBILITY.md](./docs/REPRODUCIBILITY.md).

---

## Repository Structure

- `Blueprint.md`, `Blueprint.zh-CN.md`, `ROADMAP.md` — structured English blueprint (with Mermaid dual-graph diagram), original Chinese blueprint, and Exp 18–21 roadmap.
- `reports/` — **[RESULTS_HIGHLIGHTS.md](./reports/RESULTS_HIGHLIGHTS.md)** (English executive summary), **[experiment_report.md](./reports/experiment_report.md)** (full Chinese technical report), and **[实验解读.md](./reports/实验解读.md)** (plain-language Chinese guide).
- `src/` — zero-dependency simulation core, RL trainers, mini-Transformer, `src/engine/` orchestrator (with `adapters/openaiCompatible.js`), `runCommunityBench.js` 1-command runner, report generators, and result validator.
- `community_results/` — **[Reproduction & Falsification Scoreboard](./community_results/README.md)** accepting validated external JSON submissions (positive and negative).
- `.github/` — CI workflow (Node 20 & 22), reproduction/benchmark issue templates, and PR checklist.
- `benchmarks/` — 4 exact math tasks (`mathTrack.js`) and 4 multi-file Node.js debugging tasks (`code_tasks/`).
- `logs/` — unmodified raw experimental records for Exp 1–21 (`15.74 MB`, 32 files).
- `public/` — zero-dependency browser visualizer served by `src/server.js`.
- `schemas/` — v1.0 Experiment Result Exchange JSON Schema and worked example.
- `docs/` — [RESEARCH_QUESTIONS.md](./docs/RESEARCH_QUESTIONS.md), [REPRODUCIBILITY.md](./docs/REPRODUCIBILITY.md), [LIMITATIONS.md](./docs/LIMITATIONS.md), [RELATED_WORK.md](./docs/RELATED_WORK.md), [RESULT_EXCHANGE_SPEC.md](./docs/RESULT_EXCHANGE_SPEC.md), [GITHUB_ISSUE_DRAFTS.md](./docs/GITHUB_ISSUE_DRAFTS.md), [OPEN_SOURCE_READINESS_REPORT.md](./docs/OPEN_SOURCE_READINESS_REPORT.md).
- `test/sim.test.js` — Node built-in test runner suite (`37` checks).

## Contributing & License

External reproductions, harder benchmarks, and negative results are all welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md).

Released under the [MIT License](./LICENSE) (`Copyright (c) 2026 zikroudeshh and DiscussingRoom Contributors`). See [docs/OPEN_SOURCE_READINESS_REPORT.md](./docs/OPEN_SOURCE_READINESS_REPORT.md) for pre-release audit notes regarding logs and documentation.
