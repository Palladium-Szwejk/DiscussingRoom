# DiscussingRoom Open-Source Readiness Report

**Audit Date**: 2026-12-24  
**Preparation Branch**: `prep/open-source-release` (branched from untouched baseline commit `299e978` on `main`)  
**Release Verdict**: **GO — Ready for Public Release (`release/v0.1.0`)**. All P0 maintainer confirmations are resolved (MIT license confirmed, author identity set to `zikroudeshh <zikroudeshh@gmail.com>`, English-first `Blueprint.md` + preserved `Blueprint.zh-CN.md`, `Graph.jpg` removed and excluded from the clean orphan release branch `release/v0.1.0`, preview model aliases kept as experimental evidence). **No remote has been added, nothing has been pushed, and the repository remains local/private.**

---

## 1. Repository Preservation Check

| Asset | Status |
|---|---|
| `Blueprint.md` | **Updated** — polished, structured English blueprint with Mermaid dual-graph diagram replacing `Graph.jpg` |
| `Blueprint.zh-CN.md` | **Added** — original hand-written Chinese blueprint preserved verbatim with link to `Blueprint.md` |
| `Graph.jpg` | **Removed** per maintainer decision (`git rm Graph.jpg`) and excluded from clean orphan branch `release/v0.1.0` history |
| `logs/` (32 raw files, `15.74 MB`, Exp 1–21) | **Untouched** (`git diff main -- logs/` empty) |
| Core simulation / engine code (`src/engine/`, `src/exp*.js`, `src/rl*.js`, `src/miniTransformer.js`) | **Untouched** (no unnecessary refactoring) |
| `src/generateGuide.js` | **1-line path hygiene edit only** (`d:\Projects\DiscussingRoom` → `DiscussingRoom`) |

---

## 2. Scientific & Reproducibility Audit Matrix (Exp 1–21)

| Exp | Tier | Dataset / N | Seeds | Determinism | Stat Method | Key Confounds / Caveats | Valid Claim Scope |
|---|---|---|---|---|---|---|---|
| 1–5 | Simulation | 120–400 trials/group | Fixed base seeds | Bit-exact | Wald 95% CI | Free global BB in Exp 1/3/4/5; synthetic probs | Organizational hypotheses in symbolic graphs |
| 6 | Simulation | 800 eval trials | Fixed | Bit-exact | Mean/CI | Single fixed 10-node graph | REINFORCE can learn sparse routing |
| 7 | Simulation | 12-neuron circuit | Fixed | Bit-exact | Train tail + lesion | Toy staggered AND+trap task | Three-factor local RL works without backprop |
| 8 | Simulation | 2,520 eval trials | Fixed | Bit-exact | Mean/CI | Graph premise width exact; NL gaming untested | Label-free epistemic reward works on graphs |
| 9 | Simulation | Toy neurons | Fixed | Bit-exact | Eval accuracy | Short vs long RL budget comparison | Pretraining speeds sparse binary GRPO |
| 10–11 | Simulation | `N=1..64`, 2,500+1,920 rows | Fixed | Bit-exact | Wald 95% CI | Free global BB; fixed memory thresholds | Scaling requires sparse topo + external memory |
| 12–13 | Simulation | `N=16..256`, 2,190+1,740 rows | Fixed | Bit-exact | Wald 95% CI | Synthetic price ratios (`8×/24×`) | No-BB collapse, Byzantine isolation, iso-compute reality |
| 14 | **Live LLM Pilot** | `N=3` logic puzzles | Non-det API | Re-audit only | Exact `k/3` | All protocols `3/3` (ceiling); `chars/3.8` tokens; preview model names | Protocol executes end-to-end; cost break-even formula |
| 15 | Simulation | `N=16..128`, 1,290 rows | Fixed | Bit-exact | Wald 95% CI | Narrow `gwtCapacity=4`; synthetic `8×/24×` cost | Gossip recovers `82.9%` without global BB |
| 16 | Simulation | 28-neuron circuit, `N=400` | Fixed | Bit-exact | Eval acc / eff | Toy 2-module AND+trap | Sparse bridges / thalamic relay beat dense efficiency |
| 17 | **Live LLM Bench** | `N=8` (4 math + 4 code) | Non-det API | Re-audit only | Exact `k/8` | `P1` hits `8/8` ceiling; `chars/3.8` tokens; `P2` reused `P1`; `C2/C3` R2 omitted source files | Latency `2.13×`, est cost `-51.2%` @ `10×`, rescued `P3` code `0/4→4/4` |
| 18 | Simulation | `N=400` unseen (Std+Hard) | 1 train seed | Metrics det. | Wald 95% CI | `A/B` allow verifier retries; `Solo` is 1-shot | Relative mechanism contributions inside synthetic MLP |
| 19 | Simulation | `N=250` unseen | 1 seed/model | Metrics det. | Wald 95% CI | 8.6K-param Transformer; `W_a` drift (`cos 0.75–0.79`) | Exact iso-FLOP `B≈D`; sharded `D>>C`; hetero collapse |
| 20 | Simulation | `N=300`/task × 5 tasks | 1 train seed | Metrics det. | Wald 95% CI | `C2` (`93.3%`) matches `C3` (`91.3%`) on `T5` | Encapsulation drives OOD; routing drives `T4` & bandwidth |
| 21 | Simulation | `N=300`/regime × 4 | 1 train seed | Metrics det. | Mean accuracy | Stage-A `round` hint; 5 discrete actions; `R4` chose `16 B` single-route over `32 B` | Dr.GRPO floored adv prevents collapse; frozen-base evolution |

---

## 3. Security, Privacy & Metadata Audit

| Check | Result | Action Taken |
|---|---|---|
| API keys (`AIza*`, `sk-*`, `ghp_*`, `AKIA*`, `Bearer`) | **0 hits** | Clean |
| Private keys (`BEGIN ... KEY`) | **0 hits** | Clean |
| Personal emails (`@gmail`, `@outlook`, `@qq`, `@163`) | **0 hits** | Clean |
| Internal IDs (`conversationId`) | **0 hits** | Clean |
| Hardcoded local paths (`C:\Users\`, `D:\Projects\`) | **1 hit** (`src/generateGuide.js:1032` → `reports/实验解读.md:629`) | **Fixed** (replaced with relative `DiscussingRoom`) |
| `Graph.jpg` | **Removed** per maintainer decision; absent from `release/v0.1.0` commit history | Deleted (`git rm`) |
| `logs/` size & Git LFS need | `15.74 MB` total, max single file `2.22 MB` | Fits cleanly in standard Git without LFS |
| Local host clock timestamps (`2026-12-23` / `2026-12-24`) | Present in `Exp 19–21` JSONs & generated report headers | Documented in `docs/REPRODUCIBILITY.md` |
| Git author identity | Set repo-locally to `zikroudeshh <zikroudeshh@gmail.com>` | Confirmed by maintainer |

---

## 4. Third-Party Code, Models & License Compatibility

| Item | License / Origin | Compatibility |
|---|---|---|
| npm runtime / dev dependencies | **None (`0` dependencies)** | Zero supply-chain license conflict |
| Frontend (`public/`) | Clean-room HTML/CSS/JS; zero CDN/external fonts | Clean |
| `src/rng.js` (Mulberry32) | Widely known public-domain algorithm (Tommy Ettinger / CC0) | Compatible with MIT & Apache-2.0 |
| `Exp 14` & `Exp 17` embedded model outputs | Generated via closed preview API (`Gemini Carbon (High)` / `Gemini Helium (Low)`) | **Human review recommended** (see Risk P1-1 below) |
| **License** | **MIT (`LICENSE`)** — confirmed by maintainer (`Copyright (c) 2026 zikroudeshh and DiscussingRoom Contributors`) | Confirmed compatible with `package.json` (`"private": true` retained to prevent accidental npm publish) |

---

## 5. Prioritized Risk Checklist

- **P0 (Resolved by Maintainer)**
  - **P0-1 (Resolved)**: Maintainer confirmed preview model aliases (`Antigravity`, `Gemini Carbon (High)`, `Gemini Helium (Low)`) and raw `logs/exp1..21*` files are retained verbatim as experimental evidence.
  - **P0-2 (Resolved)**: Maintainer confirmed **MIT License** (`LICENSE`), author identity `zikroudeshh <zikroudeshh@gmail.com>`, English-first `Blueprint.md` (with `Blueprint.zh-CN.md` preserved), and deletion of `Graph.jpg` (excluded from public orphan branch `release/v0.1.0`).
- **P1 (Important transparency / legal checks)**
  - **P1-1**: Check provider Terms of Service for publishing verbatim model-generated transcripts and patches embedded in `logs/exp14_real_llm_pilot.json` and `logs/exp17_engine_benchmark.json`.
  - **P1-2**: Consider adding multi-seed runs and Wilson score CIs to `src/generateReport.js` (tracked as Issue #4 in [GITHUB_ISSUE_DRAFTS.md](./GITHUB_ISSUE_DRAFTS.md)).
- **P2 (Quality / future hardening)**
  - **P2-1**: `src/engine/verifier.js` runs patched code in a temp directory with `node --test` (NOT a container/VM sandbox). Documented in `docs/LIMITATIONS.md`; do not run untrusted community patches without container isolation.
  - **P2-2**: Host clock shows `2026-12-23`/`2026-12-24` in JSON timestamps and `LICENSE` copyright year; harmless, documented in `docs/REPRODUCIBILITY.md`.
  - **P2-3**: Add a GitHub Actions CI workflow running `npm test`, `npm run bench:check`, and `npm run validate:result -- schemas/example_submission_exp17.json` after creating the remote repo.

---

## 6. First Public Release (`v0.1.0`) Recommendation

1. Create an **empty** public GitHub repository (do **not** initialize with README, `.gitignore`, or license — all three are already committed).
2. Link `origin` and push the clean orphan branch `release/v0.1.0` directly as remote `main` so deleted `Graph.jpg` never enters public Git history:
   ```powershell
   git remote add origin https://github.com/<your-username>/DiscussingRoom.git
   git push -u origin release/v0.1.0:main
   ```
3. Tag and push `v0.1.0-research-preview` with a release note clearly distinguishing **19 deterministic simulations** from **2 small-N live LLM benchmarks**.
4. Enable **Secret Scanning** in GitHub Security settings, consider adding GitHub Actions CI (`P2-3`), and optionally open Issues #1–#3 from [GITHUB_ISSUE_DRAFTS.md](./GITHUB_ISSUE_DRAFTS.md) for early contributors.
