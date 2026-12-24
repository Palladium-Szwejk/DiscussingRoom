/**
 * Monotonic virtual clock helper for TTL expiration (C4).
 */
export class VirtualClock {
  constructor(startMs = 0) {
    this.nowMs = Number(startMs);
  }

  now() {
    return this.nowMs;
  }

  advance(deltaMs) {
    if (deltaMs < 0) throw new Error('Cannot move clock backwards');
    this.nowMs += Number(deltaMs);
    return this.nowMs;
  }
}
