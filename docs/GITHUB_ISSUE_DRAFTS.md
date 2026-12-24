# Claimable GitHub Issue Drafts

Each issue below is scoped to be independently claimable by an external contributor. Copy any section directly into a GitHub Issue.

---

## Issue 1 — Re-run Exp 17 dual-track benchmark on pinned open-weight models with exact tokenizer counts
- **Labels**: `reproduction`, `benchmark`, `good first experiment`
- **Difficulty / Hardware**: Medium · Single consumer GPU (8–24 GB VRAM) or API key
- **Related**: `Exp 17`, `benchmarks/`, `src/engine/`, [RESULT_EXCHANGE_SPEC.md](./RESULT_EXCHANGE_SPEC.md)
- **Why**: Historical `Exp 17` used closed preview aliases (`Gemini Helium Low` / `Carbon High`) and character-estimated tokens (`chars / 3.8`).
- **Tasks**:
  - Run `P1–P4` on `M1–M4` and `C1–C4` using pinned open-weight pairs (e.g., `3B–4B` weak + `14B–32B` strong, or `7B` vs `70B`).
  - Record exact tokenizer/billing token counts, real USD/energy cost, and wall-clock time.
  - Ensure `P4` Round-2 synthesizer prompt consistently includes full source files across `C1–C4`.
- **Acceptance Criteria**: Validated JSON submissions under `community_results/exp17/`, SHA-256 of raw transcripts, Wilson 95% CIs, and negative results reported faithfully.

---

## Issue 2 — Add harder cross-repository code tasks (`20+` files) breaking the `8/8` solo ceiling
- **Labels**: `benchmark`, `help wanted`
- **Difficulty / Hardware**: Medium–Hard · CPU only (authoring) + LLM access (calibration)
- **Related**: `Exp 17`, `benchmarks/code_tasks/`
- **Why**: Solo `Carbon High` hit `8/8` (`100%`) in `Exp 17`, preventing measurement of multi-agent accuracy gains above a strong single model.
- **Tasks**:
  - Author 4–6 spoiler-free Node.js (or Python) multi-module tasks (`20+` files, coupled cross-file invariants, automated isolated test suites).
  - Verify reference solutions pass 100% and starter code fails.
- **Acceptance Criteria**: Tasks pass `npm run bench:check` (or equivalent isolated verifier), zero spoilers, MIT-compatible original code.

---

## Issue 3 — Replicate Exp 19 (`LatentMAS` `B vs D` iso-FLOP test) on real 4B–8B open-weight LLMs
- **Labels**: `research`, `latent-space`, `gpu-required`
- **Difficulty / Hardware**: Hard · 16–48 GB VRAM (`PyTorch` / `vLLM`)
- **Related**: `Exp 19`, `Gen-Verse/LatentMAS`, [RESEARCH_QUESTIONS.md](./RESEARCH_QUESTIONS.md) RQ4
- **Why**: `Exp 19` used an 8,640-param pure-JS Transformer where `W_a` drifted across `m=0→3`. Whether `D` beats `B` under matched FLOPs on real 4B–8B models remains open.
- **Tasks**:
  - Create isolated directory `replications/latentmas_hf/` (do not add dependencies to root `package.json`).
  - Run matched-FLOP `A/B/C/D` (plus sharded private-view `C_sharded` vs `D_sharded`) on `Qwen3-4B`/`8B` or `Llama-3.2-3B`/`8B`.
  - Measure accuracy, Wilson 95% CI, FLOPs/wall-clock, KV-cache payload bytes, and peak VRAM.
- **Acceptance Criteria**: Reproducible script + `requirements.txt` + validated JSON summary under `community_results/exp19/`.

---

## Issue 4 — Multi-seed statistical sweeps & Wilson score CIs for Exp 18–21 and report generator
- **Labels**: `statistics`, `good first issue`
- **Difficulty / Hardware**: Easy · CPU only (`Node.js >= 20`)
- **Related**: `Exp 18–21`, `src/generateReport.js`, [LIMITATIONS.md](./LIMITATIONS.md)
- **Why**: `Exp 18–21` currently run a single training seed, and `src/generateReport.js` uses Wald normal-approximation CIs (`±0.0` at `p = 0/1`).
- **Tasks**:
  - Add `--seeds=N` option (`N >= 5`) to `exp18..21` scripts reporting mean ± std across seeds (without overwriting original baseline logs).
  - Switch `ci95` in `src/generateReport.js` to Wilson score intervals (reusing `wilsonCi95` from `src/validateResultSubmission.js`).
- **Acceptance Criteria**: `npm test` passes, new multi-seed logs saved under separate filenames (`*_multiseed.json`).

---

## Issue 5 — Anti-Goodharting evaluation of label-free epistemic rewards in natural language
- **Labels**: `research`, `rl`, `safety`
- **Difficulty / Hardware**: Hard · LLM access or GPU
- **Related**: `Exp 8`, `src/rlDynamicRoom.js`, [RESEARCH_QUESTIONS.md](./RESEARCH_QUESTIONS.md) RQ3
- **Why**: Premise-width rewards are exact on symbolic graphs, but LLMs in natural language may game citation counts or fabricate false supporting claims.
- **Tasks**:
  - Design an adversarial prompt/debate suite with reward-hacking strategies (citation stuffing, plausible-sounding tautologies).
  - Test whether citation-verification gates (`VerifierGate`) prevent reward gaming.
- **Acceptance Criteria**: Reproducible benchmark, quantitative Goodharting gap report, and honest failure cases.

---

## Issue 6 — Live-LLM ablation isolating `RevocableBlackboard`, `VerifierGate`, and scouts (Exp 18 live)
- **Labels**: `reproduction`, `ablation`, `help wanted`
- **Difficulty / Hardware**: Medium · LLM API or local GPU
- **Related**: `Exp 17`, `Exp 18`, `src/exp18AblationNeurons.js`
- **Why**: `Exp 18` tested `A–F` on simulated MLPs; isolating each mechanism on real LLMs (including matched retry budgets vs `Solo_Strong_with_verifier`) is still unverified.
- **Tasks**:
  - Run `A–F` (+ `Solo_Strong_with_verifier` with matched retry cap) on `benchmarks/` using a fixed open-weight model pair.
  - Keep a single independent final oracle separate from process feedback.
- **Acceptance Criteria**: Validated submission JSONs for every group under `community_results/exp18/`.

---

## Issue 7 — Learned cross-model adapters (`Hybrid-LatentMAS`) for heterogeneous-weight recovery
- **Labels**: `research`, `latent-space`, `gpu-required`
- **Difficulty / Hardware**: Hard · GPU (`PyTorch`)
- **Related**: `Exp 19` (`D_hetero_unaligned`), RQ4
- **Why**: Raw KV transfer between independently trained weights collapsed to `12.4%` (chance `12.5%`) in `Exp 19`.
- **Tasks**:
  - Train lightweight linear/LoRA/MLP cross-model adapters mapping Model A's layer-wise KV space into Model B's KV space.
  - Measure accuracy recovery vs adapter training cost and bandwidth.
- **Acceptance Criteria**: Comparison against same-weight `D`, unaligned `D_hetero`, and discrete text `C_multi_nl`.

---

## Issue 8 — Integrate selective Three-Bus routing (`Exp 20 C4` + `Exp 21 Dr.GRPO`) into `src/engine/`
- **Labels**: `enhancement`, `engine`, `research`
- **Difficulty / Hardware**: Medium–Hard · CPU + LLM access
- **Related**: `Exp 20`, `Exp 21`, `src/engine/orchestrator.js`
- **Why**: `src/engine/` currently uses a static heuristic escalation rule rather than a learned controller choosing isolation / blackboard / escalation.
- **Tasks**:
  - Design an optional pluggable `ProtocolController` interface in `src/engine/` (defaulting to current heuristic behavior to preserve backward compatibility).
  - Test a Dr.GRPO-trained lightweight controller with floored advantage `max(0.25, rStd)` on `benchmarks/`.
- **Acceptance Criteria**: Zero breaking changes to existing engine tests + cost/latency comparison vs static `P4`.

---

## Issue 9 — Add pluggable OpenAI-compatible / Ollama / vLLM adapter & standardize `P4` prompts
- **Labels**: `enhancement`, `dx`, `good first issue`
- **Difficulty / Hardware**: Easy · CPU + optional local Ollama
- **Related**: `src/engine/orchestrator.js`, `Exp 17`
- **Why**: External users need a zero-dependency `fetch`-based adapter to run `DiscussingRoomEngine` against local or hosted OpenAI-compatible APIs without writing boilerplate.
- **Tasks**:
  - Add `src/engine/adapters/openaiCompatible.js` using Node 20+ built-in `fetch` (API key read strictly from env var, never logged).
  - Fix `P4` Round-2 synthesizer prompt template to consistently include original source files on code tasks.
- **Acceptance Criteria**: Mock-server unit tests in `test/` passing offline with zero API keys required.

---

## Issue 10 — Live-LLM Byzantine / gossip stress test (`N = 16–64`)
- **Labels**: `research`, `security`, `gpu-required`
- **Difficulty / Hardware**: Hard · High-throughput local inference (`vLLM`)
- **Related**: `Exp 13b`, `Exp 15a`, RQ1, RQ2
- **Why**: `ring_structured` resisted 25% Byzantine nodes (`51.7%`) and peer-to-peer gossip reached `82.9%` at `N=128` in simulation; neither has been tested with live LLMs generating persuasive misinformation.
- **Tasks**:
  - Inject 12.5% and 25% adversarial agents prompted to defend plausible false answers.
  - Compare `all_to_all`, `global_bb`, `local_plus_gossip`, and `ring_revocable_bb`.
- **Acceptance Criteria**: Accuracy, false-consensus-at-end rate, and token cost reported with Wilson 95% CIs.
