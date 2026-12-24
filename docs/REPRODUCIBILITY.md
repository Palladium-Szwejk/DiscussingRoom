# Reproducibility Guide

Requires **Node.js >= 20** (tested on `v24.18.0`). Zero third-party packages are required — do not run `npm install`.

## Determinism Classes

- **Bit-Exact Deterministic**: Same seeded PRNG (`src/rng.js`, Mulberry32) produces identical metrics and outputs across machines and OSes.
- **Deterministic Metrics + Host Timing**: Accuracy, counts, FLOPs, and byte counts are deterministic for a fixed seed, while `wallMs` / `avgLatencyMs` vary with host CPU speed.
- **Live-LLM Re-Auditable Only**: Historical outputs were captured from live subagent calls (`Exp 14`, `Exp 17`). Re-running the recorder scripts re-verifies the verbatim archived candidate answers through `VerifierGate` live, without calling any LLM API.

## Experiment 1–21 Reproduction Matrix

| Exp | Command | Script | Primary Raw Log(s) | Class |
|---|---|---|---|---|
| 1–5 | `npm run exp:deep` | `src/runDeepExperiments.js` | `logs/exp1..5_*.jsonl` | Bit-Exact Deterministic |
| 6 | `npm run exp:rl-topo` | `src/rlTopology.js` | `logs/exp6_rl_topology_*.{jsonl,json}` | Bit-Exact Deterministic |
| 7 | `npm run exp:rl-neuron` | `src/rlNeurons.js` | `logs/exp7_rl_neurons_*.{jsonl,json}` | Bit-Exact Deterministic |
| 8 | `node src/rlDynamicRoom.js` | `src/rlDynamicRoom.js` | `logs/exp8_dynamic_rl_*.{jsonl,json}` | Bit-Exact Deterministic |
| 9 | `npm run exp:neuron-pretrain` | `src/rlNeuronsUnsup.js` | `logs/exp9_neuron_pretrain_grpo_*.{jsonl,json}` | Bit-Exact Deterministic |
| 10–11 | `npm run exp:scale` | `src/scalingExperiments.js` | `logs/exp10_scaling_law.jsonl`, `logs/exp11_small_vs_large.jsonl` | Bit-Exact Deterministic |
| 12–13 | `npm run exp:realism` | `src/realismExperiments.js` | `logs/exp12_local_bb_noise.jsonl`, `logs/exp13_iso_compute_byzantine.jsonl` | Bit-Exact Deterministic |
| 14 | `node src/recordExp14Pilot.js` | `src/recordExp14Pilot.js` | `logs/exp14_real_llm_pilot.json` | Live-LLM Re-Auditable Only |
| 15 | `npm run exp:nobb` | `src/noBlackboardExperiments.js` | `logs/exp15_bb_alternatives.jsonl` | Bit-Exact Deterministic |
| 16 | `npm run exp:mod-neurons` | `src/rlModularNeurons.js` | `logs/exp16_modular_neurons_*.{jsonl,json}` | Bit-Exact Deterministic |
| 17 | `npm run exp:engine-record` | `src/recordExp17Benchmark.js` | `logs/exp17_engine_benchmark.json` | Live-LLM Re-Auditable Only |
| 18 | `npm run exp:ablation` | `src/exp18AblationNeurons.js` | `logs/exp18_neuron_ablation*.{jsonl,json}` | Deterministic Metrics + Host Timing |
| 19 | `npm run exp:latent` | `src/exp19LatentMAS.js` | `logs/exp19_latent_mas*.{jsonl,json}` | Deterministic Metrics + Host Timing (~95s CPU) |
| 20 | `npm run exp:boundary` | `src/exp20CognitiveBoundary.js` | `logs/exp20_cognitive_boundary*.{jsonl,json}` | Deterministic Metrics + Host Timing (~13s CPU) |
| 21 | `npm run exp:evolve-proto` | `src/exp21ProtocolEvolution.js` | `logs/exp21_protocol_evolution_*.{jsonl,json}` | Deterministic Metrics + Host Timing (~3s CPU) |

> **Note on `npm run exp:all` (`src/runAllSuite.js`)**: Runs **Exp 1–13 and 15–16**, then regenerates both reports. It does **not** run `Exp 14`, `Exp 17` (archived live LLM runs), or `Exp 18–21` (run individually via the npm scripts above).

## Verification Checks

```bash
# Run all 34+ automated unit tests (determinism, invariants, gradient checks, report checks)
npm test

# Verify math uniqueness and isolated temp-dir code test suites (8/8 tasks)
npm run bench:check

# Rebuild reports strictly from existing logs/ without re-running experiments
npm run report
```

## Notes on Archived Logs

- **Total `logs/` size**: `15.74 MB` across 31 JSON/JSONL files (largest: `logs/exp4_capability_degradation.jsonl`, `2.22 MB`).
- **Timestamps in `Exp 19–21` summary JSONs**: Recorded as `2026-12-23T...Z` from the generating host's local clock. They do not affect metrics or reproducibility.
- **Re-running `benchmarks/` on your own LLMs**: `DiscussingRoomEngine` (`src/engine/orchestrator.js`) accepts any adapter implementing `async call({ role, tier, prompt }) -> { reply, wallClockMs }`. Please submit external runs using the v1.0 schema under `community_results/` instead of overwriting `logs/exp1..21*` (see [RESULT_EXCHANGE_SPEC.md](./RESULT_EXCHANGE_SPEC.md)).
