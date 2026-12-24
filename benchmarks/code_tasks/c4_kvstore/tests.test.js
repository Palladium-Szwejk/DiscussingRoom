import test from 'node:test';
import assert from 'node:assert/strict';
import { VirtualClock } from './clock.js';
import { KvStore } from './store.js';
import { Transaction } from './tx.js';

function makeStore() {
  const clock = new VirtualClock(0);
  const store = new KvStore(clock);
  return { clock, store };
}

test('1. TTL expires inclusively at exact deadline tick', () => {
  const { clock, store } = makeStore();
  store.set('tok', 'abc', 100);
  clock.advance(99);
  assert.equal(store.get('tok'), 'abc');
  assert.equal(store.has('tok'), true);
  clock.advance(1);
  assert.equal(store.get('tok'), undefined);
  assert.equal(store.has('tok'), false);
  assert.equal(store.getVersion('tok'), 0);
});

test('2. keys() and size() purge expired entries accurately', () => {
  const { clock, store } = makeStore();
  store.set('a', 1, 50);
  store.set('b', 2, 150);
  store.set('c', 3, null);
  clock.advance(50);
  assert.deepEqual(store.keys().sort(), ['b', 'c']);
  assert.equal(store.size(), 2);
});

test('3. WAL replay honors DELETE tombstones and restores max seq', () => {
  const { store } = makeStore();
  store.set('k1', 'v1');
  store.set('k2', 'v2');
  store.delete('k1');
  store.recoverFromWal();
  assert.equal(store.has('k1'), false);
  assert.equal(store.get('k2'), 'v2');
  assert.equal(store.seq >= 3, true);
  const vNew = store.set('k3', 'v3');
  assert.equal(vNew > store.getVersion('k2'), true);
});

test('4. WAL replay drops entries already expired at recovery time', () => {
  const { clock, store } = makeStore();
  store.set('short', 'gone', 40);
  store.set('long', 'alive', 200);
  clock.advance(40);
  store.recoverFromWal();
  assert.equal(store.has('short'), false);
  assert.equal(store.get('long'), 'alive');
});

test('5. CAS does not match missing key with undefined', () => {
  const { store } = makeStore();
  const res = store.compareAndSwap('missing', undefined, 'val');
  assert.equal(res.ok, false);
  assert.equal(store.has('missing'), false);
});

test('6. CAS does not match expired key with undefined', () => {
  const { clock, store } = makeStore();
  store.set('exp', 'old', 10);
  clock.advance(10);
  const res = store.compareAndSwap('exp', undefined, 'new');
  assert.equal(res.ok, false);
  assert.equal(store.has('exp'), false);
});

test('7. CAS preserves TTL when ttlMs omitted, bumps version, and persists to WAL', () => {
  const { clock, store } = makeStore();
  const v1 = store.set('item', 'old', 100);
  clock.advance(20);
  const res = store.compareAndSwap('item', 'old', 'new');
  assert.equal(res.ok, true);
  assert.equal(res.version > v1, true);
  assert.equal(store.get('item'), 'new');
  store.recoverFromWal();
  assert.equal(store.get('item'), 'new');
  assert.equal(store.getVersion('item'), res.version);
  clock.advance(79);
  assert.equal(store.get('item'), 'new');
  clock.advance(1);
  assert.equal(store.get('item'), undefined);
});

test('8. CAS updates or clears TTL when ttlMs explicitly passed', () => {
  const { clock, store } = makeStore();
  store.set('item', 'v1', 50);
  store.compareAndSwap('item', 'v1', 'v2', null);
  clock.advance(1000);
  assert.equal(store.get('item'), 'v2');
  store.compareAndSwap('item', 'v2', 'v3', 10);
  clock.advance(10);
  assert.equal(store.get('item'), undefined);
});

test('9. tx.rollback() prevents in-place mutation leaks from tx.get()', () => {
  const { store } = makeStore();
  store.set('profile', { roles: ['user'] });
  const tx = new Transaction(store);
  const prof = tx.get('profile');
  prof.roles.push('admin');
  tx.set('profile', prof);
  tx.rollback();
  assert.deepEqual(store.get('profile'), { roles: ['user'] });
});

test('10. tx.rollback() restores deleted key cleanly and closes transaction', () => {
  const { store } = makeStore();
  store.set('a', { count: 1 });
  const tx = new Transaction(store);
  tx.delete('a');
  tx.rollback();
  assert.deepEqual(store.get('a'), { count: 1 });
  assert.throws(() => tx.set('a', { count: 2 }));
});

test('11. tx.commit() detects concurrent modification conflict and applies zero partial writes', () => {
  const { store } = makeStore();
  store.set('x', 10);
  store.set('y', 20);
  const walBefore = store.wal.snapshot().length;

  const tx = new Transaction(store);
  assert.equal(tx.get('x'), 10);
  tx.set('y', 999);
  tx.set('x', 11);

  // Concurrent writer updates x after tx read it
  store.set('x', 500);
  const walAfterConcurrent = store.wal.snapshot().length;

  assert.throws(() => tx.commit(), /Conflict/i);
  assert.equal(store.get('x'), 500);
  assert.equal(store.get('y'), 20);
  assert.equal(store.wal.snapshot().length, walAfterConcurrent);
  assert.equal(walAfterConcurrent, walBefore + 1);
});

test('12. tx.commit() succeeds cleanly without conflict and writes WAL', () => {
  const { store } = makeStore();
  store.set('x', 1);
  store.set('y', 2);
  const tx = new Transaction(store);
  const x = tx.get('x');
  tx.set('x', x + 10);
  tx.delete('y');
  assert.equal(tx.commit(), true);
  store.recoverFromWal();
  assert.equal(store.get('x'), 11);
  assert.equal(store.has('y'), false);
});
