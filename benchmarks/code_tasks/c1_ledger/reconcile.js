/**
 * Reconciliation checker for the Multi-Tenant Ledger Engine (C1).
 */

export function checkIntegrity(accountStore) {
  let nonIntegerAccounts = [];
  let negativeAccounts = [];

  for (const [id, acc] of accountStore.accounts.entries()) {
    if (!Number.isInteger(acc.balanceCents)) {
      nonIntegerAccounts.push({ id, balanceCents: acc.balanceCents });
    }
    if (acc.balanceCents < 0) {
      negativeAccounts.push({ id, balanceCents: acc.balanceCents });
    }
  }

  return {
    ok: nonIntegerAccounts.length === 0 && negativeAccounts.length === 0,
    totalCents: accountStore.totalBalanceCents(null),
    nonIntegerAccounts,
    negativeAccounts,
  };
}
