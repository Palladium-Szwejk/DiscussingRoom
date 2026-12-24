# Experiment Result Exchange Specification (`v1.0.0`)

To allow external contributors to run DiscussingRoom experiments on their own hardware, GPUs, and models — and submit **auditable, comparable results** without overwriting historical baselines — every community submission must conform to [schemas/experiment_result.schema.json](../schemas/experiment_result.schema.json).

---

## 1. Directory Convention

Never modify files under `logs/exp1..21*`. Place new external submissions under:

```text
community_results/
  <experimentId>/
    <submissionId>.json
```

Example: `community_results/exp17/qwen2.5-7b-ollama-2026-12-30.json`.

Keep large raw traces (multi-MB transcripts, KV-cache dumps) outside Git and link them via `audit.rawTraceUri` with a mandatory `audit.rawTraceSha256` digest so anyone can verify the trace was not altered post-hoc.

---

## 2. Required Scientific Safeguards

1. **Wilson Score 95% CI (`metrics.wilsonCi95`)**: Do **not** submit Wald normal-approximation intervals (`1.96 * sqrt(p(1-p)/n)`), which collapse to `±0` at `p = 0` or `p = 1`. Use the helper `wilsonCi95(correct, total)` exported by `src/validateResultSubmission.js`.
2. **Honest Token Counting (`metrics.tokenCountingMethod`)**: Explicitly declare whether tokens came from `api_billing`, `model_tokenizer`, `char_estimate`, `none_simulation`, or `unavailable`.
3. **Commit & Dirty-Tree Provenance (`environment.gitCommitSha`, `repoDirty`)**: Pin the exact Git commit tested.
4. **Trace Integrity (`audit.rawTraceSha256`)**: 64-character lowercase hex SHA-256 of the raw trace/log file audited by `verifierCommand`.
5. **Mandatory Confound Disclosure (`audit.knownConfounds`)**: Must contain at least one concrete limitation or confound string (e.g., `"Single seed"`, `"Prompt omitted source files in R2"`, `"Char-estimated tokens"`).

---

## 3. Validation Workflow

Zero dependencies required:

```bash
npm run validate:result -- schemas/example_submission_exp17.json
npm run validate:result -- community_results/<experimentId>/<submissionId>.json
```

Exit code `0` means valid; exit code `1` prints every failing field rule.

---

## 4. Worked Example

See [schemas/example_submission_exp17.json](../schemas/example_submission_exp17.json), which faithfully encodes the historical `Exp 17` `P4_discussing_room_engine` run from `logs/exp17_engine_benchmark.json` — including its exact SHA-256 digest, Wilson 95% CI (`[0.6756, 1.0000]` for `8/8`), `char_estimate` token accounting, and all known confounds.
