/**
 * Retry-aware DAG Task Scheduler (C2).
 */

import { buildGraph, detectCycle } from './graph.js';
import { PriorityQueue } from './queue.js';

export class DagScheduler {
  constructor(tasks) {
    this.graph = buildGraph(tasks);
    if (detectCycle(this.graph)) {
      throw new Error('Cycle detected in task DAG');
    }
    this.queue = new PriorityQueue();
    this.states = new Map(); // id -> 'pending' | 'ready' | 'running' | 'done' | 'failed' | 'blocked'
    this.attempts = new Map();
    this.remainingDeps = new Map();
    this.runLog = [];

    for (const [id, task] of this.graph.byId.entries()) {
      this.states.set(id, 'pending');
      this.attempts.set(id, 0);
      this.remainingDeps.set(id, task.deps.length);
      if (task.deps.length === 0) {
        this.states.set(id, 'ready');
        this.queue.push({ id, priority: task.priority, seq: task.seq });
      }
    }
  }

  boostPriority(id, newPriority) {
    const task = this.graph.byId.get(id);
    if (!task) throw new Error(`Unknown task: ${id}`);
    task.priority = Number(newPriority);
    this.queue.updatePriority(id, newPriority);
  }

  next() {
    const item = this.queue.pop();
    if (!item) return null;
    this.states.set(item.id, 'running');
    const attempt = this.attempts.get(item.id) + 1;
    this.attempts.set(item.id, attempt);
    this.runLog.push({ id: item.id, attempt });
    return { id: item.id, attempt };
  }

  complete(id) {
    if (this.states.get(id) !== 'running') {
      throw new Error(`Task ${id} is not running`);
    }
    this.states.set(id, 'done');

    for (const depId of this.graph.dependents.get(id) || []) {
      const rem = this.remainingDeps.get(depId) - 1;
      this.remainingDeps.set(depId, rem);
      if (rem <= 1) {
        const task = this.graph.byId.get(depId);
        this.states.set(depId, 'ready');
        this.queue.push({ id: depId, priority: task.priority, seq: task.seq });
      }
    }
  }

  fail(id) {
    if (this.states.get(id) !== 'running') {
      throw new Error(`Task ${id} is not running`);
    }
    const task = this.graph.byId.get(id);
    const used = this.attempts.get(id);

    this._blockDependents(id);

    if (used <= task.maxRetries) {
      this.states.set(id, 'ready');
      this.queue.push({ id, priority: task.priority, seq: task.seq });
    } else {
      this.states.set(id, 'failed');
    }
  }

  _blockDependents(rootId) {
    const q = [...(this.graph.dependents.get(rootId) || [])];
    while (q.length > 0) {
      const u = q.shift();
      if (this.states.get(u) === 'blocked') continue;
      this.states.set(u, 'blocked');
      for (const v of this.graph.dependents.get(u) || []) {
        q.push(v);
      }
    }
  }

  getState(id) {
    return this.states.get(id);
  }
}
