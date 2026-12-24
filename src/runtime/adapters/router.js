/**
 * Multi-family heterogeneous ModelRouter with a 5-rung latest-first auto-scaling ladder
 * for DiscussingRoom Runtime v0.2:
 *
 *   eco (1) -> fast (2) -> balanced (4) -> deep (7) -> frontier (12)
 *
 * Preserves full backwards compatibility for flat 3-tier configs (`fast`, `mid`, `strong`)
 * via transparent alias mapping.
 */

export const TIER_LADDER = ['eco', 'fast', 'balanced', 'deep', 'frontier'];

export const DEFAULT_TIER_WEIGHTS = {
  eco: 1,
  fast: 2,
  balanced: 4,
  mid: 3,
  deep: 7,
  frontier: 12,
  strong: 10,
};

const TIER_ALIASES = {
  eco: ['eco', 'fast'],
  fast: ['fast', 'eco'],
  balanced: ['balanced', 'mid', 'fast'],
  mid: ['mid', 'balanced', 'fast'],
  deep: ['deep', 'strong', 'frontier', 'balanced', 'mid'],
  frontier: ['frontier', 'strong', 'deep', 'balanced', 'mid'],
  strong: ['strong', 'frontier', 'deep', 'balanced', 'mid'],
};

function normalizeTierCfg(tier, cfg) {
  if (!cfg || !cfg.provider || typeof cfg.provider.call !== 'function') {
    throw new Error(`ModelRouter tier "${tier}" requires a provider with async call().`);
  }
  return {
    provider: cfg.provider,
    model: String(cfg.model || tier),
    effort: typeof cfg.effort === 'string' && cfg.effort.trim() ? cfg.effort.trim() : null,
    weight:
      Number.isFinite(cfg.weight) && cfg.weight > 0
        ? cfg.weight
        : DEFAULT_TIER_WEIGHTS[tier] ?? 2,
    pricePer1kInput: Number.isFinite(cfg.pricePer1kInput) ? cfg.pricePer1kInput : 0,
    pricePer1kOutput: Number.isFinite(cfg.pricePer1kOutput) ? cfg.pricePer1kOutput : 0,
    fallbackTier: cfg.fallbackTier || null,
  };
}

function pickTierFromMap(map, reqTier) {
  if (!map || typeof map !== 'object') return null;
  if (map[reqTier]) return { resolvedTier: reqTier, cfg: map[reqTier] };
  const candidates = TIER_ALIASES[reqTier] || [];
  for (const c of candidates) {
    if (map[c]) return { resolvedTier: c, cfg: map[c] };
  }
  const firstKey = Object.keys(map)[0];
  return firstKey ? { resolvedTier: firstKey, cfg: map[firstKey] } : null;
}

export class ModelRouter {
  constructor(tiers = {}) {
    this.tiers = {};
    this.families = {};
    for (const [tier, cfg] of Object.entries(tiers || {})) {
      this.registerTier(tier, cfg);
    }
  }

  registerTier(tier, cfg) {
    this.tiers[tier] = normalizeTierCfg(tier, cfg);
  }

  /**
   * Registers a distinct agent/model family (e.g. 'codex', 'claude', 'gemini', 'agy')
   * with its own 5-rung (`eco`, `fast`, `balanced`, `deep`, `frontier`) or legacy 3-tier profiles.
   */
  registerFamily(familyName, tiersMap = {}) {
    const fam = String(familyName || '').trim();
    if (!fam) throw new Error('ModelRouter.registerFamily requires a familyName.');
    const normalized = {};
    for (const [tier, cfg] of Object.entries(tiersMap || {})) {
      normalized[tier] = normalizeTierCfg(tier, cfg);
      if (!this.tiers[tier]) {
        this.tiers[tier] = normalized[tier];
      }
    }
    this.families[fam] = normalized;
  }

  listFamilies() {
    const fams = Object.keys(this.families);
    return fams.length > 0 ? fams : ['default'];
  }

  listProfiles() {
    const profiles = [];
    const famNames = Object.keys(this.families);
    if (famNames.length > 0) {
      for (const family of famNames) {
        for (const [tier, cfg] of Object.entries(this.families[family])) {
          profiles.push({
            family,
            tier,
            model: cfg.model,
            effort: cfg.effort,
            weight: cfg.weight,
          });
        }
      }
      return profiles;
    }
    for (const [tier, cfg] of Object.entries(this.tiers)) {
      profiles.push({
        family: 'default',
        tier,
        model: cfg.model,
        effort: cfg.effort,
        weight: cfg.weight,
      });
    }
    return profiles;
  }

  resolve(tier = 'fast', providerFamily = null) {
    const reqTier = tier || 'fast';
    const famNames = Object.keys(this.families);

    if (providerFamily && this.families[providerFamily]) {
      const picked = pickTierFromMap(this.families[providerFamily], reqTier);
      if (picked) {
        return { tier: picked.resolvedTier, providerFamily, ...picked.cfg };
      }
    }

    const fromFlat = pickTierFromMap(this.tiers, reqTier);
    if (fromFlat) {
      const inferredFam =
        famNames.find((f) => this.families[f][fromFlat.resolvedTier] === fromFlat.cfg) || 'default';
      return { tier: fromFlat.resolvedTier, providerFamily: inferredFam, ...fromFlat.cfg };
    }

    if (famNames.length > 0) {
      const f0 = famNames[0];
      const picked = pickTierFromMap(this.families[f0], reqTier);
      if (picked) {
        return { tier: picked.resolvedTier, providerFamily: f0, ...picked.cfg };
      }
    }
    throw new Error(`ModelRouter has no registered tier for "${reqTier}".`);
  }

  async call(request) {
    const requestedTier = request.tier || 'fast';
    const requestedFamily = request.providerFamily || null;
    const allowFallback = request.allowFamilyFallback !== false;

    const primary = this.resolve(requestedTier, requestedFamily);
    let route = primary;
    let res;
    let fallbackUsed = false;

    try {
      res = await route.provider.call({
        ...request,
        tier: route.tier,
        effort: request.effort || route.effort || undefined,
        providerFamily: route.providerFamily,
        model: request.model || route.model,
      });
    } catch (err) {
      const altFamilies = Object.keys(this.families).filter((f) => f !== primary.providerFamily);
      if (!allowFallback || altFamilies.length === 0) {
        throw err;
      }
      route = this.resolve(requestedTier, altFamilies[0]);
      fallbackUsed = true;
      res = await route.provider.call({
        ...request,
        tier: route.tier,
        effort: route.effort || undefined,
        providerFamily: route.providerFamily,
        model: route.model,
      });
    }

    const inputTokens = res.usage?.inputTokens ?? 0;
    const outputTokens = res.usage?.outputTokens ?? 0;
    const weightedCost = (inputTokens + outputTokens) * route.weight;
    const dollarCost =
      (inputTokens / 1000) * route.pricePer1kInput + (outputTokens / 1000) * route.pricePer1kOutput;

    return {
      ...res,
      tier: route.tier,
      effort: res.effort || route.effort || null,
      providerFamily: route.providerFamily,
      model: res.model || route.model,
      weight: route.weight,
      weightedCost: Number(weightedCost.toFixed(2)),
      dollarCost: Number(dollarCost.toFixed(6)),
      fallbackUsed,
    };
  }
}
