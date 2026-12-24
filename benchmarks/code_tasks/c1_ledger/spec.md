# Multi-Tenant Ledger Engine Specification (C1)

Fix all defects in `accounts.js`, `ledger.js`, and/or `reconcile.js` so the entire test suite passes:

1. **Integer-cent fee arithmetic**: `computeFee(amountCents, feeBps)` MUST return an exact integer number of cents using `Math.round((amountCents * feeBps) / 10000)`. All account balances must remain exact integers at all times.
2. **Atomic batch transfers**: `batchTransfer(tenantId, items, batchIdempotencyKey)` is all-or-nothing. If any transfer in the batch throws (e.g., insufficient funds, cross-tenant violation, invalid amount), ALL earlier transfers in that batch MUST be rolled back: account balances, `transactions` records, `idempotencyCache` entries, and `seq` must be left as if the batch never ran.
3. **Tenant-scoped idempotency**: Idempotency keys in both `transfer` and `batchTransfer` MUST be scoped by `(tenantId, idempotencyKey)`. Two different tenants reusing the same string key must NOT collide or leak each other's transaction records.
4. **Proportional fee refund on reversal**: Ignore the stale v1 comment in `ledger.js`. On `reverse(tenantId, txId, refundAmountCents)`:
   - Full remaining reversal (`amount === remainingPrincipal`): refund all remaining fee (`tx.feeCents - tx.reversedFeeCents`).
   - Partial reversal: refund `Math.floor((tx.feeCents * amount) / tx.amountCents)`, capped at remaining fee (`tx.feeCents - tx.reversedFeeCents`).
   - Deduct `refundFeeCents` from `feeAccountId` (if `refundFeeCents > 0`) and credit `amount + refundFeeCents` back to `tx.fromId` while deducting `amount` from `tx.toId`.
   - Update `tx.reversedCents` and `tx.reversedFeeCents`.
   - Throw if `feeAcc.balanceCents < refundFeeCents` or `toAcc.balanceCents < amount`.
