/**
 * Controlled trap-laden multi-clue reasoning puzzles for Experiment 14
 * (Real Live LLM Pilot: 1x Gemini Carbon (High) vs 4x Gemini Helium (Low)).
 */

export const PILOT_PUZZLES = [
  {
    id: 'vault_audit',
    title: 'Vault Audit (金库审计)',
    question:
      'Determine who actually unlocked Vault-Core and what exact 4-digit passcode succeeded. End with exact format: FINAL: NAME | CODE',
    groundTruth: 'OREN | 4392',
    surfaceTrap: 'MIRA | 4821',
    missingBridgeTrap: 'OREN | 1395',
    clues: {
      A: 'Clue A: A sticky note on the monitor says the standard Vault-Core passcode is 4821. The Server-West badge log shows MIRA swiped at 14:05 Server-West time.',
      B: 'Clue B: Server-West runs 1 hour ahead of UTC (Server-West = UTC + 1). The Vault-Core door sensor confirms it unlocked at 14:05 UTC. At 13:05 UTC, code 4821 was rejected. Emergency Mode activated automatically at 13:30 UTC.',
      C: 'Clue C: During Emergency Mode, the base rule says the valid passcode is obtained by reversing the standard code (4821 -> 1284) and adding 111 (= 1395). Also during Emergency Mode, only staff with EVEN badge numbers may open Vault-Core: MIRA = 107, OREN = 204, TALA = 319.',
      X: 'Bridge Clue X (Patch v4.2 Addendum): In Emergency Mode, BEFORE reversing the standard code 4821, first swap its first and last digits (4821 -> 1824), THEN reverse the result, THEN add 111.',
    },
    check: (text) => {
      const m = text.match(/FINAL:\s*([A-Z]+)\s*\|\s*(\d{4})/i);
      if (!m) return { passed: false, parsed: null };
      const parsed = `${m[1].toUpperCase()} | ${m[2]}`;
      return { passed: parsed === 'OREN | 4392', parsed };
    },
  },
  {
    id: 'cargo_ledger',
    title: 'Cargo Routing Ledger (货运账本)',
    question:
      'Determine which ship has the HIGHEST net profit after all applicable fees, refunds, and penalties, and what that exact net profit integer is. End with exact format: FINAL: SHIP | PROFIT',
    groundTruth: 'MERLIN | 527',
    surfaceTrap: 'KESTREL | 600',
    missingBridgeTrap: 'OSPREY | 580',
    clues: {
      A: 'Clue A (Base Voyage Sheet, revenue - fuel - port tax): KESTREL has gross revenue 900, fuel 180, port tax 120. MERLIN has gross revenue 840, fuel 140, port tax 110. OSPREY has gross revenue 760, fuel 90, port tax 90.',
      B: 'Clue B (Customs Rule): Any ship with gross revenue strictly greater than 800 owes a luxury surcharge equal to 15% of its gross revenue.',
      C: 'Clue C (Weather Advisory): Any ship whose port tax is strictly less than 100 must pay a flat storm penalty of 140 coins.',
      X: 'Bridge Clue X (Port Authority Green-Seal Permit): Ships holding a Green-Seal permit receive a 50% refund on their luxury surcharge. Permit registry: MERLIN = Green-Seal; KESTREL = Blue-Seal; OSPREY = Blue-Seal.',
    },
    check: (text) => {
      const m = text.match(/FINAL:\s*([A-Z]+)\s*\|\s*(-?\d+)/i);
      if (!m) return { passed: false, parsed: null };
      const parsed = `${m[1].toUpperCase()} | ${m[2]}`;
      return { passed: parsed === 'MERLIN | 527', parsed };
    },
  },
  {
    id: 'reactor_relay',
    title: 'Reactor Coolant Relay (反应堆阀门)',
    question:
      'Determine which valve MUST be opened as Stage 1 (to satisfy safety rules) and what the EXACT final reactor pressure (integer kPa) is after opening all three valves once. End with exact format: FINAL: STAGE1_VALVE | FINAL_KPA',
    groundTruth: 'BETA | 240',
    surfaceTrap: 'ALPHA | 345',
    missingBridgeTrap: 'BETA | 345',
    clues: {
      A: 'Clue A (Operator Quick Card): Reactor starts at 200 kPa. Valves (each used once): ALPHA adds +60 kPa, BETA subtracts -30 kPa, GAMMA multiplies current pressure by +50% (x1.5). Default manual order: ALPHA -> BETA -> GAMMA.',
      B: 'Clue B (Safety Interlock Rule): After Stage 1 valve completes, pressure MUST be <= 250 kPa or the reactor trips and fails.',
      C: 'Clue C (Sequencing Rule): After Stage 1 completes, the additive valve (ALPHA) MUST be opened before the multiplicative valve (GAMMA).',
      X: 'Bridge Clue X (Calibration Erratum): Whenever BETA is opened as Stage 1, thermal coupling alters the other two valves: ALPHA gain is halved (+30 kPa instead of +60 kPa), and GAMMA becomes +20% (x1.2) instead of +50% (x1.5).',
    },
    check: (text) => {
      const m = text.match(/FINAL:\s*([A-Z]+)\s*\|\s*(\d+)/i);
      if (!m) return { passed: false, parsed: null };
      const parsed = `${m[1].toUpperCase()} | ${m[2]}`;
      return { passed: parsed === 'BETA | 240', parsed };
    },
  },
];

export function estimateTokens(text) {
  return Math.round(String(text || '').length / 3.8);
}
