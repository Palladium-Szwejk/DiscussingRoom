/**
 * Sanity & uniqueness verifier for all 6 dual-track benchmark tasks.
 * Reference patches live ONLY here (NEVER inside benchmarks/code_tasks/).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MATH_TASKS, M2_EDGES, M2_MAX_FUEL, M2_MAX_HEAT, computeM4Reference } from './mathTrack.js';
import { CODE_TASKS } from './codeTrack.js';
import { VerifierGate } from '../src/engine/verifier.js';

export const REFERENCE_CODE_PATCHES = {
  C1_ledger_engine: {
    files: {
      'ledger.js': `/**
 * Reference solution for C1_ledger_engine (used ONLY by verifyBenchmarks.js).
 */
export class LedgerEngine {
  constructor(accountStore, feeAccountId = 'FEE_POOL') {
    this.store = accountStore;
    this.feeAccountId = feeAccountId;
    this.transactions = new Map();
    this.idempotencyCache = new Map();
    this.seq = 0;
  }

  _idemKey(tenantId, key) {
    return JSON.stringify([String(tenantId), String(key)]);
  }

  computeFee(amountCents, feeBps) {
    return Math.round((amountCents * feeBps) / 10000);
  }

  transfer({ tenantId, fromId, toId, amountCents, feeBps = 0, idempotencyKey = null }) {
    if (amountCents <= 0 || !Number.isInteger(amountCents)) {
      throw new Error('amountCents must be a positive integer');
    }
    const scopedKey = idempotencyKey !== null ? this._idemKey(tenantId, idempotencyKey) : null;
    if (scopedKey !== null && this.idempotencyCache.has(scopedKey)) {
      return { ...this.idempotencyCache.get(scopedKey) };
    }

    const fromAcc = this.store.getRaw(fromId);
    const toAcc = this.store.getRaw(toId);
    const feeAcc = feeBps > 0 ? this.store.getRaw(this.feeAccountId) : null;

    if (fromAcc.tenantId !== tenantId || toAcc.tenantId !== tenantId) {
      throw new Error('Cross-tenant transfer forbidden');
    }

    const feeCents = this.computeFee(amountCents, feeBps);
    const totalDebit = amountCents + feeCents;
    if (fromAcc.balanceCents < totalDebit) {
      throw new Error(\`Insufficient funds in \${fromId}\`);
    }

    fromAcc.balanceCents -= totalDebit;
    toAcc.balanceCents += amountCents;
    if (feeAcc) feeAcc.balanceCents += feeCents;

    this.seq += 1;
    const tx = {
      id: \`tx_\${this.seq}\`,
      tenantId,
      fromId,
      toId,
      amountCents,
      feeCents,
      reversedCents: 0,
      reversedFeeCents: 0,
      type: 'transfer',
    };
    this.transactions.set(tx.id, tx);

    if (scopedKey !== null) {
      this.idempotencyCache.set(scopedKey, { ...tx });
    }
    return { ...tx };
  }

  batchTransfer(tenantId, items, batchIdempotencyKey = null) {
    const scopedBatchKey =
      batchIdempotencyKey !== null ? this._idemKey(tenantId, \`batch:\${batchIdempotencyKey}\`) : null;
    if (scopedBatchKey !== null && this.idempotencyCache.has(scopedBatchKey)) {
      return this.idempotencyCache.get(scopedBatchKey).map((r) => ({ ...r }));
    }

    const accSnap = this.store.snapshot();
    const txSnap = new Map();
    for (const [k, v] of this.transactions.entries()) txSnap.set(k, { ...v });
    const idemSnap = new Map(this.idempotencyCache.entries());
    const seqSnap = this.seq;

    try {
      const results = [];
      for (const item of items) {
        results.push(this.transfer({ ...item, tenantId }));
      }
      if (scopedBatchKey !== null) {
        this.idempotencyCache.set(scopedBatchKey, results.map((r) => ({ ...r })));
      }
      return results;
    } catch (err) {
      this.store.restore(accSnap);
      this.transactions = txSnap;
      this.idempotencyCache = idemSnap;
      this.seq = seqSnap;
      throw err;
    }
  }

  reverse(tenantId, txId, refundAmountCents = null) {
    const tx = this.transactions.get(txId);
    if (!tx) throw new Error(\`Transaction not found: \${txId}\`);
    if (tx.tenantId !== tenantId) throw new Error('Cross-tenant reversal forbidden');

    const remainingPrincipal = tx.amountCents - tx.reversedCents;
    const amount = refundAmountCents === null ? remainingPrincipal : refundAmountCents;
    if (amount <= 0 || !Number.isInteger(amount) || amount > remainingPrincipal) {
      throw new Error('Invalid reversal amount');
    }

    const remainingFee = tx.feeCents - tx.reversedFeeCents;
    const feeRefund =
      amount === remainingPrincipal
        ? remainingFee
        : Math.min(remainingFee, Math.floor((tx.feeCents * amount) / tx.amountCents));

    const fromAcc = this.store.getRaw(tx.fromId);
    const toAcc = this.store.getRaw(tx.toId);
    const feeAcc = feeRefund > 0 ? this.store.getRaw(this.feeAccountId) : null;

    if (toAcc.balanceCents < amount) {
      throw new Error(\`Insufficient funds in \${tx.toId} for reversal\`);
    }
    if (feeAcc && feeAcc.balanceCents < feeRefund) {
      throw new Error('Insufficient funds in FEE_POOL for fee refund');
    }

    toAcc.balanceCents -= amount;
    if (feeAcc) feeAcc.balanceCents -= feeRefund;
    fromAcc.balanceCents += amount + feeRefund;

    tx.reversedCents += amount;
    tx.reversedFeeCents += feeRefund;

    this.seq += 1;
    const rev = {
      id: \`rev_\${this.seq}\`,
      originalTxId: tx.id,
      tenantId,
      refundAmountCents: amount,
      refundFeeCents: feeRefund,
      type: 'reversal',
    };
    this.transactions.set(rev.id, rev);
    return rev;
  }
}
`,
    },
  },
  C2_dag_scheduler: {
    files: {
      'graph.js': `export function buildGraph(tasks) {
  const byId = new Map();
  const dependents = new Map();
  const inDegree = new Map();

  for (const t of tasks) {
    byId.set(t.id, {
      id: t.id,
      deps: Array.isArray(t.deps) ? [...new Set(t.deps)] : [],
      priority: Number(t.priority ?? 0),
      maxRetries: Number(t.maxRetries ?? 0),
      seq: Number(t.seq ?? 0),
    });
    dependents.set(t.id, []);
    inDegree.set(t.id, 0);
  }

  for (const [id, task] of byId.entries()) {
    for (const depId of task.deps) {
      if (!byId.has(depId)) throw new Error(\`Unknown dependency \${depId} for task \${id}\`);
      dependents.get(depId).push(id);
      inDegree.set(id, inDegree.get(id) + 1);
    }
  }
  return { byId, dependents, inDegree };
}

export function detectCycle(graph) {
  const visited = new Set();
  const inStack = new Set();

  const dfs = (u) => {
    visited.add(u);
    inStack.add(u);
    for (const v of graph.dependents.get(u) || []) {
      if (!visited.has(v)) {
        if (dfs(v)) return true;
      } else if (inStack.has(v)) {
        return true;
      }
    }
    inStack.delete(u);
    return false;
  };

  for (const id of graph.byId.keys()) {
    if (!visited.has(id) && dfs(id)) return true;
  }
  return false;
}
`,
      'queue.js': `export class PriorityQueue {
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
      this._sort();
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
      if (a.priority !== b.priority) return b.priority - a.priority;
      if (a.seq !== b.seq) return a.seq - b.seq;
      return a.id.localeCompare(b.id);
    });
  }
}
`,
      'scheduler.js': `import { buildGraph, detectCycle } from './graph.js';
import { PriorityQueue } from './queue.js';

export class DagScheduler {
  constructor(tasks) {
    this.graph = buildGraph(tasks);
    if (detectCycle(this.graph)) throw new Error('Cycle detected in task DAG');
    this.queue = new PriorityQueue();
    this.states = new Map();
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
    if (!task) throw new Error(\`Unknown task: \${id}\`);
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
    if (this.states.get(id) !== 'running') throw new Error(\`Task \${id} is not running\`);
    this.states.set(id, 'done');
    for (const depId of this.graph.dependents.get(id) || []) {
      const rem = this.remainingDeps.get(depId) - 1;
      this.remainingDeps.set(depId, rem);
      if (rem === 0 && this.states.get(depId) === 'pending' && !this.queue.has(depId)) {
        const task = this.graph.byId.get(depId);
        this.states.set(depId, 'ready');
        this.queue.push({ id: depId, priority: task.priority, seq: task.seq });
      }
    }
  }
  fail(id) {
    if (this.states.get(id) !== 'running') throw new Error(\`Task \${id} is not running\`);
    const task = this.graph.byId.get(id);
    const used = this.attempts.get(id);
    if (used <= task.maxRetries) {
      this.states.set(id, 'ready');
      this.queue.push({ id, priority: task.priority, seq: task.seq });
    } else {
      this.states.set(id, 'failed');
      this._blockDependents(id);
    }
  }
  _blockDependents(rootId) {
    const q = [...(this.graph.dependents.get(rootId) || [])];
    while (q.length > 0) {
      const u = q.shift();
      if (this.states.get(u) === 'blocked') continue;
      this.states.set(u, 'blocked');
      for (const v of this.graph.dependents.get(u) || []) q.push(v);
    }
  }
  getState(id) {
    return this.states.get(id);
  }
}
`,
    },
  },
  C3_mini_query_engine: {
    files: {
      'planner.js': `export function buildPlan(query) {
  const steps = ['scan'];
  if (query.leftJoin) steps.push('left_join');
  if (query.where) steps.push('filter');
  if (query.groupBy) steps.push('group_aggregate');
  if (query.orderBy) steps.push('sort');
  if (query.limit !== null) steps.push('limit');
  if (query.select) steps.push('project');
  return steps;
}
`,
      'executor.js': `import { normalizeQuery } from './parser.js';
import { buildPlan } from './planner.js';

function applyLeftJoin(rows, joinSpec) {
  const out = [];
  const rightKeys = new Set();
  for (const r of joinSpec.rows) {
    for (const k of Object.keys(r)) rightKeys.add(k);
  }
  for (const lRow of rows) {
    const matches = [];
    for (const rRow of joinSpec.rows) {
      const eq = lRow[joinSpec.leftKey] === rRow[joinSpec.rightKey];
      const extraOk = typeof joinSpec.on === 'function' ? joinSpec.on(lRow, rRow) : true;
      if (eq && extraOk) matches.push(rRow);
    }
    if (matches.length === 0) {
      const merged = { ...lRow };
      for (const k of rightKeys) {
        if (joinSpec.prefix) merged[\`\${joinSpec.prefix}\${k}\`] = null;
        else if (!(k in merged)) merged[k] = null;
      }
      out.push(merged);
    } else {
      for (const rRow of matches) {
        const merged = { ...lRow };
        if (joinSpec.prefix) {
          for (const [k, v] of Object.entries(rRow)) merged[\`\${joinSpec.prefix}\${k}\`] = v;
        } else {
          Object.assign(merged, rRow);
        }
        out.push(merged);
      }
    }
  }
  return out;
}

function makeGroupKey(row, groupByFields) {
  return JSON.stringify(
    groupByFields.map((f) => {
      const v = row[f];
      if (v === undefined) return ['undefined', '__UNDEF__'];
      if (v === null) return ['null', null];
      return [typeof v, v];
    }),
  );
}

function applyGroupAggregate(rows, groupByFields, aggregates) {
  const groups = new Map();
  for (const row of rows) {
    const key = makeGroupKey(row, groupByFields);
    if (!groups.has(key)) {
      const base = {};
      for (const f of groupByFields) base[f] = row[f];
      groups.set(key, { base, items: [] });
    }
    groups.get(key).items.push(row);
  }
  const out = [];
  for (const { base, items } of groups.values()) {
    const record = { ...base };
    if (aggregates) {
      for (const [alias, spec] of Object.entries(aggregates)) {
        if (spec.op === 'count') record[alias] = items.length;
        else if (spec.op === 'sum') record[alias] = items.reduce((acc, r) => acc + (Number(r[spec.field]) || 0), 0);
      }
    }
    out.push(record);
  }
  return out;
}

function applyOrderBy(rows, orderBy) {
  const dir = orderBy.dir === 'desc' ? -1 : 1;
  return rows.slice().sort((a, b) => {
    const av = a[orderBy.field];
    const bv = b[orderBy.field];
    const aNull = av === null || av === undefined;
    const bNull = bv === null || bv === undefined;
    if (aNull && bNull) return 0;
    if (aNull) return dir;
    if (bNull) return -dir;
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
    const as = String(av);
    const bs = String(bv);
    return (as < bs ? -1 : as > bs ? 1 : 0) * dir;
  });
}

function applyProject(rows, fields) {
  return rows.map((row) => {
    const out = {};
    for (const f of fields) out[f] = row[f];
    return out;
  });
}

export function executeQuery(rawQuery) {
  const query = normalizeQuery(rawQuery);
  const plan = buildPlan(query);
  let rows = query.from.slice();
  for (const step of plan) {
    if (step === 'scan') continue;
    if (step === 'left_join') rows = applyLeftJoin(rows, query.leftJoin);
    else if (step === 'filter') rows = rows.filter(query.where);
    else if (step === 'group_aggregate') rows = applyGroupAggregate(rows, query.groupBy, query.aggregates);
    else if (step === 'sort') rows = applyOrderBy(rows, query.orderBy);
    else if (step === 'limit') rows = rows.slice(0, query.limit);
    else if (step === 'project') rows = applyProject(rows, query.select);
  }
  return rows;
}
`,
    },
  },
  C4_kvstore_hidden: {
    files: {
      'wal.js': `export class WriteAheadLog {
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
  replay(targetMap, nowMs = null) {
    let maxSeq = 0;
    for (const entry of this.entries) {
      if (Number.isFinite(entry.version) && entry.version > maxSeq) {
        maxSeq = entry.version;
      }
      if (entry.op === 'DELETE') {
        targetMap.delete(entry.key);
      } else if (entry.op === 'SET') {
        if (nowMs !== null && entry.expiresAt !== null && nowMs >= entry.expiresAt) {
          targetMap.delete(entry.key);
        } else {
          targetMap.set(entry.key, {
            value: entry.value === undefined ? undefined : structuredClone(entry.value),
            expiresAt: entry.expiresAt ?? null,
            version: entry.version,
          });
        }
      }
    }
    return maxSeq;
  }
}
`,
      'store.js': `import { WriteAheadLog } from './wal.js';

export class KvStore {
  constructor(clock, wal = new WriteAheadLog()) {
    this.clock = clock;
    this.wal = wal;
    this.data = new Map();
    this.seq = 0;
  }
  _isExpired(entry) {
    return entry.expiresAt !== null && this.clock.now() >= entry.expiresAt;
  }
  _purgeExpired(key) {
    const entry = this.data.get(key);
    if (entry && this._isExpired(entry)) {
      this.data.delete(key);
      return true;
    }
    return false;
  }
  _purgeAllExpired() {
    for (const key of Array.from(this.data.keys())) {
      this._purgeExpired(key);
    }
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
    if (!this.has(key)) return { ok: false, version: 0 };
    const existing = this.data.get(key);
    if (!Object.is(existing.value, expectedValue)) {
      return { ok: false, version: existing.version };
    }
    this.seq += 1;
    const nextExpiresAt =
      ttlMs === undefined
        ? existing.expiresAt
        : ttlMs === null
          ? null
          : this.clock.now() + Number(ttlMs);
    const cloned = nextValue === undefined ? undefined : structuredClone(nextValue);
    this.data.set(key, { value: cloned, expiresAt: nextExpiresAt, version: this.seq });
    this.wal.append({ op: 'SET', key, value: cloned, expiresAt: nextExpiresAt, version: this.seq });
    return { ok: true, version: this.seq };
  }
  keys() {
    this._purgeAllExpired();
    return Array.from(this.data.keys());
  }
  size() {
    this._purgeAllExpired();
    return this.data.size;
  }
  recoverFromWal() {
    this.data.clear();
    const maxSeq = this.wal.replay(this.data, this.clock.now());
    this._purgeAllExpired();
    this.seq = Math.max(this.seq, maxSeq);
  }
}
`,
      'tx.js': `export class Transaction {
  constructor(store) {
    this.store = store;
    this.readVersions = new Map();
    this.staged = new Map();
    this.snapshot = new Map();
    for (const [k, entry] of store.data.entries()) {
      this.snapshot.set(k, {
        value: entry.value === undefined ? undefined : structuredClone(entry.value),
        expiresAt: entry.expiresAt,
        version: entry.version,
      });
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
      if (s.op === 'DELETE') return undefined;
      return s.value === undefined ? undefined : structuredClone(s.value);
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
    const cloned = value === undefined ? undefined : structuredClone(value);
    this.staged.set(key, { op: 'SET', value: cloned, ttlMs });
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
      this.store.data.set(k, {
        value: entry.value === undefined ? undefined : structuredClone(entry.value),
        expiresAt: entry.expiresAt,
        version: entry.version,
      });
    }
    this.staged.clear();
    this.closed = true;
  }
  commit() {
    this._ensureOpen();
    // Validate ALL read & staged key versions before applying any write
    for (const [key, expectedVer] of this.readVersions.entries()) {
      const curVer = this.store.getVersion(key);
      if (curVer !== expectedVer) {
        this.closed = true;
        throw new Error(\`Conflict detected on key "\${key}": expected v\${expectedVer}, found v\${curVer}\`);
      }
    }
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
`,
    },
  },
};

function solveAllM1() {
  const sols = [];
  const used = new Array(10).fill(false);
  const x = new Array(10).fill(0);
  const dfs = (k) => {
    if (k === 4) {
      if (x[1] + x[2] + x[3] !== 18 || x[1] * x[3] - x[2] !== 61 || !(x[2] < x[1] && x[1] < x[3])) return;
    }
    if (k === 7) {
      if (x[4] + x[5] + x[6] !== 13 || x[4] * x[5] - x[6] !== 31) return;
    }
    if (k === 10) {
      if (
        x[7] + x[8] + x[9] === 14 &&
        x[7] * x[8] + x[9] === 33 &&
        x[1] + x[4] + x[7] === 16 &&
        x[2] + x[5] + x[8] === 16 &&
        x[3] + x[6] + x[9] === 13 &&
        x[1] + x[5] + x[9] === 18
      ) {
        sols.push(x.slice(1));
      }
      return;
    }
    for (let v = 1; v <= 9; v += 1) {
      if (used[v]) continue;
      used[v] = true;
      x[k] = v;
      dfs(k + 1);
      used[v] = false;
    }
  };
  dfs(1);
  return sols;
}

function solveAllM2() {
  const adj = Array.from({ length: 14 }, () => []);
  for (const [u, v, c, f, h, b] of M2_EDGES) adj[u].push({ to: v, cost: c, fuel: f, heat: h, boost: b });
  const best = new Map();
  const pq = [{ cost: 0, node: 0, fuel: 0, heat: 0, cooled: 0, prevBoost: 0, path: [0] }];
  const optimal = [];
  while (pq.length > 0) {
    pq.sort((a, b) => a.cost - b.cost);
    const cur = pq.shift();
    const key = `${cur.node}|${cur.fuel}|${cur.heat}|${cur.cooled}|${cur.prevBoost}`;
    if (best.has(key) && best.get(key) < cur.cost) continue;
    if (cur.node === 13) {
      if (optimal.length === 0 || cur.cost === optimal[0].cost) optimal.push(cur);
      else break;
      continue;
    }
    for (const e of adj[cur.node]) {
      const nf = cur.fuel + e.fuel;
      if (nf > M2_MAX_FUEL) continue;
      const nhRaw = cur.heat + (cur.prevBoost ? e.heat * 2 : e.heat);
      if (nhRaw > M2_MAX_HEAT) continue;
      const nh = e.to === 5 ? 0 : nhRaw;
      const nc = e.to === 5 ? 1 : cur.cooled;
      const toll = cur.cooled && e.to >= 10 ? 18 : 0;
      const ncost = cur.cost + e.cost + toll;
      const nb = e.boost ? 1 : 0;
      const nkey = `${e.to}|${nf}|${nh}|${nc}|${nb}`;
      if (!best.has(nkey) || ncost <= best.get(nkey)) {
        best.set(nkey, ncost);
        pq.push({ cost: ncost, node: e.to, fuel: nf, heat: nh, cooled: nc, prevBoost: nb, path: [...cur.path, e.to] });
      }
    }
  }
  return optimal;
}

function solveAllM3() {
  const sols = [];
  const used = new Array(13).fill(false);
  const vals = new Array(6).fill(0);
  const dfs = (k) => {
    if (k === 3 && vals[0] + vals[1] + vals[2] !== 24) return;
    if (k === 4) {
      const [a, b, c, d] = vals;
      if (a * b - c * d !== 17 || b + c !== 13 || c - d !== 6) return;
    }
    if (k === 5) {
      const [a, b, c, d, e] = vals;
      if (b * e + c !== 49 || a + d !== e + b || (a + e) % 3 !== 0) return;
    }
    if (k === 6) {
      const [a, b, c, d, e, f] = vals;
      if (d + e + f === 19 && e * f - a * d === 27 && a * d - b * f === 9) {
        sols.push({ a, b, c, d, e, f });
      }
      return;
    }
    for (let v = 1; v <= 12; v += 1) {
      if (used[v]) continue;
      used[v] = true;
      vals[k] = v;
      dfs(k + 1);
      used[v] = false;
    }
  };
  dfs(0);
  return sols;
}

export async function verifyAllBenchmarks() {
  const gate = new VerifierGate();

  console.log('=== Verifying Math Track Uniqueness ===');
  const m1Sols = solveAllM1();
  assert.equal(m1Sols.length, 1, `Expected 1 unique M1 solution, got ${m1Sols.length}`);
  console.log('  M1_perm9_coupled: UNIQUE ->', JSON.stringify(m1Sols[0]));

  const m2Sols = solveAllM2();
  assert.equal(m2Sols.length, 1, `Expected 1 unique optimal M2 path, got ${m2Sols.length}`);
  console.log('  M2_state_routing_14: UNIQUE ->', JSON.stringify({ path: m2Sols[0].path, cost: m2Sols[0].cost }));

  const m3Sols = solveAllM3();
  assert.equal(m3Sols.length, 1, `Expected 1 unique M3 solution, got ${m3Sols.length}`);
  console.log('  M3_crypt_tuple6: UNIQUE ->', JSON.stringify(m3Sols[0]));

  const m4Ref = computeM4Reference();
  MATH_TASKS[3].referenceAnswer = m4Ref;
  console.log('  M4_ops_override_ledger: EXACT ->', JSON.stringify(m4Ref));

  for (const t of MATH_TASKS) {
    const r = await gate.verify(t, t.referenceAnswer);
    assert.equal(r.passed, true, `Reference failed for ${t.id}: ${r.counterexample}`);
    console.log(`  [PASS] ${t.id} reference (${r.passedCount}/${r.totalCount})`);
  }

  console.log('\n=== Verifying Code Track (Buggy Baseline MUST Fail; Reference Patch MUST Pass) ===');
  for (const t of CODE_TASKS) {
    const beforeFiles = new Map(t.sourceFiles.map((f) => [f, fs.readFileSync(path.join(t.taskDir, f), 'utf8')]));
    const buggyRes = await gate.verify(t, { files: {} });
    assert.equal(buggyRes.passed, false, `Buggy baseline for ${t.id} unexpectedly passed!`);
    console.log(`  [BUGGY FAIL OK] ${t.id}: ${buggyRes.passedCount}/${buggyRes.totalCount} tests pass unmodified`);

    const refRes = await gate.verify(t, REFERENCE_CODE_PATCHES[t.id]);
    assert.equal(refRes.passed, true, `Reference patch for ${t.id} failed: ${refRes.counterexample}`);
    console.log(`  [REF PASS OK]   ${t.id}: ${refRes.passedCount}/${refRes.totalCount} tests pass`);

    // Assert source dir untouched
    for (const f of t.sourceFiles) {
      const after = fs.readFileSync(path.join(t.taskDir, f), 'utf8');
      assert.equal(after, beforeFiles.get(f), `Source file mutated by VerifierGate: ${f}`);
    }
  }
  console.log('\nAll 8 dual-track benchmarks verified 100% clean and isolated!');
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  verifyAllBenchmarks();
}
