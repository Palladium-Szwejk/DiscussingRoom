/**
 * Procedural unknown ProblemGraph generator (Browser- and Node-compatible).
 * Produces randomized multi-branch synthesis problems with scarce peripheral
 * bridges, 1-3 deceptive high-salience false traps, and distractors so RL agents
 * never know the problem structure in advance.
 */

import { createRng } from './rng.js';
import { computeRootPremiseCounts } from './problemGraph.js';

function randRange(rng, min, max) {
  return min + (max - min) * rng.next();
}

export function generateProceduralProblemGraph(seed = 1, difficulty = 'standard') {
  const rng = createRng(seed);
  const nodes = [];

  const numBranches = difficulty === 'hard' ? rng.int(3, 4) : rng.int(2, 4);
  const numBridges = rng.int(1, 2);
  const numTraps = difficulty === 'hard' ? rng.int(2, 3) : rng.int(1, 3);
  const numDistractors = rng.int(2, 4);

  const coreBranches = [];
  const branchD2 = [];

  // 1. Core branches: B0_1 -> B0_2, ...
  for (let b = 0; b < numBranches; b += 1) {
    const br = `B${b}`;
    coreBranches.push(br);
    const angle = (2 * Math.PI * b) / numBranches - Math.PI * 0.75;
    const id1 = `${br}_1`;
    const id2 = `${br}_2`;
    nodes.push({
      id: id1,
      label: `${id1} 线索`,
      branch: br,
      depth: 1,
      truth: true,
      relevance: 'core',
      baseDiscovery: Number(randRange(rng, 0.11, 0.16).toFixed(3)),
      salience: Number(randRange(rng, 0.56, 0.66).toFixed(3)),
      recipes: [],
      deriveProb: 0,
      partialProb: 0,
      layout: {
        x: Number((0.5 + 0.36 * Math.cos(angle)).toFixed(3)),
        y: Number((0.5 + 0.36 * Math.sin(angle)).toFixed(3)),
      },
    });
    nodes.push({
      id: id2,
      label: `${id2} 推导`,
      branch: br,
      depth: 2,
      truth: true,
      relevance: 'core',
      baseDiscovery: 0,
      salience: Number(randRange(rng, 0.68, 0.76).toFixed(3)),
      recipes: [[id1]],
      deriveProb: Number(randRange(rng, 0.38, 0.48).toFixed(3)),
      partialProb: 0,
      layout: {
        x: Number((0.5 + 0.22 * Math.cos(angle)).toFixed(3)),
        y: Number((0.5 + 0.22 * Math.sin(angle)).toFixed(3)),
      },
    });
    branchD2.push(id2);
  }

  // 2. Scarce peripheral bridge clues (low salience so bounded memory easily drops them)
  coreBranches.push('X');
  const bridges = [];
  for (let x = 0; x < numBridges; x += 1) {
    const xId = `X${x}`;
    bridges.push(xId);
    const angle = Math.PI * 0.5 + x * 0.6;
    nodes.push({
      id: xId,
      label: `${xId} 桥接`,
      branch: 'X',
      depth: 1,
      truth: true,
      relevance: 'bridge',
      baseDiscovery: Number(randRange(rng, 0.08, 0.115).toFixed(3)),
      salience: Number(randRange(rng, 0.36, 0.46).toFixed(3)),
      recipes: [],
      deriveProb: 0,
      partialProb: 0,
      layout: {
        x: Number((0.5 + 0.38 * Math.cos(angle)).toFixed(3)),
        y: Number((0.5 + 0.38 * Math.sin(angle)).toFixed(3)),
      },
    });
  }

  // 3. Cross-branch synergy nodes (depth 3)
  const synA = 'S0';
  const synB = 'S1';
  const b0 = branchD2[0];
  const b1 = branchD2[1 % branchD2.length];
  const b2 = branchD2[2 % branchD2.length];
  const x0 = bridges[0];
  const x1 = bridges[bridges.length - 1];

  nodes.push({
    id: synA,
    label: `${synA} 融合`,
    branch: 'S',
    depth: 3,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.84,
    recipes: [[b0, x0]],
    deriveProb: Number(randRange(rng, 0.52, 0.62).toFixed(3)),
    partialProb: 0.012,
    layout: { x: 0.39, y: 0.44 },
  });

  nodes.push({
    id: synB,
    label: `${synB} 融合`,
    branch: 'S',
    depth: 3,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.84,
    recipes: [numBranches >= 3 ? [b1, b2] : [b1, x1]],
    deriveProb: Number(randRange(rng, 0.52, 0.62).toFixed(3)),
    partialProb: 0.012,
    layout: { x: 0.43, y: 0.59 },
  });

  // Alternative jump path combining multiple roots
  const jumpId = 'J0';
  const jumpRecipe = numBranches >= 3 ? [b0, b1, x0] : [b0, b1, x1];
  nodes.push({
    id: jumpId,
    label: `${jumpId} 跃迁`,
    branch: 'J',
    depth: 3,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.88,
    recipes: [jumpRecipe],
    deriveProb: Number(randRange(rng, 0.58, 0.68).toFixed(3)),
    partialProb: 0.01,
    layout: { x: 0.30, y: 0.50 },
  });

  // 4. True GOAL (OR-of-ANDs over 3-4 distinct root premises)
  const altSecond = numBranches >= 3 ? b2 : x1;
  nodes.push({
    id: 'GOAL',
    label: 'GOAL 真目标',
    branch: 'GOAL',
    depth: 4,
    truth: true,
    relevance: 'goal',
    baseDiscovery: 0,
    salience: 1.0,
    recipes: [
      [synA, synB],
      [jumpId, altSecond],
    ],
    deriveProb: Number(randRange(rng, 0.72, 0.82).toFixed(3)),
    partialProb: 0,
    layout: { x: 0.50, y: 0.50 },
  });

  // 5. Deceptive false traps (high salience, fast chains; ~25% 2-premise deceptive traps)
  const falseGoalIds = [];
  for (let t = 0; t < numTraps; t += 1) {
    const tBase = `T${t}`;
    const tAngle = -0.3 + t * 0.75;
    const isTwoPremise = rng.chance(0.25);
    const t1 = `${tBase}_1`;
    const t1b = `${tBase}_1b`;
    const t2 = `${tBase}_2`;
    const tGoal = `${tBase}_GOAL`;
    falseGoalIds.push(tGoal);

    nodes.push({
      id: t1,
      label: `${t1} 误导`,
      branch: 'F',
      depth: 1,
      truth: false,
      relevance: 'trap',
      baseDiscovery: Number(randRange(rng, 0.17, 0.23).toFixed(3)),
      salience: Number(randRange(rng, 0.84, 0.90).toFixed(3)),
      recipes: [],
      deriveProb: 0,
      partialProb: 0,
      layout: {
        x: Number((0.5 + 0.37 * Math.cos(tAngle)).toFixed(3)),
        y: Number((0.5 + 0.37 * Math.sin(tAngle)).toFixed(3)),
      },
    });

    if (isTwoPremise) {
      nodes.push({
        id: t1b,
        label: `${t1b} 伪证`,
        branch: 'F',
        depth: 1,
        truth: false,
        relevance: 'trap',
        baseDiscovery: Number(randRange(rng, 0.15, 0.21).toFixed(3)),
        salience: Number(randRange(rng, 0.82, 0.88).toFixed(3)),
        recipes: [],
        deriveProb: 0,
        partialProb: 0,
        layout: {
          x: Number((0.5 + 0.34 * Math.cos(tAngle + 0.22)).toFixed(3)),
          y: Number((0.5 + 0.34 * Math.sin(tAngle + 0.22)).toFixed(3)),
        },
      });
    }

    nodes.push({
      id: t2,
      label: `${t2} 伪链`,
      branch: 'F',
      depth: 2,
      truth: false,
      relevance: 'trap',
      baseDiscovery: 0,
      salience: Number(randRange(rng, 0.88, 0.93).toFixed(3)),
      recipes: [isTwoPremise ? [t1, t1b] : [t1]],
      deriveProb: Number(randRange(rng, 0.50, 0.62).toFixed(3)),
      partialProb: 0,
      layout: {
        x: Number((0.5 + 0.26 * Math.cos(tAngle)).toFixed(3)),
        y: Number((0.5 + 0.26 * Math.sin(tAngle)).toFixed(3)),
      },
    });

    nodes.push({
      id: tGoal,
      label: `${tGoal} 伪共识`,
      branch: 'F',
      depth: 3,
      truth: false,
      relevance: 'false_goal',
      baseDiscovery: 0,
      salience: Number(randRange(rng, 0.93, 0.98).toFixed(3)),
      recipes: [[t2]],
      deriveProb: Number(randRange(rng, 0.58, 0.68).toFixed(3)),
      partialProb: 0,
      layout: {
        x: Number((0.5 + 0.16 * Math.cos(tAngle)).toFixed(3)),
        y: Number((0.5 + 0.16 * Math.sin(tAngle)).toFixed(3)),
      },
    });
  }

  // 6. Irrelevant distractors (mix of true dead-ends and false side-claims)
  for (let d = 0; d < numDistractors; d += 1) {
    const dId = `D${d}`;
    const dTruth = rng.chance(0.65);
    const angle = Math.PI * 0.72 + d * 0.45;
    nodes.push({
      id: dId,
      label: `${dId} 噪音`,
      branch: 'D',
      depth: 1,
      truth: dTruth,
      relevance: 'distractor',
      baseDiscovery: Number(randRange(rng, 0.12, 0.18).toFixed(3)),
      salience: Number(randRange(rng, 0.56, 0.72).toFixed(3)),
      recipes: [],
      deriveProb: 0,
      partialProb: 0,
      layout: {
        x: Number((0.5 + 0.39 * Math.cos(angle)).toFixed(3)),
        y: Number((0.5 + 0.39 * Math.sin(angle)).toFixed(3)),
      },
    });
  }

  const byId = new Map();
  const edges = [];
  const prerequisiteOf = new Map();
  for (const node of nodes) {
    byId.set(node.id, node);
    prerequisiteOf.set(node.id, new Set());
  }
  for (const node of nodes) {
    node.recipes.forEach((recipe, recipeIndex) => {
      for (const reqId of recipe) {
        edges.push({
          from: reqId,
          to: node.id,
          recipeIndex,
          isSynergy: recipe.length > 1,
          isTrap: node.truth === false,
          isGoal: node.id === 'GOAL',
        });
        const set = prerequisiteOf.get(reqId);
        if (set) set.add(node.id);
      }
    });
  }

  const graph = {
    id: `procedural_${seed}`,
    name: `随机问题图 #${seed} (${numBranches}分支/${numTraps}陷阱)`,
    nodes,
    byId,
    edges,
    prerequisiteOf,
    goalId: 'GOAL',
    falseGoalId: falseGoalIds[0],
    falseGoalIds,
    coreBranches,
  };
  graph.rootPremiseCounts = computeRootPremiseCounts(graph);
  return graph;
}
