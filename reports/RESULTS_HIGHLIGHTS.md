# DiscussingRoom — Experiment Results Highlights (Exp 1–21)

> **English Executive Report** | [Full Chinese Technical Report (`experiment_report.md`)](./experiment_report.md) | [Plain-Language Chinese Guide (`实验解读.md`)](./实验解读.md) | [Limitations & Confounds](../docs/LIMITATIONS.md)

This report synthesizes **all 21 experiments** in DiscussingRoom — drawn directly from unmodified raw logs under [`logs/`](../logs/) (32 files, `15.74 MB`). It reports **both positive breakthroughs and negative / boundary findings** without cherry-picking.

---

## Evidence Legend

| Tag | Meaning | Count |
|---|---|---:|
| **`[Sim]`** | Deterministic simulation, symbolic graph, local-RL micro-neuron circuit, MLP, or 8,640-param pure-JS Transformer | **19 experiments** (Exp 1–13, 15–16, 18–21) |
| **`[Live LLM]`** | Blind subagent runs on real preview LLM tiers (`Gemini Carbon (High)` vs `Gemini Helium (Low)`) with `chars / 3.8` token estimates | **2 experiments** (Exp 14 `N=3`, Exp 17 `N=8`) |
| **`[Open]`** | Untested hypothesis or external replication target listed in [`docs/RESEARCH_QUESTIONS.md`](../docs/RESEARCH_QUESTIONS.md) | Ongoing |

---

## Arc 1 — Organization, Memory Phase Transitions & Revocable Blackboards (`Exp 1–5, 10–13` `[Sim]`)

**Core question**: *Holding individual capability completely fixed, how much do topology, working memory, and shared revocable memory change collective intelligence?*

| Finding | Measured Result | Source Log |
|---|---|---|
| **Topology beats isolation (`M=4`, `Exp 1`)** | `isolated_solo`: **0.0%** vs `groups_bridge_continuous`: **100.0%** vs `ring_continuous`: **99.2%** (using **42.7%** as many messages as `all_to_all`: `432` vs `1,013`) | `logs/exp1_organization.jsonl` |
| **External blackboard rescues tight memory (`Exp 2`)** | `M=2`: **36.0% → 80.0%** (**+44.0pp**); `M=3`: **57.0% → 92.0%** (**+35.0pp**); `M=4`: **89.0% → 100.0%** (**+11.0pp**); `M=6`: **100.0% → 100.0%** | `logs/exp2_memory_blackboard.jsonl` |
| **Revocable BB + immediate interrupt breaks false consensus (`Exp 3`)** | Final false consensus: **41.7% → 0.0%**; target achievement jumps **9.2% → 49.2%** when paired with `groups_bridge` | `logs/exp3_false_consensus.jsonl` |
| **Binary synthesis memory phase transition (`Exp 4a`)** | `M=1`: **0.0%** (even with structured BB!) → `M=2`: **77.5%** — sharp threshold where units can hold 2 premises simultaneously | `logs/exp4_capability_degradation.jsonl` |
| **No universal topology (`Exp 5`)** | Across 3 problem graphs (`synthesis_with_trap`, `multi_trap_maze`, `deep_serial_chain`), sparse `ring` wins all three (`55.0%`, `57.5%`, `93.8%`) over `all_to_all` (`26.3%`, `22.5%`, `73.8%`) | `logs/exp5_multi_graphs.jsonl` |
| **Byzantine resistance (`Exp 13b`)** | Under 25% adversarial nodes, `ring_structured` retains **51.7%**, outperforming denser graphs | `logs/exp13_iso_compute_byzantine.jsonl` |
| **Boundary: no-BB scaling collapse (`Exp 12a`)** | Removing the global blackboard collapses pure rings to **0.0%** at `N=128` | `logs/exp12_local_bb_noise.jsonl` |

**Takeaway**: Collective problem solving is not merely additive. Sparse communication + revocable shared memory unlocks large gains above a hard individual working-memory threshold (`M >= 2`), but dense communication amplifies early false consensus.

---

## Arc 2 — Self-Organization & Blackboard-Free Alternatives (`Exp 6–9, 15–16` `[Sim]`)

**Core question**: *Can systems evolve effective wiring from feedback alone — including without labels and without a global blackboard?*

- **Macro topology evolution (`Exp 6`, `logs/exp6_rl_topology_*.jsonl`)**: Starting from 8 homogeneous units (`p=0.5` for all directed edges), REINFORCE learns sparse routing topologies under communication cost (`λ=0.28`) that generalize to 100 unseen test seeds.
- **Local neuron RL without backprop (`Exp 7`, `logs/exp7_rl_neurons_*.json`)**: A 12-neuron recurrent circuit learns a staggered `AND + trap` task using **three-factor local RL** + synaptic pruning, validated via causal lesion ablations.
- **Label-free epistemic GRPO on unseen graphs (`Exp 8`, `logs/exp8_dynamic_rl_*.jsonl`)**: On procedurally generated unknown problem graphs, label-free epistemic rewards outperform naive consensus rewards during in-flight dynamic topology rewiring. *(Caveat: premise-width counting is exact on symbolic graphs; NL Goodharting remains `[Open]`.)*
- **Unsupervised pretraining accelerates sparse RL (`Exp 9`, `logs/exp9_neuron_pretrain_grpo_*.json`)**: Predictive pretraining before sparse binary `0/1` GRPO substantially boosts short-budget convergence.
- **Blackboard-free scaling via gossip (`Exp 15a`, `logs/exp15_bb_alternatives.jsonl`)**: When global blackboards are removed at `N=128`, periodic peer-to-peer cross-team gossip recovers completion from **0.0% → 82.9%** (**65.7%** with zero blackboards at all), whereas a narrow 4-slot broadcast hub (`gwtCapacity=4`) saturates to **0.0%**. *(Caveat: at synthetic `8×` price ratio, `best_of_4_frontier` still wins iso-compute.)*
- **28-neuron zero-blackboard modular circuits (`Exp 16`, `logs/exp16_modular_neurons_*.json`)**: 4 sparse long-range bridge axons (**83.0%**) and a 2-neuron thalamic relay (**84.0%**, **0.0%** false traps) achieve **5.6×–9.9×** higher accuracy per synapse than dense all-to-all.

---

## Arc 3 — Live Multi-Agent Engine Benchmark (`Exp 14` & `Exp 17` `[Live LLM]`)

**System built**: `src/engine/` implements [`DiscussingRoomEngine`](../src/engine/orchestrator.js) coupling four mechanisms from Arcs 1–2:
1. Three-column [`RevocableBlackboard`](../src/engine/blackboard.js) (cascade revocation, zero transcript bloat)
2. Parallel isolated lightweight scouts (breaks anchoring bias & cuts serial depth)
3. Executable [`VerifierGate`](../src/engine/verifier.js) (math checker & temp-dir isolated `node --test`)
4. Sparse heterogeneous escalation (`Carbon High` invoked **only** when the gate fails)

**Dual-track benchmark (`Exp 17`, `N=8`: 4 exact math + 4 multi-file Node.js debugging tasks, `logs/exp17_engine_benchmark.json`)**:

| Protocol | Accuracy | Math | Code | Calls | Wall-Clock | Est. Cost (`10×` ratio) |
|---|---:|---:|---:|---:|---:|---:|
| `P1_carbon_solo_1shot` | **8/8 (100%)** | 4/4 | 4/4 | 8 | `1,585s` | `130,570` (baseline) |
| `P2_carbon_with_verifier` | **8/8 (100%)** | 4/4 | 4/4 | 8 | `1,585s` | `130,570` (reused `P1`) |
| `P3_helium_naive_swarm` | **4/8 (50%)** | 4/4 | **0/4** | 24 | `434s` | `20,325` |
| **`P4_discussing_room_engine`** | **8/8 (100%)** | 4/4 | **4/4** | 30 | **`744s` (`2.13×` faster)** | **`63,728` (`-51.2%`)** |

- **Key win**: `P4` rescued weak-model multi-file code debugging from **0/4 (`P3`) → 4/4**, with only **25% escalation rate** (`2/8` tasks, `2` cascade revocations), cutting wall-clock latency by **2.13×** and estimated cost by **51.2%** at a `10×` price ratio (break-even ratio `1.83×` vs `P1`).
- **Honest caveats**:
  - Small sample size (`N=8`; `Exp 14` pilot `N=3` hit `3/3` ceiling across all protocols).
  - `P1` hit an **8/8 ceiling**, so Exp 17 measures **cost & latency parity**, not accuracy above a strong solo model.
  - Tokens are estimated via `chars / 3.8` (preview subagent API does not expose billing tokens).
  - On `C2` & `C3`, the compact `P4` Round-2 prompt omitted full source files, triggering drift caught & revoked by `VerifierGate` (fixed on `C4`, where `Helium Low` passed `12/12` with **0** Carbon calls).

---

## Arc 4 — Mechanism Ablation, Latent-Space Communication & Cognitive Boundaries (`Exp 18–20` `[Sim]`)

### Exp 18 — 6-Group Neural Ablation of `P4` (`logs/exp18_neuron_ablation_summary.json`, `N=400`/group)

| Group | Exact Match (Std / Hard) | `Δ` vs `A_full_P4` | Avg Cost | Avg Latency |
|---|---:|---:|---:|---:|
| **`A_full_P4`** | **61.25%** (`61.5% / 61.0%`) | `0.00pp` | `28.85` | `12.14` |
| `B_no_strong_escalation` | `56.75%` (`62.0% / 51.5%`) | `-4.50pp` | `9.40` | `6.40` |
| **`C_no_revocable_bb`** | **`44.75%`** (`47.5% / 42.0%`) | **`-16.50pp`** (largest drop) | `21.90` | `9.36` |
| `D_no_process_verifier` | `52.75%` (`54.5% / 51.0%`) | `-8.50pp` | `25.95` | `10.98` |
| `E_no_isolated_scouts` | `54.00%` (`55.5% / 52.5%`) | `-7.25pp` | `27.90` | `13.56` |
| `F_full_ctx_simple_serial` | `20.00%` (`24.0% / 16.0%`) | `-41.25pp` | `6.00` | `6.00` |
| `F0_lossy_serial_ref` | `8.75%` (`8.5% / 9.0%`) | `-52.50pp` | `6.00` | `6.00` |
| `Solo_Strong_ref` (1-shot) | `36.25%` (`38.0% / 34.5%`) | `-25.00pp` | `20.00` | `8.00` |

Decomposition: weak organization gain (`B - F`) = **+36.75pp**, context integrity (`F - F0`) = **+11.25pp**, revocable blackboard (`A - C`) = **+16.50pp**, process verifier (`A - D`) = **+8.50pp**, scout isolation (`A - E`) = **+7.25pp**, sparse strong escalation (`A - B`) = **+4.50pp**. *(Caveat: `A/B` permit verifier retries whereas `Solo_Strong_ref` is 1-shot.)*

### Exp 19 — Pure-JS `LatentMAS` Reproduction (`logs/exp19_latent_mas_summary.json`)

Built a zero-dependency 2-layer Decoder-Only Transformer (`L=2, d=20, H=4, dFF=40`, 8,640 params, analytical backprop `maxAbsErr=9.64e-11`, bit-exact KV cache `maxKvDiff=0`, closed-form ridge alignment `W_a`).

- **Shared full context, exact iso-FLOPs (`202,240`)**: multi-agent latent `D` (**82.4% ±4.7%**) vs single-agent continuous latent `B` (**80.8% ±4.9%**) → **`Δ = +1.6pp` (NOT statistically significant**, combined CI `±6.79pp`), while `D` transmits `5,440 B` FP32 KV cache.
- **Private sharded views**: `D_sharded_latent` (**75.6%**) beats discrete text `C_sharded_nl` (**44.0%**, **+31.6pp**) with **34.4% fewer FLOPs**, at **373×** larger payload bytes.
- **Critical failure boundaries**: removing `W_a` drops **-22.8pp** (`59.6%`); unaligned heterogeneous weights (`[A, A, B]`) collapse to **12.4%** (chance **12.5%** vs `D_modelB_ref` `70.8%`); training-free multi-step rollout drifts (`m=0→3`: **98.8% → 68.0%**).

### Exp 20 — Cognitive Unit Boundaries & Three-Bus Selective Communication (`logs/exp20_cognitive_boundary_summary.json`)

Compared 5 architectures across 5 tasks (`S0_solo_isoparam = 3,217 > C4 = 2,984 > C3 = 2,646 > C2 = 2,293 > C1 = 1,087` params):

- **Emergent disentangled factors**: Modular `C2/C3/C4` organize to effective rank **2.05–2.06** (latent factor probe `R² = 0.9945–0.9951`) vs entangled solo `S0` (**5.13**, `R² = 0.9652`).
- **Frozen-trunk transfer (`T4`, `K=60`)**: `C3` reaches **78.7%** vs `S0` **59.0%** (**+19.7pp**).
- **Zero-shot OOD corruption (`T5`)**: Modular units retain **91.3%–93.3%** vs `S0` **59.3%** (**+32.0–34.0pp**). Notably, static `C2` (**93.3%**) matches gated `C3` (**91.3%**) — **bounded encapsulation drives most OOD robustness**.
- **Selective Three-Bus routing (`C4`, `λ_bw = 0.045`)**: Automatically learns **0.0%** Blue-Bus usage on symbolic `T1` (**100.0%** acc), **94.0%** on continuous `T2` (**95.7%**), and **79.3%** on conditional routing `T3` (**90.3%**), saving **35.2% bandwidth** (`108 B → 70 B`).

---

## Arc 5 — Self-Evolving Protocols Above Frozen Base Units (`Exp 21` `[Sim]`)

**Core question**: *Instead of hand-designing multi-agent rules, can a Dr.GRPO controller evolve communication protocols above completely frozen base models?*

- **Setup** (`logs/exp21_protocol_evolution_summary.json`): 3 frozen unsupervised local autoencoders (`MSE 0.00037–0.00066`, verified **`baseWeightsUnchanged = true`**, checksum `-253.9726076339` before & after) + Dr.GRPO with floored advantage scaling (`denom = max(0.25, rStd)`) preventing premature-silence collapse.
- **Overall outcome**: `E1_rl_evolved_protocol` achieves **92.8%** accuracy at **8.41 B** avg payload (**-73.7%** vs always-full `B3` at `32 B`) and **0.8547** net reward — beating every fixed baseline (`B0: -0.0733`, `B1: 0.6317`, `B2: 0.7512`, `B3: 0.5692`).
- **5 autonomously discovered behaviors (without regime labels)**:
  1. `R1_isolate_local`: **100%** silence / isolation (`0 B`).
  2. `R2_symbolic_blackboard`: **100%** 2-bit Green Blackboard (`6 B`; coarse acc `100%`, continuous `R² = 0.1145` vs latent code `R² = 0.9903`).
  3. `R3_directed_latent`: **100%** directed latent routing (`16 B`).
  4. `R4_feedback_rewire` (easy): **99.3%** Round-1 early stop.
  5. `R4_feedback_rewire` (hard): **100%** Round-2 latent rewiring (**99.1%** single-partner `16 B` + **0.9%** `A2`, bypassing `32 B` full bus), rescuing accuracy **31.8% → 77.3% (+45.5pp)**.

---

## Future Outlook — Where To Take This Next (`[Open]`)

1. **Real Open-Weight Protocol Evolution (`Issue #8`)**: Plug a learned Dr.GRPO Three-Bus controller into `src/engine/orchestrator.js` above frozen open-weight LLMs (`Ollama` / `vLLM`), replacing the static escalation heuristic.
2. **Real `4B–8B` `LatentMAS` & Heterogeneous Adapters (`Issues #3, #7`)**: Test iso-FLOP `B vs D` and sharded `C vs D` on real PyTorch/vLLM Transformers, and learn cross-model KV adapters (`Hybrid-LatentMAS`) to bridge independently trained weights.
3. **Harder Code Benchmarks & Live Ablation (`Issues #1, #2, #6`)**: Author `20+`-file coupled repositories that break the `8/8` solo ceiling, pin exact tokenizers, and isolate `RevocableBlackboard` vs `VerifierGate` vs scouts on live LLMs.
4. **Anti-Goodharting Epistemic Rewards & Byzantine Gossip (`Issues #5, #10`)**: Test label-free rewards against citation-stuffing attacks and run `N=16–64` adversarial gossip stress tests on live models.
5. **Multi-Seed Statistical Hardening (`Issue #4`)**: Upgrade `Exp 18–21` to `N >= 5` seeds and switch `src/generateReport.js` from Wald CIs to Wilson score intervals.

Start exploring or submit your own auditable run using [`docs/RESULT_EXCHANGE_SPEC.md`](../docs/RESULT_EXCHANGE_SPEC.md) and [`docs/GITHUB_ISSUE_DRAFTS.md`](../docs/GITHUB_ISSUE_DRAFTS.md).
