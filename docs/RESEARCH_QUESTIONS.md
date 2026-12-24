# Core Research Questions

Tracing the progression from [Blueprint.md](../Blueprint.md) through [ROADMAP.md](../ROADMAP.md), DiscussingRoom organizes its investigation around six questions. Each explicitly separates **simulation evidence**, **live LLM evidence**, and **unverified hypotheses**.

---

## RQ1. Holding individual capability fixed, how do topology, rhythm, and interruption rules shape collective problem solving?

- **Related experiments**: Exp 1, 4, 5, 10, 11, 12, 13.
- **Observed in simulation**: Sparse local structures (`groups_bridge`, `ring` when paired with a global blackboard) reduce redundant echoing and delay premature false consensus compared to `all_to_all`. Once the global blackboard is removed (`Exp 12a`), pure rings collapse to `0.0%` at `N=128`. Under 25% Byzantine nodes (`Exp 13b`), `ring_structured` retains higher accuracy (`51.7%`) than denser graphs.
- **Observed on live LLMs**: In `Exp 17` (`N=8`), parallel isolated scouts reduced serial wall-clock latency (`744s` vs `1,585s` solo strong) and avoided the sequential telephone-game drift seen in `P3` (`0/4` code).
- **Still unverified**: Optimal sparsity and interruption thresholds on `16–64` live LLM agents and on noisy, open-ended real-world repositories.

---

## RQ2. When is a shared revocable blackboard necessary, and what works when no global blackboard exists?

- **Related experiments**: Exp 2, 3, 12, 15, 16, 18.
- **Observed in simulation**: Structured revocable blackboards dramatically rescue tight working memory (`M=2, 3`). Removing the revocable blackboard causes the single largest ablation drop in `Exp 18` (`-16.5pp`). Without a global blackboard (`Exp 15a`), periodic peer-to-peer cross-team gossip recovers `N=128` completion from `0.0%` to `82.9%` (`65.7%` with zero blackboards at all), while a narrow 4-slot broadcast hub (`gwtCapacity=4`) saturates to `0.0%`. In a 28-neuron zero-blackboard circuit (`Exp 16`), 4 sparse bridge axons (`83.0%`) and a 2-neuron thalamic relay (`84.0%`, `0.0%` false traps) achieve `5.6×–9.9×` higher accuracy per synapse than dense all-to-all.
- **Observed on live LLMs**: Combining `RevocableBlackboard` + `VerifierGate` + sparse escalation (`Exp 17 P4`) lifted weak-model code pass rate from `0/4` (`P3`) to `4/4`.
- **Still unverified**: Separate live-LLM ablation isolating `RevocableBlackboard` from `VerifierGate` and source-context completeness; decentralized gossip protocols on live LLMs without shared storage.

---

## RQ3. Can reinforcement learning self-organize communication topology and synaptic structure — including under label-free rewards?

- **Related experiments**: Exp 6, 7, 8, 9, 16, 21.
- **Observed in simulation**: REINFORCE learns sparse group-bridge-like topologies under communication cost (`Exp 6`). Three-factor local RL without backprop solves staggered AND+trap tasks with heavy synaptic pruning (`Exp 7`, `Exp 16`). On procedurally generated unseen graphs (`Exp 8`), label-free epistemic rewards outperform naive consensus rewards. Unsupervised predictive pretraining sharply improves short-budget sparse binary GRPO (`Exp 9`). Using floored advantage scaling (`Dr.GRPO`, `max(0.25, rStd)`) prevents premature-silence collapse during bandwidth-penalized protocol evolution (`Exp 21`).
- **Observed on live LLMs**: Not yet tested.
- **Still unverified**: Whether label-free epistemic rewards resist Goodharting/gaming when computed over free-form natural language rather than exact symbolic premise graphs.

---

## RQ4. Under matched compute budgets, when does continuous latent-space communication outperform discrete text?

- **Related experiments**: Exp 14, 17, 19.
- **Observed in simulation (`Exp 19`, pure-JS 8.6K-param Transformer)**:
  - **Shared full context, iso-FLOPs (`202,240`)**: multi-agent `LatentMAS` `D` (`82.4% ±4.7%`) shows **no statistically significant gain** over single-agent continuous latent reasoning `B` (`80.8% ±4.9%`, `Δ = +1.6pp`, combined 95% CI `±6.79pp`), while paying `5,440 B` FP32 (`2,720 B` FP16) of KV-cache transfer.
  - **Private sharded views with lossy text bottleneck**: `D_sharded_latent` (`75.6%`) beats `C_sharded_nl` (`44.0%`, `+31.6pp`) with `34.4%` fewer FLOPs, at `373×` larger payload bytes.
  - **Boundary conditions**: removing ridge alignment `W_a` drops `-22.8pp`; mixing unaligned independently trained weights (`[A, A, B]`) collapses to `12.4%` (chance `12.5%`). Multi-step training-free latent rollout drifts (`m=0→3`: `98.8% → 68.0%`).
- **Observed on live LLMs**: Not tested (closed subagent APIs do not expose hidden states or KV caches).
- **Still unverified**: Iso-FLOP `B vs D` replication on real 4B–8B open-weight Transformers (`PyTorch`/`vLLM`), and learned adapters (`Hybrid-LatentMAS`) for heterogeneous weights.

---

## RQ5. Is a single model the natural basic unit of intelligence, and should systems select communication channels adaptively?

- **Related experiments**: Exp 20.
- **Observed in simulation (`Exp 20`, iso/advantage params: `S0=3,217 > C4=2,984 > C3=2,646`)**: Modular coupled units (`C2/C3/C4`) spontaneously organize around effective rank `2.05–2.06` (matching 2 hidden latent factors, probe `R² = 0.9945–0.9951`) vs entangled `S0` (`5.13`, `R² = 0.9652`). On frozen-trunk transfer (`T4`, `K=60`), `C3` scores `78.7%` vs `S0` `59.0%` (`+19.7pp`). On zero-shot OOD irrelevant-channel corruption (`T5`), modular architectures retain `91.3%–93.3%` vs `S0` `59.3%` (`+32.0–34.0pp`), though static `C2` (`93.3%`) matches gated `C3` (`91.3%`) — showing bounded encapsulation drives most OOD robustness. Under a small bandwidth cost (`λ_bw=0.045`), selective Three-Bus `C4` learns `0.0%` Blue-Bus usage on symbolic `T1` (`100.0%` acc), `94.0%` on continuous `T2` (`95.7%`), and `79.3%` on routing `T3` (`90.3%`), saving `35.2%` bandwidth vs `C3`.
- **Observed on live LLMs**: Not yet tested.
- **Still unverified**: Recursive composability across hierarchical cognitive scales and real multimodal/text representation streams.

---

## RQ6. Can communication protocols evolve automatically above frozen base models without hand-designed rules?

- **Related experiments**: Exp 21.
- **Observed in simulation (`Exp 21`, frozen autoencoders verified `baseWeightsUnchanged = true`)**: Above three frozen local autoencoders (`MSE 0.00037–0.00066`), a Dr.GRPO controller + lightweight compression adapters achieves `92.8%` accuracy, `8.41 B` avg bandwidth (`73.7%` lower than always-full `B3`), and `0.8547` net reward — beating every fixed baseline (`B0: -0.0733`, `B1: 0.6317`, `B2: 0.7512`, `B3: 0.5692`). Without regime labels it discovers: `100%` isolation on `R1`, `100%` 2-bit Green Blackboard on `R2` (coarse acc `100%`, continuous `R²=0.11` vs latent code `R²=0.9903`), `100%` directed routing on `R3`, and `99.3%` Round-1 early-stop + `100%` Round-2 latent rewiring on `R4_hard` (`31.8% → 77.3%`, `+45.5pp`, unexpectedly choosing cheaper `16 B` single-partner routing over `32 B` full bus).
- **Observed on live LLMs**: Not yet tested.
- **Still unverified**: Scaling protocol evolution from 5 discrete slots over 6D→8D autoencoders to open-weight LLM tool/memory/KV-cache routers.
