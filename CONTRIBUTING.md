# Contributing to DiscussingRoom

Thank you for helping turn DiscussingRoom from an exploratory single-machine lab into an independently reproducible research platform.

## Contribution Tracks

1. **External Reproductions** — Run `benchmarks/` or replications of Exp 17–21 on open-weight models (`Ollama`, `vLLM`, `PyTorch`) and submit validated JSON summaries under `community_results/`.
2. **Harder Benchmarks** — Add multi-file engineering tasks (`20+` files) or harder exact-verifier math/optimization tasks that break the `100%` strong-solo ceiling observed in Exp 17.
3. **Statistical Hardening** — Multi-seed sweeps, Wilson score CIs, paired significance tests (e.g., McNemar), and ablations that try to *falsify* existing findings.
4. **Engine Adapters** — Pluggable adapters for `src/engine/orchestrator.js` (e.g., OpenAI-compatible endpoints) keeping `src/` core browser modules free of `node:*` built-ins.
5. **Documentation & Visualization** — Clear diagrams, translations, and interactive UI improvements in `public/`.

## Non-Negotiable Scientific Rules

1. **Never overwrite historical baselines.** Do not edit or delete `Blueprint.zh-CN.md` or existing `logs/exp1..21*` files. Submit new external runs to `community_results/<experimentId>/<submissionId>.json`.
2. **Report failures and negative results.** If a multi-agent protocol loses to a single strong model or collapses during RL, submit it! Negative results are as valuable as positive ones.
3. **Disclose token counting, pricing, and confounds.** Follow [docs/RESULT_EXCHANGE_SPEC.md](./docs/RESULT_EXCHANGE_SPEC.md) and validate before opening a PR:
   ```bash
   npm run validate:result -- community_results/<experimentId>/<submissionId>.json
   ```
4. **Keep zero-dependency core clean.** Avoid adding npm dependencies to core simulation/engine modules; if an external Python/PyTorch replication is added (e.g., `replications/latentmas_hf/`), keep it isolated with its own `requirements.txt`.
5. **No secrets or PII.** Never commit API keys, `.env` files, personal paths, or private account identifiers.

## Pull Request Checklist

- [ ] `node --check` passes on all modified `.js` files.
- [ ] `npm test` passes.
- [ ] `npm run bench:check` passes (if touching `benchmarks/` or `src/engine/verifier.js`).
- [ ] New result JSONs pass `npm run validate:result -- <file>`.
- [ ] Limitations and confounds are stated plainly without overclaiming.
