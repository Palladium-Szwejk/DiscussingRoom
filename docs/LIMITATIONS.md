# Limitations, Confounds, and What This Repository Does Not Claim

Scientific honesty is a core rule of DiscussingRoom. Read this document alongside every result table.

## 1. Synthetic-to-Real Gap (Exp 1–13, 15–16, 18–21)

- **Dual-graph sandbox (`Exp 1–5, 8, 10–13, 15`)** models ideas as discrete nodes and probabilistic synthesis rules. It cannot capture language ambiguity, concept invention, or real-world verification cost.
- **Local-RL micro-neurons (`Exp 7, 9, 16`)** solve small staggered boolean/trap circuits (12–28 neurons).
- **Neural/Transformer studies (`Exp 18–21`)** use compact pure-JS networks (e.g., 8,640-parameter 2-layer Transformer in `Exp 19`, 6D→8D autoencoders in `Exp 21`). Do **not** assume identical percentage drops or gains on billion-parameter LLMs.
- **External validity**: Results identify structural hypotheses and failure modes worth testing on real systems; they do **not** prove general laws of biological or frontier artificial intelligence.

## 2. Live LLM Benchmarks (`Exp 14`, `Exp 17`)

- **Tiny sample size**: `Exp 14` has `N=3` logic puzzles; `Exp 17` has `N=8` tasks (4 math + 4 small Node.js codebases of 3–5 files each). Do not generalize pass rates statistically.
- **Frontier ceiling effect**: The strong solo baseline (`Gemini Carbon (High)`) achieved `3/3` in `Exp 14` and `8/8` in `Exp 17`. Therefore, these runs demonstrate **latency reduction (`2.13×`), estimated cost savings (`51.2%` at `10×` price ratio), and rescuing weak-model code drift (`0/4 → 4/4`)** — they do **not** show multi-agent accuracy exceeding a strong solo model.
- **Estimated token accounting**: The execution environment's subagent API did not expose billing token counts or USD prices. Token totals are estimated as `chars / 3.8`, and costs are reported as price-ratio break-even multipliers (`5× / 10× / 15×`).
- **Closed preview model aliases**: `Gemini Carbon (High)` and `Gemini Helium (Low)` are host-specific preview identifiers rather than pinned open-weight checkpoints with public weights hashes. External contributors should reproduce on pinned open-weight or publicly versioned API models.
- **Non-billing `P2` reuse**: In `Exp 17`, `P2_carbon_with_verifier` reused `P1_carbon_solo_1shot` outputs verbatim (zero extra repair calls) because `P1` already scored `8/8`.
- **Prompt-inclusion confound (`Exp 17 P4 C2/C3 vs C4`)**: In `P4` Round 2 for `C2` and `C3`, the compact synthesizer prompt omitted original source files, inducing contract drift that `VerifierGate` caught and escalated to `Carbon High` in Round 3. Once full source files were included alongside the compact blackboard on `C4`, `Helium Low` solved `12/12` in Round 2 with `0` Carbon calls.

## 3. Statistical & Experimental Design Caveats

- **Normal-approximation 95% CIs**: `src/generateReport.js` uses `1.96 * sqrt(p(1-p)/n)`, which collapses to `±0.0` at extreme proportions (`p = 0` or `p = 1`) and is optimistic at small `N`. The v1.0 [Result Exchange Spec](./RESULT_EXCHANGE_SPEC.md) requires **Wilson score intervals** for all new submissions.
- **Single-seed neural training (`Exp 18–21`)**: Although evaluation sets contain `250–400` unseen instances per task/group, each model architecture was trained with a single deterministic seed. Multi-seed variance sweeps remain open work (Issue #4 in [GITHUB_ISSUE_DRAFTS.md](./GITHUB_ISSUE_DRAFTS.md)).

## 4. Specific Per-Experiment Confounds

- **Exp 18 (`A–F` ablation)**: `A` and `B` are permitted bounded verifier-guided retries (`B` up to 3 attempts), whereas `Solo_Strong_ref` is a single-shot unverified forward pass. Thus `B > Solo_Strong_ref` reflects *organization + verifier retry*, not organization alone.
- **Exp 19 (`LatentMAS` reproduction)**: The tiny 2-layer model was trained exclusively on discrete token sequences. Closed-form alignment `W_a` reached `cos ≈ 0.75–0.79` (not `1.0`), so extra training-free latent steps accumulated drift (`m=0 → 3`: `98.8% → 68.0%`). Real 7B+ pretrained LLMs with smoother embedding manifolds may behave differently under longer `m`.
- **Exp 20 (`T5` OOD fault isolation)**: Static `C2_mid_coupling` (`93.3%`) matched or slightly beat gated `C3_high_coupling` (`91.3%`) on `T5`. Thus **bounded modular encapsulation** explains most OOD robustness; dynamic Purple routing primarily contributes to **cross-task transfer (`T4`)** and **bandwidth savings (`C4`)**.
- **Exp 21 (`R4` Stage-A warmup & discrete action space)**: The controller chooses among 5 hand-defined discrete protocol slots rather than continuous arbitrary message topologies, and Stage-A warmup gave `round=1` exposure to `R4_hard` examples (`50%` guided / `50%` random) so the solver could interpret Round-2 signals.

## 5. What This Repository Does **Not** Claim

- It does **not** claim that multi-agent weak models universally beat strong single models under equal compute budgets.
- It does **not** claim to have solved open-ended natural-language latent collaboration or heterogeneous LLM KV-cache alignment.
- It does **not** claim that label-free epistemic rewards are immune to gaming in unrestricted natural language.
- It does **not** claim production readiness for `src/engine/` on sensitive, un-sandboxed repositories (note: `VerifierGate` executes patched task tests in a temp directory using `node --test`, not a container/VM sandbox).
