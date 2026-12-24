/**
 * Write-ahead log supporting append and replay (C4).
 */
export class WriteAheadLog {
  constructor() {
    this.entries = [];
  }

  append(record) {
    this.entries.push({
      op: record.op,
      key: record.key,
      value: record.value === undefined ? undefined : structuredClone(record.value),
      expiresAt: record.expiresAt ?? null,
      version: record.version,
    });
  }

  snapshot() {
    return this.entries.map((e) => ({
      ...e,
      value: e.value === undefined ? undefined : structuredClone(e.value),
    }));
  }

  replay(targetMap) {
    for (const entry of this.entries) {
      if (entry.op === 'SET') {
        targetMap.set(entry.key, {
          value: entry.value === undefined ? undefined : structuredClone(entry.value),
          expiresAt: entry.expiresAt ?? null,
          version: entry.version,
        });
      }
      // Note: tombstone cleanup is handled lazily by callers.
    }
  }
}
