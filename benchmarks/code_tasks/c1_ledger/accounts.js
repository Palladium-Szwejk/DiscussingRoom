/**
 * Account store for the Multi-Tenant Ledger Engine (C1).
 * Balances are intended to be stored accurately in integer cents.
 */

export class AccountStore {
  constructor() {
    this.accounts = new Map();
  }

  create(id, tenantId, initialBalanceCents = 0) {
    if (this.accounts.has(id)) {
      throw new Error(`Account already exists: ${id}`);
    }
    this.accounts.set(id, {
      id,
      tenantId,
      balanceCents: Number(initialBalanceCents),
    });
    return this.get(id);
  }

  get(id) {
    const acc = this.accounts.get(id);
    if (!acc) throw new Error(`Account not found: ${id}`);
    return { ...acc };
  }

  getRaw(id) {
    const acc = this.accounts.get(id);
    if (!acc) throw new Error(`Account not found: ${id}`);
    return acc;
  }

  snapshot() {
    const copy = new Map();
    for (const [id, acc] of this.accounts.entries()) {
      copy.set(id, { ...acc });
    }
    return copy;
  }

  restore(snapshot) {
    this.accounts = new Map();
    for (const [id, acc] of snapshot.entries()) {
      this.accounts.set(id, { ...acc });
    }
  }

  totalBalanceCents(tenantId = null) {
    let sum = 0;
    for (const acc of this.accounts.values()) {
      if (tenantId === null || acc.tenantId === tenantId) {
        sum += acc.balanceCents;
      }
    }
    return sum;
  }
}
