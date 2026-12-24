/**
 * Optimistic transaction manager for KvStore (C4).
 */
export class Transaction {
  constructor(store) {
    this.store = store;
    this.readVersions = new Map();
    this.staged = new Map(); // key -> { op: 'SET'|'DELETE', value, ttlMs }
    this.snapshot = new Map();
    for (const [k, entry] of store.data.entries()) {
      this.snapshot.set(k, entry);
    }
    this.closed = false;
  }

  _ensureOpen() {
    if (this.closed) throw new Error('Transaction already closed');
  }

  get(key) {
    this._ensureOpen();
    if (this.staged.has(key)) {
      const s = this.staged.get(key);
      return s.op === 'DELETE' ? undefined : s.value;
    }
    if (!this.readVersions.has(key)) {
      this.readVersions.set(key, this.store.getVersion(key));
    }
    return this.store.get(key);
  }

  set(key, value, ttlMs = null) {
    this._ensureOpen();
    if (!this.readVersions.has(key)) {
      this.readVersions.set(key, this.store.getVersion(key));
    }
    this.staged.set(key, { op: 'SET', value, ttlMs });
  }

  delete(key) {
    this._ensureOpen();
    if (!this.readVersions.has(key)) {
      this.readVersions.set(key, this.store.getVersion(key));
    }
    this.staged.set(key, { op: 'DELETE' });
  }

  rollback() {
    this._ensureOpen();
    this.store.data = new Map();
    for (const [k, entry] of this.snapshot.entries()) {
      this.store.data.set(k, entry);
    }
    this.staged.clear();
    this.closed = true;
  }

  commit() {
    this._ensureOpen();
    for (const [key, change] of this.staged.entries()) {
      if (change.op === 'SET') {
        this.store.set(key, change.value, change.ttlMs);
      } else if (change.op === 'DELETE') {
        this.store.delete(key);
      }
    }
    this.closed = true;
    return true;
  }
}
