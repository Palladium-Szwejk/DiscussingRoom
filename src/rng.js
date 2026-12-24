/**
 * Deterministic seeded PRNG (Mulberry32) with small utility helpers.
 * Browser- and Node-compatible (no Node built-ins).
 */
export function createRng(seed = 42) {
  let state = (Number(seed) >>> 0) || 1;

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function chance(prob) {
    if (prob <= 0) return false;
    if (prob >= 1) return true;
    return next() < prob;
  }

  function int(min, maxInclusive) {
    if (maxInclusive <= min) return min;
    return min + Math.floor(next() * (maxInclusive - min + 1));
  }

  function pick(items) {
    if (!items || items.length === 0) return undefined;
    return items[Math.floor(next() * items.length)];
  }

  function weightedPick(items, weightFn) {
    if (!items || items.length === 0) return undefined;
    let total = 0;
    const weights = new Array(items.length);
    for (let i = 0; i < items.length; i += 1) {
      const w = Math.max(0, Number(weightFn(items[i], i)) || 0);
      weights[i] = w;
      total += w;
    }
    if (total <= 0) return undefined;
    let r = next() * total;
    for (let i = 0; i < items.length; i += 1) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  function shuffle(items) {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  return { next, chance, int, pick, weightedPick, shuffle };
}
