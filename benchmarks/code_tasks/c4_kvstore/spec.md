# Versioned TTL KV Store with WAL & Optimistic Transactions (C4)

## Public Contract
- `VirtualClock`: `now()`, `advance(deltaMs)`.
- `KvStore(clock, wal)`:
  - `set(key, value, ttlMs = null)`: stores deep-cloned value, sets expiration at `clock.now() + ttlMs` (when `ttlMs !== null`), increments monotonic `seq` version, appends to WAL, returns version.
  - `get(key)` / `has(key)` / `getVersion(key)`: an entry is **expired immediately when `clock.now() >= entry.expiresAt`** (inclusive). Expired entries must be purged and treated as absent (version `0`).
  - `delete(key)`: removes live key, bumps `seq`, appends `DELETE` tombstone to WAL.
  - `compareAndSwap(key, expectedValue, nextValue, ttlMs = undefined)`:
    - Missing/expired keys must NOT match `expectedValue === undefined` unless using the explicit missing sentinel? Wait: contract is strict **key existence**: if the key is absent/expired, `compareAndSwap` MUST return `{ ok: false, version: 0 }` (never treat missing key as `undefined` match!). If the key exists and stored value equals `expectedValue` (strict `===` or deep-equal via `Object.is` for primitives), update value (deep-cloned), preserve existing `expiresAt` when `ttlMs === undefined` (or update/clear TTL when number/`null` is given), **increment `store.seq` and assign the new version**, append `SET` to WAL, and return `{ ok: true, version: newVersion }`.
  - `keys()` / `size()`: MUST purge expired entries first so only live keys are returned/counted.
  - `recoverFromWal()`: clears in-memory map, replays WAL entries in order (including `DELETE` tombstones so deleted keys stay deleted!), restores `store.seq` to the max replayed version, and discards entries already expired at `clock.now()`.
- `Transaction(store)`:
  - Tracks version of every key read or staged at first access.
  - Snapshots live entries defensively (deep-cloned) so mutating objects inside a transaction or externally never corrupts committed state or rollback state.
  - `rollback()`: restores only the transaction's isolated rollback safely (without leaking mutated references) and marks transaction closed.
  - `commit()`: performs **optimistic concurrency control** atomically BEFORE mutating store or WAL! If ANY key in `readVersions` or `staged` has a current live version (`store.getVersion(key)`) that differs from the version recorded when the transaction first accessed it, throw an Error containing `'Conflict'` and leave store + WAL completely untouched (mark transaction closed). Otherwise apply all staged `SET`/`DELETE` mutations and append to WAL in order.

## Recent User Symptom Reports
1. Keys scheduled to expire at tick 100 are still readable at tick 100, and `keys()` / `size()` keep reporting expired keys.
2. After calling `recoverFromWal()`, previously deleted keys mysteriously reappear.
3. `compareAndSwap('missing', undefined, 'x')` succeeds when it should fail, and successful CAS calls do not advance version numbers or appear in WAL recovery.
4. Mutating an object obtained via `tx.get()` and calling `tx.rollback()` leaks the mutation into the live store.
5. Concurrent writers silently overwrite each other's updates during `tx.commit()` instead of raising a conflict error before applying any staged writes.
