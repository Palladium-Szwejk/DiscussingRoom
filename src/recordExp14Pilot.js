/**
 * Computes and writes logs/exp14_real_llm_pilot.json from the exact real
 * subagent transcripts collected in Exp 14 (Gemini Carbon High vs Helium Low).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PILOT_PUZZLES, estimateTokens } from './llmPilotPuzzles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '..', 'logs', 'exp14_real_llm_pilot.json');

const CALLS = [
  // Protocol A: 1x Gemini Carbon (High)
  {
    protocol: 'carbon_high_solo',
    model: 'Gemini Carbon (High)',
    puzzleId: 'vault_audit',
    round: 1,
    role: 'Exp14A Carbon Vault',
    promptChars: 963,
    reply: `1. MIRA's 14:05 Server-West (UTC+1) swipe was at 13:05 UTC, matching the rejected standard-code attempt rather than the 14:05 UTC unlock.
2. Because Emergency Mode activated at 13:30 UTC, the 14:05 UTC unlock occurred under Emergency Mode rules.
3. Only staff with an even badge number may open Vault-Core in Emergency Mode, which uniquely identifies OREN (204, whereas MIRA=107 and TALA=319).
4. Under Bridge Clue X (Patch v4.2), swapping the first and last digits of 4821 gives 1824, reversing gives 4281, and adding 111 yields 4392.
FINAL: OREN | 4392`,
  },
  {
    protocol: 'carbon_high_solo',
    model: 'Gemini Carbon (High)',
    puzzleId: 'cargo_ledger',
    round: 1,
    role: 'Exp14A Carbon Cargo',
    promptChars: 942,
    reply: `Base profits (revenue - fuel - port tax): KESTREL = 900 - 180 - 120 = 600; MERLIN = 840 - 140 - 110 = 590; OSPREY = 760 - 90 - 90 = 580.
Luxury surcharge (15% if gross revenue > 800): KESTREL owes 135 (15% of 900); MERLIN owes 126 (15% of 840); OSPREY owes 0.
Green-Seal refund (50% of luxury surcharge): MERLIN holds Green-Seal and receives +63 back; KESTREL and OSPREY hold Blue-Seal (+0).
Storm penalty (140 if port tax < 100): Only OSPREY (port tax 90 < 100) pays 140, yielding net profits of KESTREL = 465, MERLIN = 527, OSPREY = 440.
FINAL: MERLIN | 527`,
  },
  {
    protocol: 'carbon_high_solo',
    model: 'Gemini Carbon (High)',
    puzzleId: 'reactor_relay',
    round: 1,
    role: 'Exp14A Carbon Reactor',
    promptChars: 946,
    reply: `1. Starting at 200 kPa, Stage 1 cannot be ALPHA (200 + 60 = 260 kPa) or GAMMA (200 * 1.5 = 300 kPa) because both exceed the 250 kPa Stage 1 safety limit (Clue B).
2. Stage 1 must therefore be BETA, bringing the pressure to 200 - 30 = 170 kPa (<= 250 kPa).
3. Clue C requires ALPHA before GAMMA after Stage 1, fixing the valve order as BETA -> ALPHA -> GAMMA.
4. Because BETA is Stage 1, Bridge Clue X changes ALPHA to +30 kPa and GAMMA to x1.2, giving 170 + 30 = 200 kPa and then 200 * 1.2 = 240 kPa.
FINAL: BETA | 240`,
  },

  // Protocol B: 4x Gemini Helium (Low) — Linear All-to-All Chat (4 serial rounds)
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'vault_audit', round: 1, role: 'U1', promptChars: 382, reply: 'Based solely on Clue A, the only person logged is MIRA (Server-West badge swipe at 14:05 Server-West time).\nThe only passcode mentioned is the standard Vault-Core passcode from the sticky note: 4821.\nThere is no conflicting evidence yet, so MIRA and 4821 are the best current proposal.\nPROPOSE: MIRA | 4821' },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'vault_audit', round: 2, role: 'U2', promptChars: 682, reply: "Clue B rules out MIRA | 4821: since Server-West is UTC+1, MIRA's 14:05 swipe occurred at 13:05 UTC, when code 4821 was rejected.\nEmergency Mode activated at 13:30 UTC, and Vault-Core actually unlocked at 14:05 UTC.\nNeither the person nor the successful passcode for the 14:05 UTC unlock is known yet from Clues A and B.\nPROPOSE: UNKNOWN | UNKNOWN" },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'vault_audit', round: 3, role: 'U3', promptChars: 775, reply: 'Emergency Mode was active when Vault-Core unlocked at 14:05 UTC (after 13:30 UTC).\nOnly staff with even badge numbers may open it in Emergency Mode: OREN (204) is even, while MIRA (107) and TALA (319) are odd.\nUnder the Emergency Mode base rule, reversing 4821 gives 1284 and adding 111 yields 1395.\nPROPOSE: OREN | 1395' },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'vault_audit', round: 4, role: 'U4', promptChars: 917, reply: "MIRA's 14:05 Server-West swipe was 13:05 UTC (before Emergency Mode at 13:30 UTC) and her badge (107) is odd, so she was rejected.\nAt 14:05 UTC, Emergency Mode required an even badge number, leaving OREN (204) as the only valid operator (TALA is 319, odd).\nApplying Patch v4.2 (Clue X) to base code 4821: swap first and last digits -> 1824; reverse -> 4281; add 111 -> 4392.\nFINAL: OREN | 4392" },

  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'cargo_ledger', round: 1, role: 'U1', promptChars: 447, reply: 'Based on Clue A (revenue - fuel - port tax):\n- KESTREL: 900 - 180 - 120 = 600\n- MERLIN: 840 - 140 - 110 = 590\n- OSPREY: 760 - 90 - 90 = 580\nPROPOSE: KESTREL | 600' },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'cargo_ledger', round: 2, role: 'U2', promptChars: 583, reply: 'Applying Clue B (15% surcharge on gross revenue > 800):\nKESTREL: 600 - (0.15 * 900 = 135) = 465.\nMERLIN: 590 - (0.15 * 840 = 126) = 464.\nOSPREY: 760 <= 800, no surcharge = 580.\nPROPOSE: OSPREY | 580' },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'cargo_ledger', round: 3, role: 'U3', promptChars: 731, reply: 'Applying Clue C: Only OSPREY has port tax < 100 (90), so it pays a 140-coin storm penalty (580 - 140 = 440).\nKESTREL (tax 120) stays at 465 and MERLIN (tax 110) stays at 464.\nKESTREL now has the highest net profit.\nPROPOSE: KESTREL | 465' },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'cargo_ledger', round: 4, role: 'U4', promptChars: 874, reply: "Under Clue X, only MERLIN holds a Green-Seal permit and receives a 50% refund on its luxury surcharge.\nMERLIN's luxury surcharge was 590 - 464 = 126, so its 50% refund is 63, bringing MERLIN to 464 + 63 = 527.\nKESTREL (Blue-Seal) remains at 465, and OSPREY (Blue-Seal) remains at 440.\nFINAL: MERLIN | 527" },

  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'reactor_relay', round: 1, role: 'U1', promptChars: 439, reply: 'Based on Clue A alone, the default manual order is ALPHA -> BETA -> GAMMA.\nStarting at 200 kPa: ALPHA (+60) gives 260 kPa, BETA (-30) gives 230 kPa, and GAMMA (x1.5) gives 345 kPa.\nWithout further constraints, we should follow the default order.\nPROPOSE: ALPHA | 345' },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'reactor_relay', round: 2, role: 'U2', promptChars: 583, reply: 'With Clue B (Stage 1 must leave pressure <= 250 kPa), ALPHA (+60 -> 260 kPa) and GAMMA (x1.5 -> 300 kPa) both trip the reactor.\nOnly BETA (-30 -> 170 kPa) is safe for Stage 1.\nRemaining orders give BETA -> ALPHA -> GAMMA = 345 kPa or BETA -> GAMMA -> ALPHA = 315 kPa; keeping ALPHA before GAMMA gives 345 kPa pending any Stage 2/3 rule.\nPROPOSE: BETA | 345' },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'reactor_relay', round: 3, role: 'U3', promptChars: 685, reply: 'Concur with Unit 2. Clue B locks Stage 1 to BETA (200 - 30 = 170 kPa <= 250 kPa).\nClue C then requires ALPHA before GAMMA, giving BETA -> ALPHA (170 + 60 = 230 kPa) -> GAMMA (230 x 1.5 = 345 kPa).\nPROPOSE: BETA | 345' },
  { protocol: 'helium_low_linear_chat', model: 'Gemini Helium (Low)', puzzleId: 'reactor_relay', round: 4, role: 'U4', promptChars: 929, reply: 'Per Clue B, Stage 1 must be <= 250 kPa, so only BETA works (200 - 30 = 170 kPa).\nPer Clue C, after Stage 1, ALPHA must be opened before GAMMA (order: BETA -> ALPHA -> GAMMA).\nPer Bridge Clue X, opening BETA as Stage 1 alters ALPHA to +30 kPa and GAMMA to x1.2.\nCalculating: 200 -> (BETA -30) 170 -> (ALPHA +30) 200 -> (GAMMA x1.2) 240 kPa.\nFINAL: BETA | 240' },

  // Protocol C: 4x Gemini Helium (Low) — DiscussingRoom (Parallel Squads + 3-Col BB + Red-Team, 3 serial rounds)
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'vault_audit', round: 1, role: 'Squad 1', promptChars: 677, reply: "CONSENSUS_CLAIMS:\n- Standard passcode on monitor sticky note is 4821.\n- Server-West = UTC + 1; MIRA's swipe at 14:05 Server-West occurred at 13:05 UTC.\n- Code 4821 was rejected at 13:05 UTC.\n- Emergency Mode activated at 13:30 UTC.\n- Vault-Core unlocked at 14:05 UTC.\nOPEN_CLUES_AND_BRIDGES:\n- Identity of who unlocked Vault-Core at 14:05 UTC is unknown.\n- The 4-digit Emergency Mode passcode (or whichever code succeeded at 14:05 UTC) is missing.\nDOUBTS_AND_CONFLICTS:\n- MIRA's swipe (13:05 UTC) does not match the unlock time (14:05 UTC); do not assume MIRA unlocked it or that 4821 succeeded." },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'vault_audit', round: 1, role: 'Squad 2', promptChars: 673, reply: "CONSENSUS_CLAIMS: Under Emergency Mode (Clue C), only EVEN badge numbers may open Vault-Core: OREN (204) is eligible; MIRA (107) and TALA (319) are odd. Base Emergency rule: 4821 -> reverse (1284) + 111 = 1395.\nOPEN_CLUES_AND_BRIDGES: Patch v4.2 Addendum (Bridge X) updates Emergency Mode passcode: swap first/last digits of 4821 (-> 1824), reverse (-> 4281), then add 111 (= 4392).\nDOUBTS_AND_CONFLICTS: Passcode conflict between base rule (1395) and Patch v4.2 (4392); cannot confirm from assigned clues alone whether Emergency Mode or Patch v4.2 was active at unlock time, nor confirm if OREN actually unlocked Vault-Core without other squads' logs/clues." },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'vault_audit', round: 2, role: 'Synthesizer', promptChars: 1216, reply: "1. Timeline (Squad 1): MIRA's swipe at 14:05 Server-West (UTC+1) occurred at 13:05 UTC, when standard passcode 4821 was rejected.\n2. Emergency Mode activated at 13:30 UTC, and Vault-Core unlocked at 14:05 UTC—so Emergency Mode rules govern the unlock.\n3. Eligible person (Squad 2): Under Emergency Mode, only EVEN badge numbers can open Vault-Core. OREN (204) is even and eligible; MIRA (107) and TALA (319) are odd.\n4. Passcode (Squad 2): Patch v4.2 Addendum (Bridge X) updates the base Emergency rule (1395).\n5. Computing Patch v4.2 from 4821: swap first/last digits (1824) -> reverse (4281) -> add 111 = 4392.\n6. Merging both blackboards resolves both conflicts: OREN unlocked Vault-Core at 14:05 UTC with 4392.\nCANDIDATE: OREN | 4392" },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'vault_audit', round: 3, role: 'Red-Team', promptChars: 917, reply: "Audit complete. No errors found:\n- Timezone & Mode: Unlock was at 14:05 UTC, after Emergency Mode activated at 13:30 UTC. (MIRA's 14:05 Server-West/UTC+1 swipe was 13:05 UTC, unrelated to the unlock.)\n- Parity: Emergency Mode requires an EVEN badge number. OREN (204) is even and eligible; MIRA (107) and TALA (319) are odd and ineligible.\n- Patch & Arithmetic: Standard passcode 4821 -> swap first/last digits (Patch v4.2) = 1824 -> reverse = 4281 -> add 111 = 4392.\nCandidate answer is CONFIRMED.\nFINAL: OREN | 4392" },

  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'cargo_ledger', round: 1, role: 'Squad 1', promptChars: 678, reply: 'CONSENSUS_CLAIMS: Base profits (rev - fuel - port tax): KESTREL=600 (900-180-120), MERLIN=590 (840-140-110), OSPREY=580 (760-90-90). Luxury surcharge (15% of gross rev if rev > 800): KESTREL -135 (=465), MERLIN -126 (=464), OSPREY 0 (=580).\nOPEN_CLUES_AND_BRIDGES: Need remaining fees, refunds, and penalties referenced in the question before declaring the highest-profit ship.\nDOUBTS_AND_CONFLICTS: None within assigned clues; OSPREY currently leads (580), but final ranking is unresolved without missing clues.' },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'cargo_ledger', round: 1, role: 'Squad 2', promptChars: 660, reply: 'CONSENSUS_CLAIMS:\n- Permit registry: MERLIN = Green-Seal; KESTREL = Blue-Seal; OSPREY = Blue-Seal.\n- Rule (Clue C): Port tax < 100 (strictly) => flat storm penalty of 140 coins.\n- Rule (Bridge Clue X): Green-Seal permit => 50% refund on luxury surcharge (only MERLIN qualifies among listed ships).\nOPEN_CLUES_AND_BRIDGES:\n- Need each ship\'s base revenue/gross profit, port tax amount, luxury surcharge amount, and any other fees/refunds/penalties.\nDOUBTS_AND_CONFLICTS:\n- None within assigned clues; net profit and winning ship cannot be determined yet without missing financial inputs.' },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'cargo_ledger', round: 2, role: 'Synthesizer', promptChars: 1039, reply: '1. Base profits and luxury surcharges (Squad 1): KESTREL = 600 - 135 = 465; MERLIN = 590 - 126 = 464; OSPREY = 580 - 0 = 580.\n2. Rule C (Squad 2, port tax < 100 => -140 storm penalty): only OSPREY (port tax 90) incurs the penalty.\n3. Rule X (Squad 2, Green-Seal => 50% luxury surcharge refund): only MERLIN (Green-Seal) gets +63 (50% of 126).\n4. KESTREL final: 465 + 0 - 0 = 465.\n5. MERLIN final: 464 + 63 - 0 = 527.\n6. OSPREY final: 580 + 0 - 140 = 440.\n7. MERLIN has the highest net profit at 527.\nCANDIDATE: MERLIN | 527' },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'cargo_ledger', round: 3, role: 'Red-Team', promptChars: 837, reply: 'Audit complete — no errors found:\n- Base profits: KESTREL 900-180-120=600, MERLIN 840-140-110=590, OSPREY 760-90-90=580.\n- Luxury surcharge (15% of gross rev if rev > 800): KESTREL -135 (=465), MERLIN -126 (=464), OSPREY 0 (=580, 760 is not > 800).\n- Rule C (port tax < 100 => -140): KESTREL (120) 0, MERLIN (110) 0, OSPREY (90 < 100) -140 (=440).\n- Rule X (Green-Seal => 50% refund on luxury surcharge): KESTREL (Blue-Seal) 0 (=465), MERLIN (Green-Seal) +63 (=527), OSPREY (Blue-Seal) 0 (=440).\nConfirmed.\nFINAL: MERLIN | 527' },

  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'reactor_relay', round: 1, role: 'Squad 1', promptChars: 653, reply: 'CONSENSUS_CLAIMS:\n- Initial pressure: 200 kPa. Valves (each used once): ALPHA (+60 kPa), BETA (-30 kPa), GAMMA (x1.5).\n- Safety Interlock Rule requires Stage 1 output <= 250 kPa.\n- Stage 1 tests: ALPHA -> 260 kPa (trips), GAMMA -> 300 kPa (trips), BETA -> 170 kPa (safe).\n- Therefore, Stage 1 valve MUST be BETA (resulting in 170 kPa).\nOPEN_CLUES_AND_BRIDGES:\n- Remaining Stage 2/3 order between ALPHA and GAMMA is unconstrained by Clues A & B.\n- Candidate orders: BETA->ALPHA->GAMMA = (170+60)*1.5 = 345 kPa; BETA->GAMMA->ALPHA = 170*1.5+60 = 315 kPa.\nDOUBTS_AND_CONFLICTS:\n- Default manual order (ALPHA->BETA->GAMMA) conflicts with Safety Interlock Rule at Stage 1 (260 > 250 kPa).' },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'reactor_relay', round: 1, role: 'Squad 2', promptChars: 660, reply: 'CONSENSUS_CLAIMS:\n- Clue C: After Stage 1 completes, ALPHA (additive) must be opened before GAMMA (multiplicative).\n- Bridge Clue X: Baseline ALPHA is +60 kPa and GAMMA is x1.5 (+50%). If BETA is opened as Stage 1, thermal coupling changes ALPHA to +30 kPa and GAMMA to x1.2 (+20%).\nOPEN_CLUES_AND_BRIDGES:\n- Missing initial pressure (kPa) before Stage 1.\n- Missing BETA\'s pressure effect and any Stage 1 selection rules/constraints.\nDOUBTS_AND_CONFLICTS:\n- No internal conflicts in Clue C or Bridge Clue X; exact Stage 1 valve and final integer kPa cannot be determined from these clues alone.' },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'reactor_relay', round: 2, role: 'Synthesizer', promptChars: 1094, reply: '1. Starting from 200 kPa (Squad 1), Stage 1 must keep pressure <= 250 kPa per the Safety Interlock.\n2. Testing Stage 1: ALPHA -> 260 kPa (trips), GAMMA -> 300 kPa (trips), BETA -> 170 kPa (safe).\n3. Thus, Stage 1 MUST be BETA, leaving pressure at 170 kPa.\n4. Per Bridge X (Squad 2), opening BETA in Stage 1 triggers thermal coupling: ALPHA becomes +30 kPa and GAMMA becomes x1.2.\n5. Per Clue C (Squad 2), after Stage 1, ALPHA must be opened before GAMMA.\n6. Stage 2 (ALPHA): 170 + 30 = 200 kPa.\n7. Stage 3 (GAMMA): 200 * 1.2 = 240 kPa.\nCANDIDATE: BETA | 240' },
  { protocol: 'helium_low_discussing_room', model: 'Gemini Helium (Low)', puzzleId: 'reactor_relay', round: 3, role: 'Red-Team', promptChars: 777, reply: 'Audit complete. No errors found across both squad blackboards:\n- Interlock constraint: Initial 200 kPa. Stage 1 MUST be <= 250 kPa. ALPHA (260) and GAMMA (300) trip; only BETA (200 - 30 = 170 kPa) is safe.\n- Bridge X: Because BETA is Stage 1, ALPHA becomes +30 kPa and GAMMA becomes x1.2 (+20%).\n- Ordering rule (Clue C): After Stage 1, ALPHA before GAMMA -> BETA -> ALPHA -> GAMMA.\n- Arithmetic: 170 + 30 = 200 kPa; 200 * 1.2 = 240 kPa.\nCandidate answer confirmed.\nFINAL: BETA | 240' },
];

const puzzleMap = new Map(PILOT_PUZZLES.map((p) => [p.id, p]));
const protocols = ['carbon_high_solo', 'helium_low_linear_chat', 'helium_low_discussing_room'];
const summaries = {};

for (const proto of protocols) {
  const rows = CALLS.filter((c) => c.protocol === proto);
  let promptChars = 0;
  let replyChars = 0;
  const maxRoundByPuzzle = new Map();
  const finalByPuzzle = {};

  for (const r of rows) {
    promptChars += r.promptChars;
    replyChars += r.reply.length;
    const prevMax = maxRoundByPuzzle.get(r.puzzleId) ?? 0;
    if (r.round > prevMax) maxRoundByPuzzle.set(r.puzzleId, r.round);
    if (r.reply.includes('FINAL:')) {
      const p = puzzleMap.get(r.puzzleId);
      finalByPuzzle[r.puzzleId] = p.check(r.reply);
    }
  }

  const passed = Object.values(finalByPuzzle).filter((x) => x.passed).length;
  const estIn = Math.round(promptChars / 3.8);
  const estOut = Math.round(replyChars / 3.8);
  const serialRounds =
    Array.from(maxRoundByPuzzle.values()).reduce((a, b) => a + b, 0) /
    Math.max(1, maxRoundByPuzzle.size);

  summaries[proto] = {
    model: rows[0].model,
    callsTotal: rows.length,
    callsPerPuzzle: rows.length / 3,
    serialRoundsPerPuzzle: serialRounds,
    passed,
    totalPuzzles: 3,
    accuracy: Number((passed / 3).toFixed(4)),
    promptChars,
    replyChars,
    estInputTokens: estIn,
    estOutputTokens: estOut,
    estTotalTokens: estIn + estOut,
    perPuzzle: finalByPuzzle,
  };
}

const carbonTok = summaries.carbon_high_solo.estTotalTokens;
const linTok = summaries.helium_low_linear_chat.estTotalTokens;
const drTok = summaries.helium_low_discussing_room.estTotalTokens;

const out = {
  note: 'Real live subagent runs executed inside Antigravity. Subagent API does not return billing token counters or USD prices, so tokens are estimated from exact prompt+reply characters (chars / 3.8) and cost comparisons are reported via price-multiplier break-even thresholds.',
  puzzles: PILOT_PUZZLES.map((p) => ({
    id: p.id,
    title: p.title,
    groundTruth: p.groundTruth,
    surfaceTrap: p.surfaceTrap,
    missingBridgeTrap: p.missingBridgeTrap,
  })),
  summaries,
  tokenRatioVsCarbon: {
    linearChatOverCarbon: Number((linTok / carbonTok).toFixed(2)),
    discussingRoomOverCarbon: Number((drTok / carbonTok).toFixed(2)),
    discussingRoomOverLinear: Number((drTok / linTok).toFixed(2)),
  },
  breakEvenPriceMultiplier: {
    note: 'If Carbon High costs >= X times more per token than Helium Low, then the 4x Helium Low protocol is cheaper overall.',
    linearChatBreakEvenX: Number((linTok / carbonTok).toFixed(2)),
    discussingRoomBreakEvenX: Number((drTok / carbonTok).toFixed(2)),
  },
  calls: CALLS.map((c) => ({
    ...c,
    replyChars: c.reply.length,
    estInputTokens: Math.round(c.promptChars / 3.8),
    estOutputTokens: estimateTokens(c.reply),
  })),
};

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2), 'utf8');
console.log('Saved Exp 14 log to', OUT_PATH);
console.log('Summaries:', JSON.stringify(summaries, null, 2));
console.log('Break-even X (Carbon/Helium per-token price ratio):', out.breakEvenPriceMultiplier);
