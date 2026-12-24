# Community Reproduction & Falsification Scoreboard

Welcome! External reproductions — **especially negative results, failure cases, and falsifications** — receive equal credit on this scoreboard.

Every entry must conform to [`schemas/experiment_result.schema.json`](../schemas/experiment_result.schema.json) (`v1.0.0`) and pass `npm run validate:community`.

---

## Exp 17 — Dual-Track Multi-Agent Engine (`M1–M4` + `C1–C4`)

| Protocol | Weak / Strong Model | Provider | Accuracy (Wilson 95% CI) | Wall-Clock | Tokens (Method) | Escalation | Artifact |
|---|---|---|---|---:|---:|---:|---|
| `P1` `[Archive]` | `—` / `Gemini Carbon (High)` | `antigravity-preview` | **8/8** (`100.0%`, CI `[0.6756, 1.0]`) | `1,585.0s` | `13,057` (`char_estimate`) | `0%` | [exp17 log](../logs/exp17_engine_benchmark.json) |
| `P3` `[Archive]` | `Gemini Helium (Low)` / `—` | `antigravity-preview` | **4/8** (`50.0%`, CI `[0.2152, 0.7848]`) | `434.0s` | `20,325` (`char_estimate`) | `0%` | [exp17 log](../logs/exp17_engine_benchmark.json) |
| `P4` `[Archive]` | `Gemini Helium (Low)` / `Gemini Carbon (High)` | `antigravity-preview` | **8/8** (`100.0%`, CI `[0.6756, 1.0]`) | `744.0s` | `19,889` (`char_estimate`) | `25%` | [example json](../schemas/example_submission_exp17.json) |

### Wanted First External Replications

- [ ] **Local Ollama pair** (e.g., `qwen3:4b` / `qwen3:32b` or `gemma3:4b` / `gemma3:27b`) — **exact API tokens!**
- [ ] **Llama 3.2 3B + Llama 3.3 70B** (`vLLM` or hosted OpenAI-compatible endpoint)
- [ ] **DeepSeek / Qwen / Claude / GPT** API comparison (with real billing USD cost!)
- [ ] **Negative / Falsification Run** — any pair where `P4` fails to rescue `P3` or loses to `P1` on cost/latency
- [ ] **Harder `20+`-file repo tasks** breaking the `8/8` solo ceiling (see Issue #2)

---

## Exp 19 (`LatentMAS` Iso-FLOP) & Exp 21 (Protocol Evolution) Archive

| Exp | Tier | Setting | Key Recorded Metric | Open Replication Target |
|---|---|---|---|---|
| `Exp 19` `[Archive]` | `[Sim]` | 8,640-param pure-JS Transformer | Shared ctx iso-FLOP `B=80.8%` vs `D=82.4%` (`n.s.`); sharded `D=75.6%` vs `C=44.0%`; hetero collapse `12.4%` | `4B–8B` PyTorch/vLLM `B vs D` & cross-model adapters (Issues #3, #7) |
| `Exp 21` `[Archive]` | `[Sim]` | Frozen 6D→8D AEs + Dr.GRPO | `92.8%` acc, `8.41 B` avg payload (`-73.7%` vs `B3`), `R4_hard` `31.8% → 77.3%` | Live open-weight Dr.GRPO `ProtocolController` (Issue #8) |

---

## Submit Your Run in 3 Steps

### 1. Run the 1-command benchmark (Ollama / vLLM / OpenAI-compatible API)

```bash
# Check offline first (zero network / zero API key)
npm run reproduce:exp17 -- --dry-run --tasks=M1,C4 --protocols=P1,P3,P4

# Run on local Ollama (auto-saves sanitized trace + SHA-256 + validated v1.0 JSON)
npm run reproduce:exp17 -- --weak=qwen3:4b --strong=qwen3:32b --provider=ollama --protocols=P1,P3,P4
```

### 2. Validate locally (checks schema, SHA-256 format, and Wilson CI bounds)

```bash
npm run validate:community
```

### 3. Open a Pull Request

1. Commit your generated JSON(s) under `community_results/exp17/` (do **not** commit API keys or `.env` files).
2. Paste the ready-to-paste scoreboard row(s) printed by the runner into the table above.
3. Disclose exact model quantization, temperature, token counting method, and any confounds.

> **Never overwrite `logs/`**. Historical baselines remain immutable; all community entries live under `community_results/`.
