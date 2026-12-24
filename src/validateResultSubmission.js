/**
 * Zero-dependency validator and CLI for DiscussingRoom v1.0 Experiment Result
 * Submissions (`schemas/experiment_result.schema.json`).
 *
 * Usage:
 *   node src/validateResultSubmission.js <path-to-submission.json>
 */

import fs from 'node:fs';
import path from 'node:path';

const EPISTEMIC_TIERS = new Set([
  'simulation',
  'live_llm_pilot',
  'live_llm_benchmark',
  'real_latent_model',
]);

const TOKEN_METHODS = new Set([
  'none_simulation',
  'api_billing',
  'model_tokenizer',
  'char_estimate',
  'unavailable',
]);

const ID_RE = /^[a-z0-9][a-z0-9._-]{3,80}$/;
const EXP_RE = /^exp[0-9]{1,3}[a-z0-9_-]*$/;
const HEX_SHA256_RE = /^[0-9a-f]{64}$/;
const GIT_SHA_RE = /^[0-9a-f]{7,40}$/;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isNonEmptyStr(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isUnitFloat(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
}

function isNonNegInt(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function isIsoDateTime(v) {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v)) && v.includes('T');
}

/**
 * Compute Wilson score 95% confidence interval for binomial proportion k / n.
 * Does not collapse to zero width when k === 0 or k === n.
 */
export function wilsonCi95(correct, total, z = 1.959963984540054) {
  if (!Number.isInteger(total) || total <= 0) {
    throw new Error('total must be a positive integer');
  }
  const p = correct / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return {
    low: Number(Math.max(0, center - half).toFixed(4)),
    high: Number(Math.min(1, center + half).toFixed(4)),
  };
}

/**
 * Validate a submission object against the v1.0 Experiment Result Exchange Spec.
 * Returns `{ valid: boolean, errors: string[] }`.
 */
export function validateSubmission(doc) {
  const errors = [];
  if (!isObj(doc)) {
    return { valid: false, errors: ['Root value must be a JSON object'] };
  }

  const allowedRoot = new Set([
    'schemaVersion',
    'submissionId',
    'submittedAt',
    'experimentId',
    'epistemicTier',
    'environment',
    'models',
    'protocol',
    'benchmark',
    'metrics',
    'audit',
  ]);
  for (const k of Object.keys(doc)) {
    if (!allowedRoot.has(k)) errors.push(`Unexpected root field: ${k}`);
  }

  if (doc.schemaVersion !== '1.0.0') errors.push('schemaVersion must equal "1.0.0"');
  if (typeof doc.submissionId !== 'string' || !ID_RE.test(doc.submissionId)) {
    errors.push('submissionId must match ^[a-z0-9][a-z0-9._-]{3,80}$');
  }
  if (!isIsoDateTime(doc.submittedAt)) {
    errors.push('submittedAt must be a valid ISO-8601 date-time string');
  }
  if (typeof doc.experimentId !== 'string' || !EXP_RE.test(doc.experimentId)) {
    errors.push('experimentId must match ^exp[0-9]{1,3}[a-z0-9_-]*$');
  }
  if (!EPISTEMIC_TIERS.has(doc.epistemicTier)) {
    errors.push(`epistemicTier must be one of: ${[...EPISTEMIC_TIERS].join(', ')}`);
  }

  // environment
  if (!isObj(doc.environment)) {
    errors.push('environment must be an object');
  } else {
    const e = doc.environment;
    for (const req of ['os', 'cpu', 'runtime']) {
      if (!isNonEmptyStr(e[req])) errors.push(`environment.${req} must be a non-empty string`);
    }
    if (typeof e.gitCommitSha !== 'string' || !GIT_SHA_RE.test(e.gitCommitSha)) {
      errors.push('environment.gitCommitSha must be 7-40 lowercase hex chars');
    }
    if (typeof e.repoDirty !== 'boolean') {
      errors.push('environment.repoDirty must be a boolean');
    }
    if (e.vramGB !== undefined && e.vramGB !== null && (typeof e.vramGB !== 'number' || e.vramGB < 0)) {
      errors.push('environment.vramGB must be a non-negative number or null');
    }
  }

  // models
  if (!Array.isArray(doc.models)) {
    errors.push('models must be an array');
  } else {
    doc.models.forEach((m, i) => {
      if (!isObj(m)) {
        errors.push(`models[${i}] must be an object`);
        return;
      }
      for (const req of ['alias', 'provider', 'modelId']) {
        if (!isNonEmptyStr(m[req])) errors.push(`models[${i}].${req} must be a non-empty string`);
      }
      if (typeof m.openWeights !== 'boolean') {
        errors.push(`models[${i}].openWeights must be a boolean`);
      }
      if (
        m.parameterCount !== undefined &&
        m.parameterCount !== null &&
        (!Number.isInteger(m.parameterCount) || m.parameterCount < 1)
      ) {
        errors.push(`models[${i}].parameterCount must be a positive integer or null`);
      }
    });
  }

  // protocol
  if (!isObj(doc.protocol)) {
    errors.push('protocol must be an object');
  } else {
    if (!isNonEmptyStr(doc.protocol.id)) errors.push('protocol.id must be a non-empty string');
    if (!isNonEmptyStr(doc.protocol.description)) {
      errors.push('protocol.description must be a non-empty string');
    }
  }

  // benchmark
  if (!isObj(doc.benchmark)) {
    errors.push('benchmark must be an object');
  } else {
    const b = doc.benchmark;
    if (!isNonEmptyStr(b.suiteId)) errors.push('benchmark.suiteId must be a non-empty string');
    if (!Number.isInteger(b.taskCount) || b.taskCount < 1) {
      errors.push('benchmark.taskCount must be an integer >= 1');
    }
    if (!Array.isArray(b.seeds) || b.seeds.some((s) => !Number.isInteger(s))) {
      errors.push('benchmark.seeds must be an array of integers');
    }
    if (!isNonEmptyStr(b.splitIntegrityNote)) {
      errors.push('benchmark.splitIntegrityNote must be a non-empty string');
    }
  }

  // metrics
  if (!isObj(doc.metrics)) {
    errors.push('metrics must be an object');
  } else {
    const m = doc.metrics;
    if (!isUnitFloat(m.accuracy)) errors.push('metrics.accuracy must be in [0, 1]');
    if (!isObj(m.wilsonCi95) || !isUnitFloat(m.wilsonCi95.low) || !isUnitFloat(m.wilsonCi95.high)) {
      errors.push('metrics.wilsonCi95 must have numeric { low, high } in [0, 1]');
    } else if (m.wilsonCi95.low > m.wilsonCi95.high) {
      errors.push('metrics.wilsonCi95.low must be <= high');
    } else if (isUnitFloat(m.accuracy) && (m.accuracy < m.wilsonCi95.low - 1e-3 || m.accuracy > m.wilsonCi95.high + 1e-3)) {
      errors.push('metrics.accuracy must lie within metrics.wilsonCi95 [low, high]');
    }
    if (m.taskScores !== undefined) {
      if (!isObj(m.taskScores)) {
        errors.push('metrics.taskScores must be an object');
      } else {
        for (const [k, v] of Object.entries(m.taskScores)) {
          if (!isUnitFloat(v)) errors.push(`metrics.taskScores.${k} must be in [0, 1]`);
        }
      }
    }
    if (m.totalTokensIn !== null && !isNonNegInt(m.totalTokensIn)) {
      errors.push('metrics.totalTokensIn must be a non-negative integer or null');
    }
    if (m.totalTokensOut !== null && !isNonNegInt(m.totalTokensOut)) {
      errors.push('metrics.totalTokensOut must be a non-negative integer or null');
    }
    if (!TOKEN_METHODS.has(m.tokenCountingMethod)) {
      errors.push(`metrics.tokenCountingMethod must be one of: ${[...TOKEN_METHODS].join(', ')}`);
    }
    if (typeof m.wallClockMsTotal !== 'number' || !Number.isFinite(m.wallClockMsTotal) || m.wallClockMsTotal < 0) {
      errors.push('metrics.wallClockMsTotal must be a non-negative number');
    }
    if (!isNonNegInt(m.commBytesTotal)) {
      errors.push('metrics.commBytesTotal must be a non-negative integer');
    }
    if (m.escalationRate !== undefined && m.escalationRate !== null && !isUnitFloat(m.escalationRate)) {
      errors.push('metrics.escalationRate must be in [0, 1] or null');
    }
    if (m.estimatedCostUsd !== undefined && m.estimatedCostUsd !== null && (typeof m.estimatedCostUsd !== 'number' || m.estimatedCostUsd < 0)) {
      errors.push('metrics.estimatedCostUsd must be a non-negative number or null');
    }
  }

  // audit
  if (!isObj(doc.audit)) {
    errors.push('audit must be an object');
  } else {
    const a = doc.audit;
    if (!isNonEmptyStr(a.verifierCommand)) errors.push('audit.verifierCommand must be a non-empty string');
    if (!Number.isInteger(a.verifierExitCode)) errors.push('audit.verifierExitCode must be an integer');
    if (typeof a.rawTraceSha256 !== 'string' || !HEX_SHA256_RE.test(a.rawTraceSha256)) {
      errors.push('audit.rawTraceSha256 must be a 64-char lowercase hex SHA-256 string');
    }
    if (typeof a.reproducibleWithoutApiKeys !== 'boolean') {
      errors.push('audit.reproducibleWithoutApiKeys must be a boolean');
    }
    if (!Array.isArray(a.knownConfounds) || a.knownConfounds.length === 0 || a.knownConfounds.some((s) => typeof s !== 'string' || s.trim().length < 3)) {
      errors.push('audit.knownConfounds must be a non-empty array of descriptive strings');
    }
  }

  return { valid: errors.length === 0, errors };
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const target = process.argv[2];
  if (!target) {
    console.error('Usage: node src/validateResultSubmission.js <path-to-submission.json>');
    process.exit(1);
  }
  const full = path.resolve(target);
  const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
  const res = validateSubmission(parsed);
  if (res.valid) {
    console.log(`VALID: ${target} conforms to DiscussingRoom Result Exchange Spec v1.0.0`);
    process.exit(0);
  }
  console.error(`INVALID: ${target}`);
  for (const err of res.errors) console.error(`  - ${err}`);
  process.exit(1);
}
