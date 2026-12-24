---
name: New Benchmark Task / Ablation Proposal
about: Propose a harder task (breaking the 8/8 solo ceiling) or a new mechanism ablation
title: "[Benchmark] <short task or ablation name>"
labels: benchmark, help wanted
---

## What Capability / Failure Mode Does This Test?
- Describe the gap (e.g., cross-file invariant coupling, Byzantine misinformation, reward hacking, latent drift).

## Proposed Design
- **Track**: Math / Multi-file Code (`20+` files) / RL Simulation / Live-LLM Ablation
- **Verifier**: How is pass/fail checked automatically without human subjectivity?
- **Baseline expectations**: Why might a single strong model or naive swarm fail?

## Acceptance Criteria
- [ ] Zero spoilers in prompts/source comments
- [ ] Automated isolated verifier (starter code fails, reference patch passes)
- [ ] MIT-compatible original code/task
