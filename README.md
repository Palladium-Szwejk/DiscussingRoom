# DiscussingRoom

> **English** | [简体中文 (README.zh-CN.md)](./README.zh-CN.md)

**DiscussingRoom** is a zero-dependency Node.js research repository investigating how bounded computational units form more effective cognitive systems through **communication, organization, feedback, and structural evolution** — alongside a minimal, testable multi-agent orchestration engine (`src/engine/`).

---

## Epistemic Status (Read Before Citing Results)

This repository deliberately preserves its entire idea evolution and **raw historical logs (`logs/`, Exp 1–21)** without cherry-picking. Every finding belongs to one of three distinct evidence tiers:

| Tier | Experiments | What It Actually Is | What You Should **Not** Infer |
|---|---|---|---|
| **1. Deterministic Simulation** | Exp 1–13, 15–16, 18–21 (19 exps) | Symbolic dual-graph sandbox, local-RL micro-neurons, pure-JS MLPs, and an 8,640-param Transformer | Do not extrapolate percentages directly to production LLMs, biological brains, or human teams. |
| **2. Small-N Live LLM Pilot / Benchmark** | Exp 14 (`N=3`), Exp 17 (`N=8`) | Real blind subagent runs using preview tiers (`Gemini Carbon (High)` vs `Gemini Helium (Low)`) with estimated token counts (`chars / 3.8`) | Small sample size, ceiling accuracy (`8/8` for solo strong model), and non-billing token estimates. |
| **3. Unverified Hypotheses** | Listed in [docs/RESEARCH_QUESTIONS.md](./docs/RESEARCH_QUESTIONS.md) & [docs/GITHUB_ISSUE_DRAFTS.md](./docs/GITHUB_ISSUE_DRAFTS.md) | Real 4B–8B PyTorch `LatentMAS`, `20+`-file repo debugging, natural-language epistemic rewards, live-LLM RL protocol evolution | Not yet empirically established in this repository. |

See [docs/LIMITATIONS.md](./docs/LIMITATIONS.md) for a full audit of statistical caveats and confounding variables.

---

## Evolution of Ideas

1. **Origin** — [Blueprint.md](./Blueprint.md) ([简体中文](./Blueprint.zh-CN.md)): two coupled graphs (*Discussion Network* × *ProblemGraph*), bounded memory, revocable shared blackboard, and moving from people → small models → stochastic units → neurons.
2. **Sandbox & Self-Organization (Exp 1–16)** — organization vs individual capability, false consensus traps, capability degradation, REINFORCE/GRPO/three-factor local RL, scaling laws (`N=1..256`), Byzantine nodes, paradigm shifts, and blackboard-free alternatives (gossip, sparse bridges, thalamic relay).
3. **Engine & Dual-Track Live Benchmark (Exp 17)** — `src/engine/` (`RevocableBlackboard`, `VerifierGate`, `TelemetryLedger`, `DiscussingRoomEngine`) tested against `benchmarks/` (4 math + 4 multi-file Node.js tasks).
4. **4-Stage Roadmap (Exp 18–21, [ROADMAP.md](./ROADMAP.md))** — P4 mechanism ablation (`Exp 18`), faithful pure-JS `LatentMAS` reproduction (`Exp 19`), cognitive unit boundaries & Three-Bus selective communication (`Exp 20`), and self-evolving protocols above frozen base units via Dr.GRPO (`Exp 21`).
5. **Narrative Reports (Chinese)** — [reports/experiment_report.md](./reports/experiment_report.md) (technical statistics generated strictly from `logs/`) and [reports/实验解读.md](./reports/实验解读.md) (beginner-friendly guide).

---

## Experiments 1–21 Index

| Exp | Tier | Topic | Primary Script | Key Caution |
|---|---|---|---|---|
| 1–5 | Sim | Topology, memory × blackboard, false consensus, degradation, multi-graph | `src/runDeepExperiments.js` | Symbolic graph sandbox; free global blackboard |
| 6 | Sim | REINFORCE topology/weight/bias evolution | `src/rlTopology.js` | Fixed 10-node graph |
| 7 | Sim | 12-neuron three-factor local RL (no backprop) + lesions | `src/rlNeurons.js` | Toy staggered AND+trap task |
| 8 | Sim | Label-free epistemic GRPO with dynamic rewiring | `src/rlDynamicRoom.js` | Epistemic count easy to compute on graphs, hard in NL |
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

Full per-experiment reproducibility details live in [docs/REPRODUCIBILITY.md](./docs/REPRODUCIBILITY.md).

---

## Quick Start (Zero Dependencies)

Requires **Node.js >= 20**. No `npm install` is needed.

```bash
# Run automated test suite (determinism, invariants, gradient checks, report checks)
npm test

# Verify dual-track benchmark uniqueness and patch isolation
npm run bench:check

# Validate an external result submission against the v1.0 schema
npm run validate:result -- schemas/example_submission_exp17.json

# Launch the interactive dual-graph visualizer (http://127.0.0.1:3456)
npm run serve

# Re-run Exp 1-13 & 15-16 (Exp 18-21 have individual scripts below)
npm run exp:all
npm run exp:ablation      # Exp 18
npm run exp:latent        # Exp 19
npm run exp:boundary      # Exp 20
npm run exp:evolve-proto  # Exp 21

# Regenerate both reports strictly from logs/
npm run report
```

---

## Repository Structure

- `Blueprint.md`, `Blueprint.zh-CN.md`, `ROADMAP.md` — structured English blueprint (with Mermaid dual-graph diagram), original Chinese blueprint, and Exp 18–21 roadmap.
- `src/` — zero-dependency simulation core, RL trainers, mini-Transformer, `src/engine/` multi-agent orchestrator, report generators, and result validator.
- `benchmarks/` — 4 exact math tasks (`mathTrack.js`) and 4 multi-file Node.js debugging tasks (`code_tasks/`).
- `logs/` — unmodified raw experimental records for Exp 1–21 (`15.74 MB`, 31 files).
- `reports/` — generated technical report (`experiment_report.md`) and plain-language Chinese guide (`实验解读.md`).
- `public/` — zero-dependency browser visualizer served by `src/server.js`.
- `schemas/` — v1.0 Experiment Result Exchange JSON Schema and worked example.
- `docs/` — [RESEARCH_QUESTIONS.md](./docs/RESEARCH_QUESTIONS.md), [REPRODUCIBILITY.md](./docs/REPRODUCIBILITY.md), [LIMITATIONS.md](./docs/LIMITATIONS.md), [RELATED_WORK.md](./docs/RELATED_WORK.md), [RESULT_EXCHANGE_SPEC.md](./docs/RESULT_EXCHANGE_SPEC.md), [GITHUB_ISSUE_DRAFTS.md](./docs/GITHUB_ISSUE_DRAFTS.md), [OPEN_SOURCE_READINESS_REPORT.md](./docs/OPEN_SOURCE_READINESS_REPORT.md).
- `test/sim.test.js` — Node built-in test runner suite.

---

## Contributing & Community Results

External reproductions on open-weight models, real hardware, and larger benchmarks are especially welcome — including negative results. See [CONTRIBUTING.md](./CONTRIBUTING.md), [docs/RESULT_EXCHANGE_SPEC.md](./docs/RESULT_EXCHANGE_SPEC.md), and claimable tasks in [docs/GITHUB_ISSUE_DRAFTS.md](./docs/GITHUB_ISSUE_DRAFTS.md).

## License

Released under the [MIT License](./LICENSE) (`Copyright (c) 2026 zikroudeshh and DiscussingRoom Contributors`). See [docs/OPEN_SOURCE_READINESS_REPORT.md](./docs/OPEN_SOURCE_READINESS_REPORT.md) for pre-release audit notes regarding logs and documentation.
