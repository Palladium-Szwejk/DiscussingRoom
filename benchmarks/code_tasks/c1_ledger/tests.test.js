import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountStore } from './accounts.js';
import { LedgerEngine } from './ledger.js';
import { checkIntegrity } from './reconcile.js';

function setup() {
  const store = new AccountStore();
  store.create('FEE_POOL', 'system', 0);
  store.create('A1', 't1', 10000);
  store.create('A2', 't1', 0);
  store.create('B1', 't2', 10000);
  store.create('B2', 't2', 0);
  const ledger = new LedgerEngine(store, 'FEE_POOL');
  return { store, ledger };
}

test('1. fee computation returns exact integer cents', () => {
  const { ledger } = setup();
  assert.equal(ledger.computeFee(105, 175), 2);
  assert.equal(ledger.computeFee(333, 150), 5);
  assert.equal(Number.isInteger(ledger.computeFee(999, 33)), true);
});

test('2. transfer with fractional bps preserves integer-cent conservation', () => {
  const { store, ledger } = setup();
  const before = store.totalBalanceCents();
  const tx = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 333, feeBps: 150 });
  assert.equal(tx.feeCents, 5);
  assert.equal(store.get('A1').balanceCents, 9662);
  assert.equal(store.get('A2').balanceCents, 333);
  assert.equal(store.get('FEE_POOL').balanceCents, 5);
  assert.equal(checkIntegrity(store).ok, true);
  assert.equal(store.totalBalanceCents(), before);
});

test('3. idempotency key is isolated per tenant (no cross-tenant leak)', () => {
  const { store, ledger } = setup();
  const tx1 = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 500, idempotencyKey: 'shared-key' });
  const tx2 = ledger.transfer({ tenantId: 't2', fromId: 'B1', toId: 'B2', amountCents: 700, idempotencyKey: 'shared-key' });
  assert.notEqual(tx1.id, tx2.id);
  assert.equal(tx2.tenantId, 't2');
  assert.equal(tx2.amountCents, 700);
  assert.equal(store.get('A2').balanceCents, 500);
  assert.equal(store.get('B2').balanceCents, 700);
});

test('4. duplicate idempotency key for same tenant replays without double charge', () => {
  const { store, ledger } = setup();
  const tx1 = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 400, idempotencyKey: 'k1' });
  const tx2 = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 400, idempotencyKey: 'k1' });
  assert.equal(tx1.id, tx2.id);
  assert.equal(store.get('A1').balanceCents, 9600);
  assert.equal(store.get('A2').balanceCents, 400);
});

test('5. batchTransfer rolls back balances, transactions, idempotency, and seq on mid-batch failure', () => {
  const { store, ledger } = setup();
  const before = store.totalBalanceCents();
  const txCountBefore = ledger.transactions.size;
  assert.throws(() => {
    ledger.batchTransfer('t1', [
      { fromId: 'A1', toId: 'A2', amountCents: 1000, feeBps: 100, idempotencyKey: 'sub-1' },
      { fromId: 'A1', toId: 'A2', amountCents: 99999, feeBps: 100, idempotencyKey: 'sub-2' },
    ], 'batch-1');
  });
  assert.equal(store.get('A1').balanceCents, 10000);
  assert.equal(store.get('A2').balanceCents, 0);
  assert.equal(store.get('FEE_POOL').balanceCents, 0);
  assert.equal(ledger.transactions.size, txCountBefore);
  assert.equal(store.totalBalanceCents(), before);

  // Rolled-back sub-key must not block a legitimate retry later
  const retry = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 200, idempotencyKey: 'sub-1' });
  assert.equal(retry.amountCents, 200);
  assert.equal(store.get('A2').balanceCents, 200);
});

test('6. batchTransfer idempotency is also tenant-scoped', () => {
  const { store, ledger } = setup();
  const b1 = ledger.batchTransfer('t1', [{ fromId: 'A1', toId: 'A2', amountCents: 100 }], 'same-batch');
  const b2 = ledger.batchTransfer('t2', [{ fromId: 'B1', toId: 'B2', amountCents: 200 }], 'same-batch');
  assert.notEqual(b1[0].id, b2[0].id);
  assert.equal(store.get('A2').balanceCents, 100);
  assert.equal(store.get('B2').balanceCents, 200);
});

test('7. full reversal refunds exact principal and full fee from FEE_POOL', () => {
  const { store, ledger } = setup();
  const before = store.totalBalanceCents();
  const tx = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 1000, feeBps: 250 });
  assert.equal(tx.feeCents, 25);
  const rev = ledger.reverse('t1', tx.id);
  assert.equal(rev.refundAmountCents, 1000);
  assert.equal(rev.refundFeeCents, 25);
  assert.equal(store.get('A1').balanceCents, 10000);
  assert.equal(store.get('A2').balanceCents, 0);
  assert.equal(store.get('FEE_POOL').balanceCents, 0);
  assert.equal(store.totalBalanceCents(), before);
});

test('8. partial reversals refund proportional fees and settle remaining exact fee on final slice', () => {
  const { store, ledger } = setup();
  const before = store.totalBalanceCents();
  const tx = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 1000, feeBps: 333 });
  assert.equal(tx.feeCents, 33);

  const r1 = ledger.reverse('t1', tx.id, 300); // floor(33*300/1000) = 9
  const r2 = ledger.reverse('t1', tx.id, 300); // floor(33*300/1000) = 9
  const r3 = ledger.reverse('t1', tx.id, 400); // final remaining -> 33 - 18 = 15

  assert.equal(r1.refundFeeCents, 9);
  assert.equal(r2.refundFeeCents, 9);
  assert.equal(r3.refundFeeCents, 15);
  assert.equal(store.get('A1').balanceCents, 10000);
  assert.equal(store.get('A2').balanceCents, 0);
  assert.equal(store.get('FEE_POOL').balanceCents, 0);
  assert.equal(store.totalBalanceCents(), before);
});

test('9. reversal rejects over-reversal and cross-tenant calls', () => {
  const { ledger } = setup();
  const tx = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 500, feeBps: 100 });
  assert.throws(() => ledger.reverse('t2', tx.id));
  assert.throws(() => ledger.reverse('t1', tx.id, 600));
});

test('10. reversal rejects if FEE_POOL lacks funds for refund fee', () => {
  const { store, ledger } = setup();
  const tx = ledger.transfer({ tenantId: 't1', fromId: 'A1', toId: 'A2', amountCents: 1000, feeBps: 200 });
  // Drain fee pool manually
  store.getRaw('FEE_POOL').balanceCents = 0;
  assert.throws(() => ledger.reverse('t1', tx.id));
  assert.equal(store.get('A2').balanceCents, 1000);
});
