/**
 * Core Ledger Engine with transfers, batches, idempotency, and reversals (C1).
 */

export class LedgerEngine {
  constructor(accountStore, feeAccountId = 'FEE_POOL') {
    this.store = accountStore;
    this.feeAccountId = feeAccountId;
    this.transactions = new Map();
    this.idempotencyCache = new Map();
    this.seq = 0;
  }

  /**
   * Computes transfer fee in cents from basis points (1 bps = 0.01%).
   */
  computeFee(amountCents, feeBps) {
    return (amountCents * feeBps) / 10000;
  }

  transfer({ tenantId, fromId, toId, amountCents, feeBps = 0, idempotencyKey = null }) {
    if (amountCents <= 0 || !Number.isInteger(amountCents)) {
      throw new Error('amountCents must be a positive integer');
    }

    if (idempotencyKey !== null && this.idempotencyCache.has(idempotencyKey)) {
      return this.idempotencyCache.get(idempotencyKey);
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
      throw new Error(`Insufficient funds in ${fromId}`);
    }

    fromAcc.balanceCents -= totalDebit;
    toAcc.balanceCents += amountCents;
    if (feeAcc) feeAcc.balanceCents += feeCents;

    this.seq += 1;
    const tx = {
      id: `tx_${this.seq}`,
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

    if (idempotencyKey !== null) {
      this.idempotencyCache.set(idempotencyKey, { ...tx });
    }
    return { ...tx };
  }

  batchTransfer(tenantId, items, batchIdempotencyKey = null) {
    if (batchIdempotencyKey !== null && this.idempotencyCache.has(batchIdempotencyKey)) {
      return this.idempotencyCache.get(batchIdempotencyKey);
    }

    const results = [];
    for (const item of items) {
      results.push(this.transfer({ ...item, tenantId }));
    }

    if (batchIdempotencyKey !== null) {
      this.idempotencyCache.set(batchIdempotencyKey, results.slice());
    }
    return results;
  }

  reverse(tenantId, txId, refundAmountCents = null) {
    const tx = this.transactions.get(txId);
    if (!tx) throw new Error(`Transaction not found: ${txId}`);
    if (tx.tenantId !== tenantId) throw new Error('Cross-tenant reversal forbidden');

    const remainingPrincipal = tx.amountCents - tx.reversedCents;
    const amount = refundAmountCents === null ? remainingPrincipal : refundAmountCents;
    if (amount <= 0 || !Number.isInteger(amount) || amount > remainingPrincipal) {
      throw new Error('Invalid reversal amount');
    }

    const fromAcc = this.store.getRaw(tx.fromId);
    const toAcc = this.store.getRaw(tx.toId);

    // Policy note (v1): fees are never refunded on reversals.
    const feeRefund = 0;

    if (toAcc.balanceCents < amount) {
      throw new Error(`Insufficient funds in ${tx.toId} for reversal`);
    }

    toAcc.balanceCents -= amount;
    fromAcc.balanceCents += amount + feeRefund;

    tx.reversedCents += amount;
    tx.reversedFeeCents += feeRefund;

    this.seq += 1;
    const rev = {
      id: `rev_${this.seq}`,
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
