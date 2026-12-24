/**
 * Priority queue for ready tasks (C2).
 * Higher `priority` runs first; ties break by smaller `seq` (earlier submitted),
 * then lexicographically smaller `id`.
 */

export class PriorityQueue {
  constructor() {
    this.items = [];
  }

  push(entry) {
    this.items.push({ ...entry });
    this._sort();
  }

  updatePriority(id, newPriority) {
    const found = this.items.find((x) => x.id === id);
    if (found) {
      found.priority = Number(newPriority);
    }
  }

  pop() {
    return this.items.length > 0 ? this.items.shift() : null;
  }

  has(id) {
    return this.items.some((x) => x.id === id);
  }

  get size() {
    return this.items.length;
  }

  _sort() {
    this.items.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.seq !== b.seq) return b.seq - a.seq;
      return a.id.localeCompare(b.id);
    });
  }
}
