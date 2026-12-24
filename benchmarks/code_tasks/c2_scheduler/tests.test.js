import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGraph, detectCycle } from './graph.js';
import { PriorityQueue } from './queue.js';
import { DagScheduler } from './scheduler.js';

test('1. detects pure cycle with no zero-indegree root', () => {
  const g = buildGraph([
    { id: 'A', deps: ['B'] },
    { id: 'B', deps: ['A'] },
  ]);
  assert.equal(detectCycle(g), true);
  assert.throws(() => new DagScheduler([
    { id: 'A', deps: ['B'] },
    { id: 'B', deps: ['A'] },
  ]), /Cycle/);
});

test('2. detects disconnected cycle alongside valid root', () => {
  const g = buildGraph([
    { id: 'ROOT', deps: [] },
    { id: 'X', deps: ['Z'] },
    { id: 'Y', deps: ['X'] },
    { id: 'Z', deps: ['Y'] },
  ]);
  assert.equal(detectCycle(g), true);
});

test('3. priority queue orders highest priority first, then lower seq, then id', () => {
  const pq = new PriorityQueue();
  pq.push({ id: 'b', priority: 5, seq: 1 });
  pq.push({ id: 'a', priority: 5, seq: 1 });
  pq.push({ id: 'c', priority: 10, seq: 3 });
  pq.push({ id: 'd', priority: 5, seq: 0 });
  const order = [];
  while (pq.size > 0) order.push(pq.pop().id);
  assert.deepEqual(order, ['c', 'd', 'a', 'b']);
});

test('4. updatePriority re-sorts queued tasks immediately', () => {
  const pq = new PriorityQueue();
  pq.push({ id: 'low', priority: 1, seq: 0 });
  pq.push({ id: 'high', priority: 10, seq: 1 });
  pq.updatePriority('low', 20);
  assert.equal(pq.pop().id, 'low');
  assert.equal(pq.pop().id, 'high');
});

test('5. diamond DAG runs join node D exactly once', () => {
  const s = new DagScheduler([
    { id: 'A', deps: [], priority: 10, seq: 0 },
    { id: 'B', deps: ['A'], priority: 5, seq: 1 },
    { id: 'C', deps: ['A'], priority: 5, seq: 2 },
    { id: 'D', deps: ['B', 'C'], priority: 1, seq: 3 },
  ]);
  const ran = [];
  while (true) {
    const t = s.next();
    if (!t) break;
    ran.push(t.id);
    s.complete(t.id);
  }
  assert.deepEqual(ran, ['A', 'B', 'C', 'D']);
  assert.equal(ran.filter((x) => x === 'D').length, 1);
  assert.equal(s.getState('D'), 'done');
});

test('6. transient failure with retries left does NOT block dependents', () => {
  const s = new DagScheduler([
    { id: 'A', deps: [], priority: 5, maxRetries: 1, seq: 0 },
    { id: 'B', deps: ['A'], priority: 5, seq: 1 },
  ]);
  const t1 = s.next();
  assert.deepEqual(t1, { id: 'A', attempt: 1 });
  s.fail('A');
  assert.equal(s.getState('A'), 'ready');
  assert.equal(s.getState('B'), 'pending');

  const t2 = s.next();
  assert.deepEqual(t2, { id: 'A', attempt: 2 });
  s.complete('A');
  assert.equal(s.getState('B'), 'ready');

  const t3 = s.next();
  assert.equal(t3.id, 'B');
  s.complete('B');
  assert.equal(s.getState('B'), 'done');
});

test('7. exhausting retries marks task failed and blocks transitive dependents', () => {
  const s = new DagScheduler([
    { id: 'A', deps: [], maxRetries: 1, seq: 0 },
    { id: 'B', deps: ['A'], seq: 1 },
    { id: 'C', deps: ['B'], seq: 2 },
    { id: 'IND', deps: [], priority: 1, seq: 3 },
  ]);
  s.next(); // A attempt 1 (default priority 0 < IND 1 -> IND runs first!)
  assert.equal(s.runLog[0].id, 'IND');
  s.complete('IND');
  assert.equal(s.next().id, 'A');
  s.fail('A'); // retry 1 left
  assert.equal(s.getState('B'), 'pending');
  assert.equal(s.next().id, 'A');
  s.fail('A'); // exhausted
  assert.equal(s.getState('A'), 'failed');
  assert.equal(s.getState('B'), 'blocked');
  assert.equal(s.getState('C'), 'blocked');
  assert.equal(s.next(), null);
});

test('8. boostPriority affects scheduler dispatch order', () => {
  const s = new DagScheduler([
    { id: 't1', deps: [], priority: 1, seq: 0 },
    { id: 't2', deps: [], priority: 5, seq: 1 },
  ]);
  s.boostPriority('t1', 50);
  assert.equal(s.next().id, 't1');
  s.complete('t1');
  assert.equal(s.next().id, 't2');
});

test('9. complex multi-branch diamond with retry completes cleanly without duplicates', () => {
  const s = new DagScheduler([
    { id: 'R', deps: [], maxRetries: 1, priority: 10, seq: 0 },
    { id: 'L', deps: ['R'], maxRetries: 1, priority: 8, seq: 1 },
    { id: 'M', deps: ['R'], priority: 7, seq: 2 },
    { id: 'J', deps: ['L', 'M'], priority: 6, seq: 3 },
  ]);
  assert.equal(s.next().id, 'R');
  s.complete('R');
  assert.equal(s.next().id, 'L');
  s.fail('L');
  assert.equal(s.getState('J'), 'pending');
  assert.equal(s.next().id, 'L');
  s.complete('L');
  assert.equal(s.next().id, 'M');
  s.complete('M');
  assert.equal(s.next().id, 'J');
  s.complete('J');
  assert.equal(s.next(), null);
  assert.equal(s.runLog.filter((e) => e.id === 'J').length, 1);
});

test('10. self-loop is rejected as a cycle', () => {
  assert.throws(() => new DagScheduler([{ id: 'S', deps: ['S'] }]), /Cycle/);
});
