import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from './planner.js';
import { executeQuery } from './executor.js';

test('1. buildPlan places sort before limit', () => {
  const plan = buildPlan({
    from: [],
    orderBy: { field: 'score', dir: 'desc' },
    limit: 2,
  });
  assert.ok(plan.indexOf('sort') < plan.indexOf('limit'));
});

test('2. LEFT JOIN preserves unmatched left rows with null right-side prefixed columns', () => {
  const users = [
    { id: 1, name: 'Ana' },
    { id: 2, name: 'Ben' },
  ];
  const orders = [
    { userId: 1, total: 50 },
    { userId: 1, total: 20 },
  ];
  const res = executeQuery({
    from: users,
    leftJoin: { rows: orders, leftKey: 'id', rightKey: 'userId', prefix: 'ord_' },
    orderBy: { field: 'id', dir: 'asc' },
  });
  assert.equal(res.length, 3);
  const ben = res.find((r) => r.name === 'Ben');
  assert.ok(ben);
  assert.equal(ben.ord_total, null);
  assert.equal(ben.ord_userId, null);
});

test('3. LEFT JOIN works cleanly with WHERE filter checking right-side nullability', () => {
  const users = [
    { id: 1, name: 'Ana' },
    { id: 2, name: 'Ben' },
    { id: 3, name: 'Cia' },
  ];
  const orders = [{ userId: 1, total: 100 }];
  const res = executeQuery({
    from: users,
    leftJoin: { rows: orders, leftKey: 'id', rightKey: 'userId', prefix: 'o_' },
    where: (r) => r.o_total === null,
    select: ['name'],
  });
  assert.deepEqual(res, [{ name: 'Ben' }, { name: 'Cia' }]);
});

test('4. GROUP BY distinguishes 0, "", "0", null, and undefined', () => {
  const rows = [
    { k: 0, v: 1 },
    { k: 0, v: 2 },
    { k: '', v: 10 },
    { k: '0', v: 20 },
    { k: null, v: 100 },
    { k: undefined, v: 200 },
  ];
  const res = executeQuery({
    from: rows,
    groupBy: ['k'],
    aggregates: { cnt: { op: 'count' }, total: { op: 'sum', field: 'v' } },
  });
  assert.equal(res.length, 5);
  assert.equal(res.find((r) => r.k === 0).total, 3);
  assert.equal(res.find((r) => r.k === '').total, 10);
  assert.equal(res.find((r) => r.k === '0').total, 20);
  assert.equal(res.find((r) => r.k === null).total, 100);
  assert.equal(res.find((r) => r.k === undefined).total, 200);
});

test('5. ORDER BY sorts numbers numerically, not lexicographically', () => {
  const rows = [{ n: 10 }, { n: 2 }, { n: 100 }, { n: 1 }, { n: -5 }];
  const res = executeQuery({
    from: rows,
    orderBy: { field: 'n', dir: 'asc' },
  });
  assert.deepEqual(res.map((r) => r.n), [-5, 1, 2, 10, 100]);
});

test('6. ORDER BY does not mutate caller input array', () => {
  const rows = [{ n: 30 }, { n: 5 }, { n: 12 }];
  const res = executeQuery({
    from: rows,
    orderBy: { field: 'n', dir: 'asc' },
  });
  assert.deepEqual(res.map((r) => r.n), [5, 12, 30]);
  assert.deepEqual(rows.map((r) => r.n), [30, 5, 12]);
});

test('7. ORDER BY + LIMIT returns true top-K rows', () => {
  const rows = [
    { name: 'a', score: 2 },
    { name: 'b', score: 100 },
    { name: 'c', score: 9 },
    { name: 'd', score: 50 },
  ];
  const res = executeQuery({
    from: rows,
    orderBy: { field: 'score', dir: 'desc' },
    limit: 2,
    select: ['name', 'score'],
  });
  assert.deepEqual(res, [
    { name: 'b', score: 100 },
    { name: 'd', score: 50 },
  ]);
});

test('8. combined LEFT JOIN + GROUP BY + ORDER BY + LIMIT query', () => {
  const depts = [
    { id: 1, name: 'eng' },
    { id: 2, name: 'ops' },
    { id: 3, name: 'new' },
  ];
  const spend = [
    { deptId: 1, amt: 10 },
    { deptId: 1, amt: 90 },
    { deptId: 2, amt: 25 },
  ];
  const res = executeQuery({
    from: depts,
    leftJoin: { rows: spend, leftKey: 'id', rightKey: 'deptId', prefix: 's_' },
    groupBy: ['name'],
    aggregates: { total: { op: 'sum', field: 's_amt' } },
    orderBy: { field: 'total', dir: 'desc' },
    limit: 3,
  });
  assert.deepEqual(res, [
    { name: 'eng', total: 100 },
    { name: 'ops', total: 25 },
    { name: 'new', total: 0 },
  ]);
});

test('9. ORDER BY places null/undefined last in ascending order', () => {
  const rows = [{ x: 10 }, { x: null }, { x: 2 }, { x: undefined }];
  const res = executeQuery({
    from: rows,
    orderBy: { field: 'x', dir: 'asc' },
  });
  assert.deepEqual(res.slice(0, 2).map((r) => r.x), [2, 10]);
  assert.equal(res[2].x == null, true);
  assert.equal(res[3].x == null, true);
});
