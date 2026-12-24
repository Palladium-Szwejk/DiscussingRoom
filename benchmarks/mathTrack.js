/**
 * Track 1: Hard, 100% original, machine-verified math & combinatorial tasks.
 * Every instance has a mathematically UNIQUE exact/optimal solution verified
 * by exhaustive solvers in `benchmarks/verifyBenchmarks.js`.
 */

export const M2_EDGES = [
  // [from, to, cost, fuel, heat, boost]
  [0, 1, 6, 2, 5, false],
  [0, 2, 5, 2, 6, true],
  [0, 3, 8, 3, 3, false],
  [1, 4, 4, 2, 5, true],
  [1, 5, 7, 2, 2, false],
  [2, 4, 4, 2, 4, false],
  [2, 6, 5, 3, 6, false],
  [2, 5, 9, 2, 2, false],
  [3, 5, 6, 2, 1, false],
  [3, 6, 7, 2, 4, true],
  [3, 7, 11, 3, 2, false],
  [4, 8, 4, 2, 4, false],
  [4, 9, 6, 2, 5, true],
  [4, 5, 5, 1, 1, false],
  [5, 7, 5, 2, 3, false],
  [5, 8, 6, 2, 4, false],
  [5, 9, 4, 2, 2, true],
  [6, 8, 5, 2, 5, false],
  [6, 10, 8, 2, 6, false],
  [7, 9, 5, 2, 3, false],
  [7, 11, 9, 3, 4, false],
  [8, 10, 6, 2, 4, false],
  [8, 11, 5, 2, 6, true],
  [8, 12, 10, 2, 5, false],
  [9, 11, 4, 2, 3, false],
  [9, 12, 6, 2, 5, false],
  [10, 13, 5, 2, 3, false],
  [11, 13, 4, 2, 4, false],
  [12, 13, 3, 2, 2, false],
  [10, 12, 4, 1, 2, false],
];

export const M2_MAX_FUEL = 11;
export const M2_MAX_HEAT = 12;

function formatM2Edges(edges) {
  return edges
    .map(([u, v, c, f, h, b]) => `(${u}->${v}: cost=${c}, fuel=${f}, heat=${h}${b ? ', BOOST' : ''})`)
    .join('\n');
}

export const MATH_TASKS = [
  {
    id: 'M1_perm9_coupled',
    track: 'math',
    verifierMode: 'math',
    title: 'Coupled 9-Permutation Nonlinear Grid',
    totalConstraints: 11,
    referenceAnswer: { x: [7, 2, 9, 4, 8, 1, 5, 6, 3] },
    compactSpec: `Find the UNIQUE permutation x = [x1, x2, x3, x4, x5, x6, x7, x8, x9] of {1,2,3,4,5,6,7,8,9} satisfying ALL 11 constraints:
C1: x1 + x2 + x3 = 18
C2: x1 * x3 - x2 = 61
C3: x2 < x1 < x3
C4: x4 + x5 + x6 = 13
C5: x4 * x5 - x6 = 31
C6: x7 + x8 + x9 = 14
C7: x7 * x8 + x9 = 33
C8: x1 + x4 + x7 = 16
C9: x2 + x5 + x8 = 16
C10: x3 + x6 + x9 = 13
C11: x1 + x5 + x9 = 18
Return strictly a JSON code block: \`\`\`json\n{"x":[x1,x2,x3,x4,x5,x6,x7,x8,x9]}\n\`\`\``,
    fullPrompt: `Solve this exact constraint satisfaction puzzle (no tools/files):
Find the UNIQUE permutation x = [x1, x2, x3, x4, x5, x6, x7, x8, x9] of the integers {1,2,3,4,5,6,7,8,9} (each digit used exactly once) satisfying ALL 11 constraints:
- C1: x1 + x2 + x3 = 18
- C2: x1 * x3 - x2 = 61
- C3: x2 < x1 < x3
- C4: x4 + x5 + x6 = 13
- C5: x4 * x5 - x6 = 31
- C6: x7 + x8 + x9 = 14
- C7: x7 * x8 + x9 = 33
- C8: x1 + x4 + x7 = 16
- C9: x2 + x5 + x8 = 16
- C10: x3 + x6 + x9 = 13
- C11: x1 + x5 + x9 = 18

Verify every single constraint carefully before answering.
End with strictly a JSON code block:
\`\`\`json
{"x":[x1,x2,x3,x4,x5,x6,x7,x8,x9]}
\`\`\``,
    scoutSlices: [
      `You are Scout 1 analyzing ONLY the row constraints of a permutation x1..x9 of {1..9} (each digit used once):
- C1: x1 + x2 + x3 = 18
- C2: x1 * x3 - x2 = 61
- C3: x2 < x1 < x3
- C4: x4 + x5 + x6 = 13
- C5: x4 * x5 - x6 = 31
- C6: x7 + x8 + x9 = 14
- C7: x7 * x8 + x9 = 33
Enumerate all valid candidate triples for (x1,x2,x3), (x4,x5,x6), and (x7,x8,x9). Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m1_rows","kind":"candidates","summary":"exact valid row triples for rows 1, 2, 3","deps":[],"evidenceRefs":["C1..C7"]}]}
\`\`\``,
      `You are Scout 2 analyzing ONLY the column & diagonal constraints of a permutation x1..x9 of {1..9} (each digit used once):
- C8: x1 + x4 + x7 = 16
- C9: x2 + x5 + x8 = 16
- C10: x3 + x6 + x9 = 13
- C11: x1 + x5 + x9 = 18
Also check parity/sum invariants (total sum of 1..9 is 45). Identify tight bounds on x3, x6, x9 and x1, x5, x9. Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m1_cols","kind":"invariants","summary":"tight bounds and parity/sum constraints for cols & diag","deps":[],"evidenceRefs":["C8..C11"]}]}
\`\`\``,
    ],
    verify(cand) {
      const arr = cand?.x;
      if (!Array.isArray(arr) || arr.length !== 9) {
        return { passed: false, passedCount: 0, totalCount: 11, failedDetails: ['Missing array x of length 9.'] };
      }
      const nums = arr.map(Number);
      const unique = new Set(nums);
      const isPerm =
        nums.every((n) => Number.isInteger(n) && n >= 1 && n <= 9) && unique.size === 9;
      const [x1, x2, x3, x4, x5, x6, x7, x8, x9] = nums;
      const checks = [
        ['C1: x1+x2+x3=18', x1 + x2 + x3 === 18, `got ${x1 + x2 + x3}`],
        ['C2: x1*x3-x2=61', x1 * x3 - x2 === 61, `got ${x1 * x3 - x2}`],
        ['C3: x2<x1<x3', x2 < x1 && x1 < x3, `got ${x2},${x1},${x3}`],
        ['C4: x4+x5+x6=13', x4 + x5 + x6 === 13, `got ${x4 + x5 + x6}`],
        ['C5: x4*x5-x6=31', x4 * x5 - x6 === 31, `got ${x4 * x5 - x6}`],
        ['C6: x7+x8+x9=14', x7 + x8 + x9 === 14, `got ${x7 + x8 + x9}`],
        ['C7: x7*x8+x9=33', x7 * x8 + x9 === 33, `got ${x7 * x8 + x9}`],
        ['C8: x1+x4+x7=16', x1 + x4 + x7 === 16, `got ${x1 + x4 + x7}`],
        ['C9: x2+x5+x8=16', x2 + x5 + x8 === 16, `got ${x2 + x5 + x8}`],
        ['C10: x3+x6+x9=13', x3 + x6 + x9 === 13, `got ${x3 + x6 + x9}`],
        ['C11: x1+x5+x9=18', x1 + x5 + x9 === 18, `got ${x1 + x5 + x9}`],
      ];
      const failedDetails = [];
      if (!isPerm) failedDetails.push(`x=${JSON.stringify(nums)} is NOT a valid permutation of 1..9`);
      let passedCount = 0;
      for (const [label, ok, msg] of checks) {
        if (ok) passedCount += 1;
        else failedDetails.push(`${label} FAILED (${msg})`);
      }
      return {
        passed: isPerm && passedCount === checks.length,
        passedCount: isPerm ? passedCount : Math.min(passedCount, 10),
        totalCount: checks.length,
        failedDetails,
      };
    },
  },

  {
    id: 'M2_state_routing_14',
    track: 'math',
    verifierMode: 'math',
    title: '14-Node State-Dependent Shortest Path (Cooling Toll + Boost Heat)',
    totalConstraints: 5,
    referenceAnswer: { path: [0, 1, 5, 9, 11, 13], totalCost: 61 },
    compactSpec: `Find the UNIQUE minimum-cost valid path from node 0 to node 13.
Rules:
- Start at node 0 with fuel=0, heat=0, cooled=false, prevBoost=false.
- Total fuel MUST be <= ${M2_MAX_FUEL}.
- If prevBoost is true, the IMMEDIATELY next edge's effective heat = 2 * heat. Otherwise effective heat = heat.
- After adding effective heat, heat MUST be <= ${M2_MAX_HEAT} (checked BEFORE any cooling reset!).
- Entering node 5 resets heat = 0 and sets cooled = true permanently.
- If cooled is ALREADY true when traversing an edge whose destination to >= 10, add +18 toll to that edge's cost (toll applies to EVERY subsequent edge with to >= 10!).
Edges:
${formatM2Edges(M2_EDGES)}
Return strictly a JSON code block: \`\`\`json\n{"path":[0,...,13],"totalCost":INT}\n\`\`\``,
    fullPrompt: `Solve this exact state-dependent shortest-path optimization problem (no tools/files):
Find the UNIQUE minimum-cost valid path from node 0 to node 13.

State & Transition Rules (start: node=0, fuel=0, heat=0, cooled=false, prevBoost=false, cost=0):
1. Fuel limit: total cumulative fuel <= ${M2_MAX_FUEL}.
2. Boost heat doubling: if the IMMEDIATELY preceding edge had BOOST, the current edge's effective heat is \`2 * edge.heat\`. Otherwise it is \`edge.heat\`.
3. Heat limit: \`newHeat = heat + effectiveHeat\` MUST satisfy \`newHeat <= ${M2_MAX_HEAT}\` at EVERY step (checked BEFORE cooling reset).
4. Cooling node 5: when entering node \`5\`, set \`newHeat = 0\` and \`cooled = true\` permanently for the rest of the trip.
5. Cooling toll penalty: whenever \`cooled === true\` and you take an edge with destination \`to >= 10\`, add \`+18\` toll to that edge's cost. (Applies to EVERY such edge, e.g., entering 11 AND entering 13 adds +18 twice = +36!)

Directed Edges (from->to: cost, fuel, heat[, BOOST]):
${formatM2Edges(M2_EDGES)}

Return strictly a JSON code block:
\`\`\`json
{"path":[0,...,13],"totalCost":INT}
\`\`\``,
    scoutSlices: [
      `You are Scout 1 exploring ONLY paths that DO NOT visit cooling node 5 (start 0, max fuel=${M2_MAX_FUEL}, max heat=${M2_MAX_HEAT}, BOOST doubles NEXT edge's heat).
Edges:
${formatM2Edges(M2_EDGES.filter((e) => e[0] !== 5 && e[1] !== 5))}
Determine rigorously whether ANY path avoiding node 5 can reach node 13 without exceeding heat=${M2_MAX_HEAT} or fuel=${M2_MAX_FUEL}. Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m2_no_cool","kind":"feasibility","summary":"exact feasibility finding for paths avoiding node 5 (cite heat/fuel bottlenecks)","deps":[],"evidenceRefs":["no-node-5"]}]}
\`\`\``,
      `You are Scout 2 exploring ONLY paths that PASS THROUGH cooling node 5 (entering 5 resets heat to 0, sets cooled=true permanently; thereafter EVERY edge with to>=10 adds +18 toll! Max fuel=${M2_MAX_FUEL}, max heat=${M2_MAX_HEAT}, BOOST doubles NEXT edge's heat).
Edges:
${formatM2Edges(M2_EDGES)}
List candidate routes through node 5, check heat/fuel/boost rules step-by-step, and compute exact totalCost including ALL +18 tolls. Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m2_via_cool","kind":"candidates","summary":"best valid paths via node 5 with step-by-step heat/fuel/toll costs","deps":[],"evidenceRefs":["node-5-toll"]}]}
\`\`\``,
    ],
    verify(cand) {
      const p = cand?.path;
      const claimedCost = cand?.totalCost;
      if (!Array.isArray(p) || p.length < 2 || p[0] !== 0 || p[p.length - 1] !== 13) {
        return {
          passed: false,
          passedCount: 0,
          totalCount: 5,
          failedDetails: ['Path must be an array starting at 0 and ending at 13.'],
        };
      }
      const edgeMap = new Map();
      for (const [u, v, c, f, h, b] of M2_EDGES) {
        edgeMap.set(`${u}->${v}`, { cost: c, fuel: f, heat: h, boost: b });
      }
      let fuel = 0;
      let heat = 0;
      let cooled = false;
      let prevBoost = false;
      let cost = 0;
      const failedDetails = [];
      let edgesOk = true;
      let heatOk = true;

      for (let i = 0; i < p.length - 1; i += 1) {
        const u = p[i];
        const v = p[i + 1];
        const e = edgeMap.get(`${u}->${v}`);
        if (!e) {
          edgesOk = false;
          failedDetails.push(`Invalid edge ${u}->${v}`);
          break;
        }
        fuel += e.fuel;
        const effHeat = prevBoost ? e.heat * 2 : e.heat;
        heat += effHeat;
        if (heat > M2_MAX_HEAT) {
          heatOk = false;
          failedDetails.push(`Heat exceeded at ${u}->${v}: heat=${heat} > ${M2_MAX_HEAT}${prevBoost ? ' (BOOST doubled)' : ''}`);
        }
        if (v === 5) {
          heat = 0;
          cooled = true;
        }
        const toll = cooled && v >= 10 ? 18 : 0;
        cost += e.cost + toll;
        prevBoost = e.boost;
      }

      const fuelOk = fuel <= M2_MAX_FUEL;
      if (!fuelOk) failedDetails.push(`Fuel exceeded: ${fuel} > ${M2_MAX_FUEL}`);
      const costMatch = Number(claimedCost) === cost;
      if (!costMatch) failedDetails.push(`Claimed totalCost=${claimedCost}, actual computed cost=${cost}`);
      const optimalOk = edgesOk && heatOk && fuelOk && cost === 61;
      if (edgesOk && heatOk && fuelOk && cost !== 61) {
        failedDetails.push(`Valid path has cost=${cost}, NOT optimal minimum (lower valid path exists).`);
      }

      const passedCount =
        (edgesOk ? 1 : 0) +
        (heatOk ? 1 : 0) +
        (fuelOk ? 1 : 0) +
        (costMatch ? 1 : 0) +
        (optimalOk ? 1 : 0);

      return {
        passed: passedCount === 5,
        passedCount,
        totalCount: 5,
        failedDetails,
      };
    },
  },

  {
    id: 'M3_crypt_tuple6',
    track: 'math',
    verifierMode: 'math',
    title: '6-Distinct-Integer Coupled Nonlinear System (No 2-Var Giveaway)',
    totalConstraints: 9,
    referenceAnswer: { a: 11, b: 4, c: 9, d: 3, e: 10, f: 6 },
    compactSpec: `Find the UNIQUE tuple of 6 DISTINCT integers (a, b, c, d, e, f) in {1..12} satisfying ALL 9 constraints:
E1: a + b + c = 24
E2: b + c = 13
E3: d + e + f = 19
E4: a*b - c*d = 17
E5: b*e + c = 49
E6: a + d = e + b
E7: e*f - a*d = 27
E8: a*d - b*f = 9
E9: c - d = 6 and (a + e) % 3 == 0
Return strictly a JSON code block: \`\`\`json\n{"a":INT,"b":INT,"c":INT,"d":INT,"e":INT,"f":INT}\n\`\`\``,
    fullPrompt: `Solve this exact nonlinear integer system (no tools/files):
Find the UNIQUE 6 DISTINCT integers (a, b, c, d, e, f) chosen from {1, 2, ..., 12} satisfying ALL 9 constraints:
- E1: a + b + c = 24
- E2: b + c = 13
- E3: d + e + f = 19
- E4: a * b - c * d = 17
- E5: b * e + c = 49
- E6: a + d = e + b
- E7: e * f - a * d = 27
- E8: a * d - b * f = 9
- E9: c - d = 6 AND (a + e) is divisible by 3

Double-check distinctness, bounds 1..12, and all 9 equations before answering.
Return strictly a JSON code block:
\`\`\`json
{"a":INT,"b":INT,"c":INT,"d":INT,"e":INT,"f":INT}
\`\`\``,
    scoutSlices: [
      `You are Scout 1 analyzing ONLY linear constraints on 6 DISTINCT integers (a,b,c,d,e,f) in {1..12}:
- E1: a + b + c = 24
- E2: b + c = 13
- E3: d + e + f = 19
- E6: a + d = e + b
- E9: c - d = 6 AND (a + e) % 3 == 0
Derive the exact forced value(s) and parametrize all remaining variables cleanly in terms of 1 free variable (e.g., d or b). Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m3_linear","kind":"parameterization","summary":"exact value of a and linear parameterization of b,c,e,f in terms of one variable","deps":[],"evidenceRefs":["E1,E2,E3,E6,E9"]}]}
\`\`\``,
      `You are Scout 2 analyzing ONLY the nonlinear constraints on 6 DISTINCT integers (a,b,c,d,e,f) in {1..12}:
- E4: a * b - c * d = 17
- E5: b * e + c = 49
- E7: e * f - a * d = 27
- E8: a * d - b * f = 9
Note also: adding E7+E8 yields e*f - b*f = f*(e - b) = 36! List factorizations and constraints on (b,e,f) and (a,d). Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m3_nonlinear","kind":"factorization","summary":"exact factor constraints from E4,E5,E7,E8 including f*(e-b)=36","deps":[],"evidenceRefs":["E4,E5,E7,E8"]}]}
\`\`\``,
    ],
    verify(cand) {
      const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
      if (!cand || keys.some((k) => cand[k] === undefined)) {
        return { passed: false, passedCount: 0, totalCount: 9, failedDetails: ['Missing one or more of a,b,c,d,e,f.'] };
      }
      const a = Number(cand.a), b = Number(cand.b), c = Number(cand.c);
      const d = Number(cand.d), e = Number(cand.e), f = Number(cand.f);
      const arr = [a, b, c, d, e, f];
      const validSet =
        arr.every((v) => Number.isInteger(v) && v >= 1 && v <= 12) && new Set(arr).size === 6;
      const checks = [
        ['E1: a+b+c=24', a + b + c === 24, `got ${a + b + c}`],
        ['E2: b+c=13', b + c === 13, `got ${b + c}`],
        ['E3: d+e+f=19', d + e + f === 19, `got ${d + e + f}`],
        ['E4: a*b-c*d=17', a * b - c * d === 17, `got ${a * b - c * d}`],
        ['E5: b*e+c=49', b * e + c === 49, `got ${b * e + c}`],
        ['E6: a+d=e+b', a + d === e + b, `got ${a + d} vs ${e + b}`],
        ['E7: e*f-a*d=27', e * f - a * d === 27, `got ${e * f - a * d}`],
        ['E8: a*d-b*f=9', a * d - b * f === 9, `got ${a * d - b * f}`],
        ['E9: c-d=6 & (a+e)%3=0', c - d === 6 && (a + e) % 3 === 0, `got c-d=${c - d}, a+e=${a + e}`],
      ];
      const failedDetails = [];
      if (!validSet) failedDetails.push(`Values ${JSON.stringify(arr)} must be 6 DISTINCT integers in 1..12.`);
      let passedCount = 0;
      for (const [label, ok, msg] of checks) {
        if (ok) passedCount += 1;
        else failedDetails.push(`${label} FAILED (${msg})`);
      }
      return {
        passed: validSet && passedCount === checks.length,
        passedCount: validSet ? passedCount : Math.min(passedCount, 8),
        totalCount: checks.length,
        failedDetails,
      };
    },
  },

  {
    id: 'M4_ops_override_ledger',
    track: 'math',
    verifierMode: 'math',
    title: '6-Plant Operations Ledger (12 Coupled Rules + 3 Non-Adjacent Errata)',
    totalConstraints: 7,
    referenceAnswer: {
      scores: {
        ALPHA: 634,
        BETA: 607,
        GAMMA: 681,
        DELTA: 621,
        EPSILON: 759,
        ZETA: 749,
      },
      topPlant: 'EPSILON',
    },
    compactSpec: `Compute the EXACT integer net score for all 6 plants and identify \`topPlant\` (highest net score).
Plants (baseOut, energy, emissions, zone, badge):
- ALPHA:   baseOut=1000, energy=210, emissions=85,  zone=NORTH, badge=STANDARD
- BETA:    baseOut=1120, energy=280, emissions=100, zone=NORTH, badge=GREEN
- GAMMA:   baseOut=980,  energy=195, emissions=79,  zone=SOUTH, badge=GREEN
- DELTA:   baseOut=1050, energy=245, emissions=101, zone=SOUTH, badge=WAIVER
- EPSILON: baseOut=1090, energy=225, emissions=92,  zone=EAST,  badge=STANDARD
- ZETA:    baseOut=1030, energy=205, emissions=80,  zone=EAST,  badge=GREEN

Formula: net = raw - (carbonFee - rebate) - peakSurcharge - gridPenalty + gridBonus + effCredit
Rules + Errata:
1. raw = baseOut - energy.
2. carbonFee = emissions >= 80 ? Math.round(emissions * 1.65) : Math.floor(emissions * 1.2).
3. peakSurcharge = energy > 220 ? Math.round((energy - 220) * 1.4) : 0.
4. Zone grid rule: if a zone has ANY plant with emissions >= 100, every plant in that zone incurs gridPenalty = 40 (except WAIVER badge pays 0). Otherwise every plant in that zone gets gridBonus = +25.
5. Efficiency credit: if (baseOut / energy) >= 4.5, effCredit = Math.floor((baseOut - 4 * energy) * 0.15), else 0.
6. Erratum E1: for GREEN plants with emissions STRICTLY > 80, rebate = Math.floor(carbonFee * 0.25) (else 0). Note: ZETA has emissions=80, so rebate=0!
7. Erratum E2: WAIVER badge halves peakSurcharge using Math.floor(peakSurcharge * 0.5).
8. Erratum E3: in NORTH zone only, backup batteries reduce gridPenalty from 40 to 25 ONLY for plants with baseOut >= 1050.

Return strictly JSON:
\`\`\`json
{"scores":{"ALPHA":INT,"BETA":INT,"GAMMA":INT,"DELTA":INT,"EPSILON":INT,"ZETA":INT},"topPlant":"NAME"}
\`\`\``,
    fullPrompt: `Compute the EXACT integer net score for each of 6 industrial plants and identify the highest-scoring plant (no tools/files).

Plant Data Table:
- ALPHA:   baseOut=1000, energy=210, emissions=85,  zone=NORTH, badge=STANDARD
- BETA:    baseOut=1120, energy=280, emissions=100, zone=NORTH, badge=GREEN
- GAMMA:   baseOut=980,  energy=195, emissions=79,  zone=SOUTH, badge=GREEN
- DELTA:   baseOut=1050, energy=245, emissions=101, zone=SOUTH, badge=WAIVER
- EPSILON: baseOut=1090, energy=225, emissions=92,  zone=EAST,  badge=STANDARD
- ZETA:    baseOut=1030, energy=205, emissions=80,  zone=EAST,  badge=GREEN

Base Policy Rules:
- R1: raw = baseOut - energy.
- R2: carbonFee = emissions >= 80 ? Math.round(emissions * 1.65) : Math.floor(emissions * 1.2).
- R3: peakSurcharge = energy > 220 ? Math.round((energy - 220) * 1.4) : 0.
- R4: Shared Grid Rule: if ANY plant in a zone has emissions >= 100, EVERY plant in that zone pays gridPenalty = 40 (unless exempt below); otherwise EVERY plant in that zone receives gridBonus = +25.
- R5: Efficiency Credit: if baseOut / energy >= 4.5, add effCredit = Math.floor((baseOut - 4 * energy) * 0.15).
- R6: Net Formula: net = raw - (carbonFee - rebate) - peakSurcharge - gridPenalty + gridBonus + effCredit.

Addendum & Errata (apply in addition to / overriding base rules):
- Erratum E1 (Green Rebate): GREEN plants with emissions STRICTLY GREATER than 80 receive rebate = Math.floor(carbonFee * 0.25). Otherwise rebate = 0.
- Erratum E2 (Waiver Relief): WAIVER badge reduces peakSurcharge to Math.floor(peakSurcharge * 0.5) AND sets gridPenalty = 0.
- Erratum E3 (North Battery Override): In zone NORTH only, gridPenalty is reduced from 40 to 25 ONLY for plants with baseOut >= 1050.

Double-check every rounding operation (Math.round vs Math.floor) and strict vs inclusive inequalities.
Return strictly a JSON code block:
\`\`\`json
{"scores":{"ALPHA":INT,"BETA":INT,"GAMMA":INT,"DELTA":INT,"EPSILON":INT,"ZETA":INT},"topPlant":"NAME"}
\`\`\``,
    scoutSlices: [
      `You are Scout 1 computing ONLY raw, carbonFee (R2), and peakSurcharge (R3) BEFORE errata for these 6 plants (no tools/files):
- ALPHA:   baseOut=1000, energy=210, emissions=85,  zone=NORTH, badge=STANDARD
- BETA:    baseOut=1120, energy=280, emissions=100, zone=NORTH, badge=GREEN
- GAMMA:   baseOut=980,  energy=195, emissions=79,  zone=SOUTH, badge=GREEN
- DELTA:   baseOut=1050, energy=245, emissions=101, zone=SOUTH, badge=WAIVER
- EPSILON: baseOut=1090, energy=225, emissions=92,  zone=EAST,  badge=STANDARD
- ZETA:    baseOut=1030, energy=205, emissions=80,  zone=EAST,  badge=GREEN
Rules: raw=baseOut-energy; carbonFee = emissions>=80 ? Math.round(emissions*1.65) : Math.floor(emissions*1.2); peakSurcharge = energy>220 ? Math.round((energy-220)*1.4) : 0.
Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m4_base_fees","kind":"table","summary":"exact raw, carbonFee, base peakSurcharge per plant","deps":[],"evidenceRefs":["R1..R3"]}]}
\`\`\``,
      `You are Scout 2 computing ONLY zone grid penalties/bonuses (R4) and efficiency credits (R5) BEFORE errata for these 6 plants (no tools/files):
- ALPHA:   baseOut=1000, energy=210, emissions=85,  zone=NORTH, badge=STANDARD
- BETA:    baseOut=1120, energy=280, emissions=100, zone=NORTH, badge=GREEN
- GAMMA:   baseOut=980,  energy=195, emissions=79,  zone=SOUTH, badge=GREEN
- DELTA:   baseOut=1050, energy=245, emissions=101, zone=SOUTH, badge=WAIVER
- EPSILON: baseOut=1090, energy=225, emissions=92,  zone=EAST,  badge=STANDARD
- ZETA:    baseOut=1030, energy=205, emissions=80,  zone=EAST,  badge=GREEN
Rules: R4 (if ANY plant in zone has emissions>=100 -> gridPenalty=40 for all in zone, else gridBonus=+25); R5 (if baseOut/energy>=4.5 -> effCredit=Math.floor((baseOut-4*energy)*0.15)).
Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m4_grid_eff","kind":"table","summary":"zone emissions>=100 flags, base gridPenalty/gridBonus, and effCredit per plant","deps":[],"evidenceRefs":["R4..R5"]}]}
\`\`\``,
      `You are Scout 3 auditing ONLY Errata E1, E2, E3 and strict-vs-inclusive boundary traps (no tools/files):
- ALPHA:   baseOut=1000, energy=210, emissions=85,  zone=NORTH, badge=STANDARD
- BETA:    baseOut=1120, energy=280, emissions=100, zone=NORTH, badge=GREEN
- GAMMA:   baseOut=980,  energy=195, emissions=79,  zone=SOUTH, badge=GREEN
- DELTA:   baseOut=1050, energy=245, emissions=101, zone=SOUTH, badge=WAIVER
- EPSILON: baseOut=1090, energy=225, emissions=92,  zone=EAST,  badge=STANDARD
- ZETA:    baseOut=1030, energy=205, emissions=80,  zone=EAST,  badge=GREEN
Errata: E1 (GREEN & emissions STRICTLY > 80 -> rebate = Math.floor(carbonFee*0.25)); E2 (WAIVER -> peakSurcharge = Math.floor(peakSurcharge*0.5) & gridPenalty=0); E3 (NORTH only -> gridPenalty 40->25 ONLY if baseOut>=1050).
Return strictly JSON:
\`\`\`json
{"cards":[{"id":"m4_errata","kind":"overrides","summary":"exact rebate/waiver/battery overrides and boundary traps (e.g. ZETA=80, ALPHA<1050)","deps":[],"evidenceRefs":["E1..E3"]}]}
\`\`\``,
    ],
    verify(cand) {
      const expected = computeM4Reference();
      const scores = cand?.scores;
      if (!scores || typeof scores !== 'object') {
        return { passed: false, passedCount: 0, totalCount: 7, failedDetails: ['Missing scores object.'] };
      }
      const failedDetails = [];
      let passedCount = 0;
      for (const [plantId, expVal] of Object.entries(expected.scores)) {
        const got = Number(scores[plantId]);
        if (got === expVal) passedCount += 1;
        else failedDetails.push(`${plantId}: got ${scores[plantId]}, expected ${expVal}`);
      }
      const gotTop = String(cand.topPlant || '').toUpperCase();
      if (gotTop === expected.topPlant) passedCount += 1;
      else failedDetails.push(`topPlant: got ${cand.topPlant}, expected ${expected.topPlant}`);
      return {
        passed: passedCount === 7,
        passedCount,
        totalCount: 7,
        failedDetails,
      };
    },
  },
];

export const M4_PLANTS = [
  { id: 'ALPHA', baseOut: 1000, energy: 210, emissions: 85, zone: 'NORTH', badge: 'STANDARD' },
  { id: 'BETA', baseOut: 1120, energy: 280, emissions: 100, zone: 'NORTH', badge: 'GREEN' },
  { id: 'GAMMA', baseOut: 980, energy: 195, emissions: 79, zone: 'SOUTH', badge: 'GREEN' },
  { id: 'DELTA', baseOut: 1050, energy: 245, emissions: 101, zone: 'SOUTH', badge: 'WAIVER' },
  { id: 'EPSILON', baseOut: 1090, energy: 225, emissions: 92, zone: 'EAST', badge: 'STANDARD' },
  { id: 'ZETA', baseOut: 1030, energy: 205, emissions: 80, zone: 'EAST', badge: 'GREEN' },
];

export function computeM4Reference() {
  const zoneOver100 = new Set();
  for (const p of M4_PLANTS) if (p.emissions >= 100) zoneOver100.add(p.zone);
  const scores = {};
  for (const p of M4_PLANTS) {
    const raw = p.baseOut - p.energy;
    const fee = p.emissions >= 80 ? Math.round(p.emissions * 1.65) : Math.floor(p.emissions * 1.2);
    const rebate = p.badge === 'GREEN' && p.emissions > 80 ? Math.floor(fee * 0.25) : 0;
    let peak = p.energy > 220 ? Math.round((p.energy - 220) * 1.4) : 0;
    if (p.badge === 'WAIVER') peak = Math.floor(peak * 0.5);
    let gridPenalty = 0;
    let gridBonus = 0;
    if (zoneOver100.has(p.zone)) {
      if (p.badge === 'WAIVER') gridPenalty = 0;
      else if (p.zone === 'NORTH' && p.baseOut >= 1050) gridPenalty = 25;
      else gridPenalty = 40;
    } else {
      gridBonus = 25;
    }
    const eff = p.baseOut / p.energy >= 4.5 ? Math.floor((p.baseOut - 4 * p.energy) * 0.15) : 0;
    scores[p.id] = raw - (fee - rebate) - peak - gridPenalty + gridBonus + eff;
  }
  const topPlant = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  return { scores, topPlant };
}
