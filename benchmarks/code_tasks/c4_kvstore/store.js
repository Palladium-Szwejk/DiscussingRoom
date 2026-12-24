/**
 * In-memory versioned KV store with TTL and WAL backing (C4).
 */
import { WriteAheadLog } from './wal.js';

export class KvStore {
  constructor(clock, wal = new WriteAheadLog()) {
    this.clock = clock;
    this.wal = wal;
    this.data = new Map();
    this.seq = 0;
  }

  _isExpired(entry) {
    return entry.expiresAt !== null && this.clock.now() > entry.expiresAt;
  }

  _purgeExpired(key) {
    const entry = this.data.get(key);
    if (entry && this._isExpired(entry)) {
      this.data.delete(key);
      return true;
    }
    return false;
  }

  get(key) {
    if (this._purgeExpired(key)) return undefined;
    const entry = this.data.get(key);
    if (!entry) return undefined;
    return entry.value === undefined ? undefined : structuredClone(entry.value);
  }

  has(key) {
    if (this._purgeExpired(key)) return false;
    return this.data.has(key);
  }

  getVersion(key) {
    if (this._purgeExpired(key)) return 0;
    const entry = this.data.get(key);
    return entry ? entry.version : 0;
  }

  getEntryRaw(key) {
    if (this._purgeExpired(key)) return null;
    return this.data.get(key) || null;
  }

  set(key, value, ttlMs = null) {
    this.seq += 1;
    const expiresAt = ttlMs === null || ttlMs === undefined ? null : this.clock.now() + Number(ttlMs);
    const cloned = value === undefined ? undefined : structuredClone(value);
    const entry = { value: cloned, expiresAt, version: this.seq };
    this.data.set(key, entry);
    this.wal.append({ op: 'SET', key, value: cloned, expiresAt, version: this.seq });
    return entry.version;
  }

  delete(key) {
    const existed = this.has(key);
    if (!existed) return false;
    this.seq += 1;
    this.data.delete(key);
    this.wal.append({ op: 'DELETE', key, version: this.seq });
    return true;
  }

  compareAndSwap(key, expectedValue, nextValue, ttlMs = undefined) {
    const current = this.get(key);
    const matches = current === expectedValue;
    if (!matches) return { ok: false, version: this.getVersion(key) };

    const existing = this.data.get(key);
    const nextExpiresAt =
      ttlMs === undefined
        ? (existing ? existing.expiresAt : null)
        : ttlMs === null
          ? null
          : this.clock.now() + Number(ttlMs);
    const cloned = nextValue === undefined ? undefined : structuredClone(nextValue);
    this.data.set(key, {
      value: cloned,
      expiresAt: nextExpiresAt,
      version: existing ? existing.version : 0,
    });
    return { ok: true, version: existing ? existing.version : 0 };
  }

  keys() {
    return Array.from(this.data.keys());
  }

  size() {
    return this.data.size;
  }

  recoverFromWal() {
    this.data.clear();
    this.wal.replay(this.data);
  }
}
