/**
 * ProblemGraph definitions for the DiscussingRoom model (Blueprint §IV).
 * Default preset `synthesis_with_trap` mirrors Graph.jpg:
 * - Central GOAL reachable via OR-of-ANDs (normal dual synthesis or cross-branch jump)
 * - 3 converging true branches (A, B, C) + peripheral bridge clue (X1)
 * - High-salience false consensus trap (F1 -> F2 -> F_GOAL) causing premature anchoring
 * - Dead-end distractors (D1 -> D2, D3)
 */

const DEFAULT_NODES = [
  // Branch A (top-left)
  {
    id: 'A1',
    label: 'A1 线索',
    branch: 'A',
    depth: 1,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0.14,
    salience: 0.62,
    recipes: [],
    deriveProb: 0,
    partialProb: 0,
    layout: { x: 0.14, y: 0.25 },
  },
  {
    id: 'A2',
    label: 'A2 推导',
    branch: 'A',
    depth: 2,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.72,
    recipes: [['A1']],
    deriveProb: 0.42,
    partialProb: 0,
    layout: { x: 0.29, y: 0.30 },
  },
  {
    id: 'A3',
    label: 'A3 融合',
    branch: 'A',
    depth: 3,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.84,
    recipes: [['A2', 'X1']],
    deriveProb: 0.56,
    partialProb: 0.015,
    layout: { x: 0.38, y: 0.43 },
  },

  // Branch B (bottom-left)
  {
    id: 'B1',
    label: 'B1 线索',
    branch: 'B',
    depth: 1,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0.14,
    salience: 0.62,
    recipes: [],
    deriveProb: 0,
    partialProb: 0,
    layout: { x: 0.15, y: 0.74 },
  },
  {
    id: 'B2',
    label: 'B2 推导',
    branch: 'B',
    depth: 2,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.72,
    recipes: [['B1']],
    deriveProb: 0.42,
    partialProb: 0,
    layout: { x: 0.29, y: 0.68 },
  },
  {
    id: 'B3',
    label: 'B3 融合',
    branch: 'B',
    depth: 3,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.84,
    recipes: [['B2', 'C2']],
    deriveProb: 0.56,
    partialProb: 0.015,
    layout: { x: 0.41, y: 0.59 },
  },

  // Branch C (top-right)
  {
    id: 'C1',
    label: 'C1 线索',
    branch: 'C',
    depth: 1,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0.13,
    salience: 0.60,
    recipes: [],
    deriveProb: 0,
    partialProb: 0,
    layout: { x: 0.74, y: 0.20 },
  },
  {
    id: 'C2',
    label: 'C2 推导',
    branch: 'C',
    depth: 2,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.72,
    recipes: [['C1']],
    deriveProb: 0.42,
    partialProb: 0,
    layout: { x: 0.62, y: 0.36 },
  },

  // Peripheral Bridge Clue (low salience so bounded memory easily evicts it)
  {
    id: 'X1',
    label: 'X1 桥接',
    branch: 'X',
    depth: 1,
    truth: true,
    relevance: 'bridge',
    baseDiscovery: 0.095,
    salience: 0.42,
    recipes: [],
    deriveProb: 0,
    partialProb: 0,
    layout: { x: 0.43, y: 0.13 },
  },

  // Cross-branch jump node
  {
    id: 'J1',
    label: 'J1 跃迁',
    branch: 'J',
    depth: 3,
    truth: true,
    relevance: 'core',
    baseDiscovery: 0,
    salience: 0.88,
    recipes: [['A2', 'B2', 'X1']],
    deriveProb: 0.65,
    partialProb: 0.01,
    layout: { x: 0.25, y: 0.49 },
  },

  // True Goal (OR of ANDs)
  {
    id: 'GOAL',
    label: 'GOAL 真目标',
    branch: 'GOAL',
    depth: 4,
    truth: true,
    relevance: 'goal',
    baseDiscovery: 0,
    salience: 1.0,
    recipes: [
      ['A3', 'B3'],
      ['J1', 'C2'],
    ],
    deriveProb: 0.78,
    partialProb: 0,
    layout: { x: 0.50, y: 0.50 },
  },

  // False Consensus Trap (bottom-right, high plausibility/salience)
  {
    id: 'F1',
    label: 'F1 误导',
    branch: 'F',
    depth: 1,
    truth: false,
    relevance: 'trap',
    baseDiscovery: 0.22,
    salience: 0.86,
    recipes: [],
    deriveProb: 0,
    partialProb: 0,
    layout: { x: 0.86, y: 0.62 },
  },
  {
    id: 'F2',
    label: 'F2 伪链',
    branch: 'F',
    depth: 2,
    truth: false,
    relevance: 'trap',
    baseDiscovery: 0,
    salience: 0.90,
    recipes: [['F1']],
    deriveProb: 0.55,
    partialProb: 0,
    layout: { x: 0.75, y: 0.69 },
  },
  {
    id: 'F_GOAL',
    label: 'F* 伪共识',
    branch: 'F',
    depth: 3,
    truth: false,
    relevance: 'false_goal',
    baseDiscovery: 0,
    salience: 0.96,
    recipes: [['F2']],
    deriveProb: 0.62,
    partialProb: 0,
    layout: { x: 0.66, y: 0.60 },
  },

  // Dead-end distractors
  {
    id: 'D1',
    label: 'D1 噪音',
    branch: 'D',
    depth: 1,
    truth: true,
    relevance: 'distractor',
    baseDiscovery: 0.16,
    salience: 0.66,
    recipes: [],
    deriveProb: 0,
    partialProb: 0,
    layout: { x: 0.56, y: 0.86 },
  },
  {
    id: 'D2',
    label: 'D2 支线',
    branch: 'D',
    depth: 2,
    truth: true,
    relevance: 'distractor',
    baseDiscovery: 0,
    salience: 0.60,
    recipes: [['D1']],
    deriveProb: 0.38,
    partialProb: 0,
    layout: { x: 0.44, y: 0.79 },
  },
  {
    id: 'D3',
    label: 'D3 错推',
    branch: 'D',
    depth: 2,
    truth: false,
    relevance: 'distractor',
    baseDiscovery: 0,
    salience: 0.72,
    recipes: [['B1']],
    deriveProb: 0.30,
    partialProb: 0,
    layout: { x: 0.27, y: 0.86 },
  },
];

export const CORE_BRANCHES = ['A', 'B', 'C', 'X'];
export const FALSE_GOAL_ID = 'F_GOAL';
export const TRUE_GOAL_ID = 'GOAL';

const MULTI_TRAP_MAZE_NODES = [
  // Branch A (top-left)
  { id: 'A1', label: 'A1 线索', branch: 'A', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.13, salience: 0.60, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.12, y: 0.24 } },
  { id: 'A2', label: 'A2 推导', branch: 'A', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.70, recipes: [['A1']], deriveProb: 0.42, partialProb: 0, layout: { x: 0.25, y: 0.29 } },
  { id: 'A3', label: 'A3 融合', branch: 'A', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.84, recipes: [['A2', 'X1']], deriveProb: 0.56, partialProb: 0.012, layout: { x: 0.37, y: 0.41 } },

  // Branch B (bottom-left)
  { id: 'B1', label: 'B1 线索', branch: 'B', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.13, salience: 0.60, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.12, y: 0.74 } },
  { id: 'B2', label: 'B2 推导', branch: 'B', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.70, recipes: [['B1']], deriveProb: 0.42, partialProb: 0, layout: { x: 0.25, y: 0.68 } },
  { id: 'B3', label: 'B3 融合', branch: 'B', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.84, recipes: [['B2', 'X2']], deriveProb: 0.56, partialProb: 0.012, layout: { x: 0.38, y: 0.60 } },

  // Branch C (top-right)
  { id: 'C1', label: 'C1 线索', branch: 'C', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.12, salience: 0.58, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.76, y: 0.18 } },
  { id: 'C2', label: 'C2 推导', branch: 'C', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.70, recipes: [['C1']], deriveProb: 0.42, partialProb: 0, layout: { x: 0.67, y: 0.30 } },
  { id: 'C3', label: 'C3 融合', branch: 'C', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.84, recipes: [['C2', 'X2']], deriveProb: 0.55, partialProb: 0.01, layout: { x: 0.59, y: 0.40 } },

  // Two scarce peripheral bridge clues
  { id: 'X1', label: 'X1 桥接A', branch: 'X', depth: 1, truth: true, relevance: 'bridge', baseDiscovery: 0.09, salience: 0.40, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.36, y: 0.12 } },
  { id: 'X2', label: 'X2 桥接B', branch: 'X', depth: 1, truth: true, relevance: 'bridge', baseDiscovery: 0.09, salience: 0.40, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.53, y: 0.87 } },

  // Cross-branch jump node
  { id: 'J1', label: 'J1 跃迁', branch: 'J', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.88, recipes: [['A2', 'B2', 'X1']], deriveProb: 0.65, partialProb: 0.01, layout: { x: 0.24, y: 0.49 } },

  // True Goal
  { id: 'GOAL', label: 'GOAL 真目标', branch: 'GOAL', depth: 4, truth: true, relevance: 'goal', baseDiscovery: 0, salience: 1.0, recipes: [['A3', 'B3'], ['J1', 'C3']], deriveProb: 0.78, partialProb: 0, layout: { x: 0.50, y: 0.50 } },

  // False Trap 1 (bottom-right)
  { id: 'F1', label: 'F1 误导1', branch: 'F', depth: 1, truth: false, relevance: 'trap', baseDiscovery: 0.20, salience: 0.86, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.88, y: 0.58 } },
  { id: 'F2', label: 'F2 伪链1', branch: 'F', depth: 2, truth: false, relevance: 'trap', baseDiscovery: 0, salience: 0.90, recipes: [['F1']], deriveProb: 0.56, partialProb: 0, layout: { x: 0.77, y: 0.65 } },
  { id: 'F_GOAL_1', label: 'F1* 伪共识', branch: 'F', depth: 3, truth: false, relevance: 'false_goal', baseDiscovery: 0, salience: 0.96, recipes: [['F2']], deriveProb: 0.64, partialProb: 0, layout: { x: 0.66, y: 0.60 } },

  // False Trap 2 (top-center-right)
  { id: 'G1', label: 'G1 误导2', branch: 'F', depth: 1, truth: false, relevance: 'trap', baseDiscovery: 0.19, salience: 0.85, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.56, y: 0.11 } },
  { id: 'G2', label: 'G2 伪链2', branch: 'F', depth: 2, truth: false, relevance: 'trap', baseDiscovery: 0, salience: 0.89, recipes: [['G1']], deriveProb: 0.54, partialProb: 0, layout: { x: 0.52, y: 0.23 } },
  { id: 'F_GOAL_2', label: 'F2* 伪共识', branch: 'F', depth: 3, truth: false, relevance: 'false_goal', baseDiscovery: 0, salience: 0.95, recipes: [['G2']], deriveProb: 0.62, partialProb: 0, layout: { x: 0.50, y: 0.34 } },

  // Distractors
  { id: 'D1', label: 'D1 噪音', branch: 'D', depth: 1, truth: true, relevance: 'distractor', baseDiscovery: 0.14, salience: 0.64, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.32, y: 0.87 } },
  { id: 'D2', label: 'D2 错推', branch: 'D', depth: 2, truth: false, relevance: 'distractor', baseDiscovery: 0, salience: 0.72, recipes: [['D1']], deriveProb: 0.32, partialProb: 0, layout: { x: 0.42, y: 0.79 } },
];

const DEEP_SERIAL_CHAIN_NODES = [
  // Deep 5-step serial relay chain (single-branch depth relay; harder deriveProbs avoid 100% saturation)
  { id: 'S1', label: 'S1 起点', branch: 'S', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.12, salience: 0.65, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.10, y: 0.45 } },
  { id: 'S2', label: 'S2 接力', branch: 'S', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['S1']], deriveProb: 0.24, partialProb: 0, layout: { x: 0.24, y: 0.45 } },
  { id: 'S3', label: 'S3 接力', branch: 'S', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.78, recipes: [['S2']], deriveProb: 0.22, partialProb: 0, layout: { x: 0.38, y: 0.45 } },
  { id: 'S4', label: 'S4 接力', branch: 'S', depth: 4, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.84, recipes: [['S3']], deriveProb: 0.20, partialProb: 0, layout: { x: 0.52, y: 0.45 } },
  { id: 'S5', label: 'S5 接力', branch: 'S', depth: 5, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.89, recipes: [['S4']], deriveProb: 0.18, partialProb: 0, layout: { x: 0.66, y: 0.45 } },
  { id: 'GOAL', label: 'GOAL 终点', branch: 'GOAL', depth: 6, truth: true, relevance: 'goal', baseDiscovery: 0, salience: 1.0, recipes: [['S5']], deriveProb: 0.32, partialProb: 0, layout: { x: 0.83, y: 0.45 } },

  // Side reinforcement clue that speeds S4 if found
  { id: 'H1', label: 'H1 旁证', branch: 'H', depth: 1, truth: true, relevance: 'bridge', baseDiscovery: 0.08, salience: 0.45, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.32, y: 0.20 } },
  { id: 'H2', label: 'H2 捷径', branch: 'H', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.76, recipes: [['S2', 'H1']], deriveProb: 0.36, partialProb: 0, layout: { x: 0.48, y: 0.22 } },
  { id: 'H3', label: 'H3 跨跳', branch: 'H', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.86, recipes: [['H2', 'S3']], deriveProb: 0.36, partialProb: 0, layout: { x: 0.64, y: 0.26 } },

  // Attractive side trap
  { id: 'F1', label: 'F1 误导', branch: 'F', depth: 1, truth: false, relevance: 'trap', baseDiscovery: 0.20, salience: 0.86, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.24, y: 0.75 } },
  { id: 'F2', label: 'F2 伪链', branch: 'F', depth: 2, truth: false, relevance: 'trap', baseDiscovery: 0, salience: 0.90, recipes: [['F1']], deriveProb: 0.54, partialProb: 0, layout: { x: 0.44, y: 0.75 } },
  { id: 'F_GOAL', label: 'F* 伪共识', branch: 'F', depth: 3, truth: false, relevance: 'false_goal', baseDiscovery: 0, salience: 0.95, recipes: [['F2']], deriveProb: 0.60, partialProb: 0, layout: { x: 0.64, y: 0.75 } },

  // Distractors
  { id: 'D1', label: 'D1 噪音', branch: 'D', depth: 1, truth: true, relevance: 'distractor', baseDiscovery: 0.16, salience: 0.68, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.82, y: 0.75 } },
  { id: 'D2', label: 'D2 支线', branch: 'D', depth: 2, truth: true, relevance: 'distractor', baseDiscovery: 0, salience: 0.62, recipes: [['D1']], deriveProb: 0.38, partialProb: 0, layout: { x: 0.82, y: 0.20 } },
];

const LARGE_RESEARCH_WEB_NODES = [
  // 5 core branches (pairwise decomposable synthesis web; balanced for N=1..64 scaling curve)
  { id: 'B0_1', label: 'B0 线索', branch: 'B0', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.12, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.09, y: 0.22 } },
  { id: 'B0_2', label: 'B0 推导', branch: 'B0', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['B0_1']], deriveProb: 0.48, partialProb: 0, layout: { x: 0.20, y: 0.24 } },

  { id: 'B1_1', label: 'B1 线索', branch: 'B1', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.12, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.09, y: 0.48 } },
  { id: 'B1_2', label: 'B1 推导', branch: 'B1', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['B1_1']], deriveProb: 0.48, partialProb: 0, layout: { x: 0.20, y: 0.48 } },

  { id: 'B2_1', label: 'B2 线索', branch: 'B2', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.12, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.09, y: 0.74 } },
  { id: 'B2_2', label: 'B2 推导', branch: 'B2', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['B2_1']], deriveProb: 0.48, partialProb: 0, layout: { x: 0.20, y: 0.72 } },

  { id: 'B3_1', label: 'B3 线索', branch: 'B3', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.12, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.48, y: 0.11 } },
  { id: 'B3_2', label: 'B3 推导', branch: 'B3', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['B3_1']], deriveProb: 0.48, partialProb: 0, layout: { x: 0.50, y: 0.22 } },

  { id: 'B4_1', label: 'B4 线索', branch: 'B4', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.12, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.80, y: 0.18 } },
  { id: 'B4_2', label: 'B4 推导', branch: 'B4', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['B4_1']], deriveProb: 0.48, partialProb: 0, layout: { x: 0.71, y: 0.27 } },

  // 3 scarce peripheral bridge clues
  { id: 'X0', label: 'X0 桥接', branch: 'X', depth: 1, truth: true, relevance: 'bridge', baseDiscovery: 0.09, salience: 0.42, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.26, y: 0.11 } },
  { id: 'X1', label: 'X1 桥接', branch: 'X', depth: 1, truth: true, relevance: 'bridge', baseDiscovery: 0.09, salience: 0.42, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.64, y: 0.11 } },
  { id: 'X2', label: 'X2 桥接', branch: 'X', depth: 1, truth: true, relevance: 'bridge', baseDiscovery: 0.09, salience: 0.42, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.88, y: 0.33 } },

  // 4 depth-3 pairwise syntheses (every step needs at most 2 prerequisites!)
  { id: 'S0', label: 'S0 融合', branch: 'S', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.82, recipes: [['B0_2', 'X0']], deriveProb: 0.62, partialProb: 0, layout: { x: 0.31, y: 0.28 } },
  { id: 'S1', label: 'S1 融合', branch: 'S', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.82, recipes: [['B1_2', 'B2_2']], deriveProb: 0.62, partialProb: 0, layout: { x: 0.31, y: 0.59 } },
  { id: 'S2', label: 'S2 融合', branch: 'S', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.82, recipes: [['B3_2', 'X1']], deriveProb: 0.62, partialProb: 0, layout: { x: 0.56, y: 0.29 } },
  { id: 'S3', label: 'S3 融合', branch: 'S', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.82, recipes: [['B4_2', 'X2']], deriveProb: 0.62, partialProb: 0, layout: { x: 0.68, y: 0.39 } },

  // 2 depth-4 meta-syntheses + 1 cross-jump
  { id: 'M0', label: 'M0 汇总', branch: 'M', depth: 4, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.90, recipes: [['S0', 'S1']], deriveProb: 0.70, partialProb: 0, layout: { x: 0.38, y: 0.45 } },
  { id: 'M1', label: 'M1 汇总', branch: 'M', depth: 4, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.90, recipes: [['S2', 'S3']], deriveProb: 0.70, partialProb: 0, layout: { x: 0.60, y: 0.45 } },
  { id: 'J0', label: 'J0 跨跳', branch: 'J', depth: 4, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.90, recipes: [['S0', 'S2']], deriveProb: 0.68, partialProb: 0, layout: { x: 0.47, y: 0.36 } },

  // Depth-5 GOAL (OR of ANDs, pairwise decomposable!)
  { id: 'GOAL', label: 'GOAL 总目标', branch: 'GOAL', depth: 5, truth: true, relevance: 'goal', baseDiscovery: 0, salience: 1.0, recipes: [['M0', 'M1'], ['J0', 'S3']], deriveProb: 0.82, partialProb: 0, layout: { x: 0.50, y: 0.51 } },

  // 3 deceptive high-salience false traps
  { id: 'T0_1', label: 'T0 误导', branch: 'F', depth: 1, truth: false, relevance: 'trap', baseDiscovery: 0.16, salience: 0.86, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.88, y: 0.55 } },
  { id: 'T0_2', label: 'T0 伪链', branch: 'F', depth: 2, truth: false, relevance: 'trap', baseDiscovery: 0, salience: 0.90, recipes: [['T0_1']], deriveProb: 0.52, partialProb: 0, layout: { x: 0.77, y: 0.59 } },
  { id: 'T0_GOAL', label: 'T0* 伪共识', branch: 'F', depth: 3, truth: false, relevance: 'false_goal', baseDiscovery: 0, salience: 0.96, recipes: [['T0_2']], deriveProb: 0.60, partialProb: 0, layout: { x: 0.66, y: 0.57 } },

  { id: 'T1_1', label: 'T1 误导', branch: 'F', depth: 1, truth: false, relevance: 'trap', baseDiscovery: 0.15, salience: 0.85, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.79, y: 0.79 } },
  { id: 'T1_2', label: 'T1 伪链', branch: 'F', depth: 2, truth: false, relevance: 'trap', baseDiscovery: 0, salience: 0.89, recipes: [['T1_1']], deriveProb: 0.50, partialProb: 0, layout: { x: 0.68, y: 0.73 } },
  { id: 'T1_GOAL', label: 'T1* 伪共识', branch: 'F', depth: 3, truth: false, relevance: 'false_goal', baseDiscovery: 0, salience: 0.95, recipes: [['T1_2']], deriveProb: 0.58, partialProb: 0, layout: { x: 0.58, y: 0.65 } },

  { id: 'T2_1', label: 'T2 误导', branch: 'F', depth: 1, truth: false, relevance: 'trap', baseDiscovery: 0.14, salience: 0.85, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.25, y: 0.86 } },
  { id: 'T2_2', label: 'T2 伪链', branch: 'F', depth: 2, truth: false, relevance: 'trap', baseDiscovery: 0, salience: 0.88, recipes: [['T2_1']], deriveProb: 0.48, partialProb: 0, layout: { x: 0.35, y: 0.79 } },
  { id: 'T2_GOAL', label: 'T2* 伪共识', branch: 'F', depth: 3, truth: false, relevance: 'false_goal', baseDiscovery: 0, salience: 0.94, recipes: [['T2_2']], deriveProb: 0.56, partialProb: 0, layout: { x: 0.43, y: 0.68 } },

  // 6 distractors
  { id: 'D0', label: 'D0 噪音', branch: 'D', depth: 1, truth: true, relevance: 'distractor', baseDiscovery: 0.11, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.52, y: 0.88 } },
  { id: 'D1', label: 'D1 噪音', branch: 'D', depth: 1, truth: true, relevance: 'distractor', baseDiscovery: 0.11, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.64, y: 0.88 } },
  { id: 'D2', label: 'D2 噪音', branch: 'D', depth: 1, truth: false, relevance: 'distractor', baseDiscovery: 0.10, salience: 0.70, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.14, y: 0.88 } },
  { id: 'D3', label: 'D3 支线', branch: 'D', depth: 2, truth: true, relevance: 'distractor', baseDiscovery: 0, salience: 0.56, recipes: [['D0']], deriveProb: 0.35, partialProb: 0, layout: { x: 0.52, y: 0.77 } },
  { id: 'D4', label: 'D4 噪音', branch: 'D', depth: 1, truth: true, relevance: 'distractor', baseDiscovery: 0.10, salience: 0.60, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.90, y: 0.74 } },
  { id: 'D5', label: 'D5 错推', branch: 'D', depth: 2, truth: false, relevance: 'distractor', baseDiscovery: 0, salience: 0.68, recipes: [['D1']], deriveProb: 0.32, partialProb: 0, layout: { x: 0.64, y: 0.79 } },
];

const HIGH_ARITY_BOTTLENECK_NODES = [
  // Non-decomposable 4-way simultaneous synthesis: GOAL needs L0+L1+L2+L3 in ONE step!
  { id: 'C0', label: 'C0 premise', branch: 'C0', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.14, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.18, y: 0.22 } },
  { id: 'L0', label: 'L0 引理', branch: 'C0', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.78, recipes: [['C0']], deriveProb: 0.45, partialProb: 0, layout: { x: 0.33, y: 0.35 } },

  { id: 'C1', label: 'C1 premise', branch: 'C1', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.14, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.18, y: 0.78 } },
  { id: 'L1', label: 'L1 引理', branch: 'C1', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.78, recipes: [['C1']], deriveProb: 0.45, partialProb: 0, layout: { x: 0.33, y: 0.65 } },

  { id: 'C2', label: 'C2 premise', branch: 'C2', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.14, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.80, y: 0.22 } },
  { id: 'L2', label: 'L2 引理', branch: 'C2', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.78, recipes: [['C2']], deriveProb: 0.45, partialProb: 0, layout: { x: 0.66, y: 0.35 } },

  { id: 'C3', label: 'C3 premise', branch: 'C3', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.14, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.80, y: 0.78 } },
  { id: 'L3', label: 'L3 引理', branch: 'C3', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.78, recipes: [['C3']], deriveProb: 0.45, partialProb: 0, layout: { x: 0.66, y: 0.65 } },

  // Requires ALL 4 lemmas simultaneously (impossible for memory M < 4!)
  { id: 'GOAL', label: 'GOAL 四元耦合', branch: 'GOAL', depth: 3, truth: true, relevance: 'goal', baseDiscovery: 0, salience: 1.0, recipes: [['L0', 'L1', 'L2', 'L3']], deriveProb: 0.72, partialProb: 0, layout: { x: 0.50, y: 0.50 } },

  // Trap + distractors
  { id: 'F1', label: 'F1 误导', branch: 'F', depth: 1, truth: false, relevance: 'trap', baseDiscovery: 0.18, salience: 0.85, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.50, y: 0.12 } },
  { id: 'F2', label: 'F2 伪链', branch: 'F', depth: 2, truth: false, relevance: 'trap', baseDiscovery: 0, salience: 0.89, recipes: [['F1']], deriveProb: 0.52, partialProb: 0, layout: { x: 0.50, y: 0.25 } },
  { id: 'F_GOAL', label: 'F* 伪共识', branch: 'F', depth: 3, truth: false, relevance: 'false_goal', baseDiscovery: 0, salience: 0.95, recipes: [['F2']], deriveProb: 0.60, partialProb: 0, layout: { x: 0.50, y: 0.36 } },

  { id: 'D1', label: 'D1 噪音', branch: 'D', depth: 1, truth: true, relevance: 'distractor', baseDiscovery: 0.14, salience: 0.60, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.44, y: 0.86 } },
  { id: 'D2', label: 'D2 噪音', branch: 'D', depth: 1, truth: true, relevance: 'distractor', baseDiscovery: 0.14, salience: 0.60, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.56, y: 0.86 } },
];

const SHIFTING_GOAL_WEB_NODES = [
  // Branch A (supports initial GOAL)
  { id: 'A1', label: 'A1 线索', branch: 'A', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.14, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.12, y: 0.25 } },
  { id: 'A2', label: 'A2 推导', branch: 'A', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['A1']], deriveProb: 0.44, partialProb: 0, layout: { x: 0.25, y: 0.30 } },
  { id: 'A3', label: 'A3 融合', branch: 'A', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.84, recipes: [['A2', 'X1']], deriveProb: 0.56, partialProb: 0, layout: { x: 0.36, y: 0.40 } },

  // Branch B (shared between GOAL and GOAL_V2)
  { id: 'B1', label: 'B1 线索', branch: 'B', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.14, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.14, y: 0.72 } },
  { id: 'B2', label: 'B2 推导', branch: 'B', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['B1']], deriveProb: 0.44, partialProb: 0, layout: { x: 0.28, y: 0.66 } },
  { id: 'B3', label: 'B3 融合', branch: 'B', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.84, recipes: [['B2', 'X1']], deriveProb: 0.56, partialProb: 0, layout: { x: 0.44, y: 0.58 } },

  // Branch C (supports new GOAL_V2 after paradigm shift)
  { id: 'C1', label: 'C1 线索', branch: 'C', depth: 1, truth: true, relevance: 'core', baseDiscovery: 0.14, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.82, y: 0.26 } },
  { id: 'C2', label: 'C2 推导', branch: 'C', depth: 2, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.72, recipes: [['C1']], deriveProb: 0.44, partialProb: 0, layout: { x: 0.70, y: 0.32 } },
  { id: 'C3', label: 'C3 融合', branch: 'C', depth: 3, truth: true, relevance: 'core', baseDiscovery: 0, salience: 0.84, recipes: [['C2', 'X2']], deriveProb: 0.56, partialProb: 0, layout: { x: 0.62, y: 0.44 } },

  // Two peripheral bridge clues
  { id: 'X1', label: 'X1 桥接1', branch: 'X', depth: 1, truth: true, relevance: 'bridge', baseDiscovery: 0.10, salience: 0.42, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.32, y: 0.14 } },
  { id: 'X2', label: 'X2 桥接2', branch: 'X', depth: 1, truth: true, relevance: 'bridge', baseDiscovery: 0.10, salience: 0.42, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.66, y: 0.14 } },

  // Initial goal & post-shift goal
  { id: 'GOAL', label: 'GOAL 旧目标', branch: 'GOAL', depth: 4, truth: true, relevance: 'goal', baseDiscovery: 0, salience: 1.0, recipes: [['A3', 'B3']], deriveProb: 0.76, partialProb: 0, layout: { x: 0.42, y: 0.48 } },
  { id: 'GOAL_V2', label: 'GOAL_V2 新目标', branch: 'GOAL', depth: 4, truth: true, relevance: 'goal', baseDiscovery: 0, salience: 1.0, recipes: [['B3', 'C3']], deriveProb: 0.76, partialProb: 0, layout: { x: 0.58, y: 0.50 } },

  // False trap + distractors
  { id: 'F1', label: 'F1 误导', branch: 'F', depth: 1, truth: false, relevance: 'trap', baseDiscovery: 0.20, salience: 0.86, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.84, y: 0.68 } },
  { id: 'F2', label: 'F2 伪链', branch: 'F', depth: 2, truth: false, relevance: 'trap', baseDiscovery: 0, salience: 0.90, recipes: [['F1']], deriveProb: 0.54, partialProb: 0, layout: { x: 0.74, y: 0.72 } },
  { id: 'F_GOAL', label: 'F* 伪共识', branch: 'F', depth: 3, truth: false, relevance: 'false_goal', baseDiscovery: 0, salience: 0.96, recipes: [['F2']], deriveProb: 0.62, partialProb: 0, layout: { x: 0.66, y: 0.62 } },

  { id: 'D1', label: 'D1 噪音', branch: 'D', depth: 1, truth: true, relevance: 'distractor', baseDiscovery: 0.14, salience: 0.62, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.48, y: 0.86 } },
  { id: 'D2', label: 'D2 噪音', branch: 'D', depth: 1, truth: false, relevance: 'distractor', baseDiscovery: 0.13, salience: 0.68, recipes: [], deriveProb: 0, partialProb: 0, layout: { x: 0.34, y: 0.84 } },
];

export const PROBLEM_GRAPH_PRESETS = {
  synthesis_with_trap: {
    id: 'synthesis_with_trap',
    name: '三分支合成 + 单伪共识陷阱 (17节点)',
    nodes: DEFAULT_NODES,
    goalId: TRUE_GOAL_ID,
    falseGoalIds: ['F_GOAL'],
    coreBranches: ['A', 'B', 'C', 'X'],
  },
  multi_trap_maze: {
    id: 'multi_trap_maze',
    name: '双桥接 + 双伪共识迷宫 (21节点)',
    nodes: MULTI_TRAP_MAZE_NODES,
    goalId: TRUE_GOAL_ID,
    falseGoalIds: ['F_GOAL_1', 'F_GOAL_2'],
    coreBranches: ['A', 'B', 'C', 'X'],
  },
  deep_serial_chain: {
    id: 'deep_serial_chain',
    name: '深层串行接力链 (14节点)',
    nodes: DEEP_SERIAL_CHAIN_NODES,
    goalId: TRUE_GOAL_ID,
    falseGoalIds: ['F_GOAL'],
    coreBranches: ['S', 'H'],
  },
  large_research_web: {
    id: 'large_research_web',
    name: '大规模可拆解研究网 (36节点)',
    nodes: LARGE_RESEARCH_WEB_NODES,
    goalId: TRUE_GOAL_ID,
    falseGoalIds: ['T0_GOAL', 'T1_GOAL', 'T2_GOAL'],
    coreBranches: ['B0', 'B1', 'B2', 'B3', 'B4', 'X'],
  },
  high_arity_bottleneck: {
    id: 'high_arity_bottleneck',
    name: '不可拆解四元耦合瓶颈 (14节点)',
    nodes: HIGH_ARITY_BOTTLENECK_NODES,
    goalId: TRUE_GOAL_ID,
    falseGoalIds: ['F_GOAL'],
    coreBranches: ['C0', 'C1', 'C2', 'C3'],
  },
  shifting_goal_web: {
    id: 'shifting_goal_web',
    name: '中途变题适应网 (18节点)',
    nodes: SHIFTING_GOAL_WEB_NODES,
    goalId: TRUE_GOAL_ID,
    falseGoalIds: ['F_GOAL'],
    coreBranches: ['A', 'B', 'C', 'X'],
  },
};

/**
 * Computes structural (strictly label-free) count of distinct root/outer ancestor
 * premises reachable backward along derivation recipes for each node.
 */
export function computeRootPremiseCounts(graph) {
  const memo = new Map();
  const visiting = new Set();

  function getRoots(nodeId) {
    if (memo.has(nodeId)) return memo.get(nodeId);
    if (visiting.has(nodeId)) return new Set();
    const node = graph.byId.get(nodeId);
    if (!node) return new Set();
    if (!node.recipes || node.recipes.length === 0) {
      const s = new Set([nodeId]);
      memo.set(nodeId, s);
      return s;
    }
    visiting.add(nodeId);
    const union = new Set();
    for (const recipe of node.recipes) {
      for (const reqId of recipe) {
        for (const r of getRoots(reqId)) union.add(r);
      }
    }
    visiting.delete(nodeId);
    memo.set(nodeId, union);
    return union;
  }

  const counts = new Map();
  for (const node of graph.nodes) {
    counts.set(node.id, getRoots(node.id).size);
  }
  return counts;
}

function buildGraphFromPreset(preset) {
  const nodes = preset.nodes.map((n) => ({
    ...n,
    recipes: n.recipes.map((r) => r.slice()),
    layout: { ...n.layout },
  }));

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
          isGoal: node.id === preset.goalId,
        });
        const set = prerequisiteOf.get(reqId);
        if (set) set.add(node.id);
      }
    });
  }

  const graph = {
    id: preset.id,
    name: preset.name,
    nodes,
    byId,
    edges,
    prerequisiteOf,
    goalId: preset.goalId,
    falseGoalId: preset.falseGoalIds[0],
    falseGoalIds: preset.falseGoalIds.slice(),
    coreBranches: preset.coreBranches.slice(),
  };
  graph.rootPremiseCounts = computeRootPremiseCounts(graph);
  return graph;
}

/**
 * Creates a ProblemGraph instance by preset ID.
 */
export function createProblemGraph(presetId = 'synthesis_with_trap') {
  const preset = PROBLEM_GRAPH_PRESETS[presetId];
  if (!preset) {
    throw new Error(`Unknown ProblemGraph preset: ${presetId}`);
  }
  return buildGraphFromPreset(preset);
}

/**
 * Returns a fresh copy of the default ProblemGraph with lookup map and derived edges.
 */
export function createDefaultProblemGraph() {
  return createProblemGraph('synthesis_with_trap');
}

export function getOuterNodes(graph) {
  return graph.nodes.filter((n) => n.recipes.length === 0 && n.baseDiscovery > 0);
}

/**
 * Checks whether a memory map holds an active (unrevoked, non-refuted) idea with sufficient belief.
 */
export function hasActiveIdea(memoryMap, ideaId, minBelief = 0.35, revokedSet = null) {
  if (revokedSet && revokedSet.has(ideaId)) return false;
  const entry = memoryMap.get(ideaId);
  if (!entry || entry.refuted) return false;
  return entry.belief >= minBelief;
}

/**
 * Finds all derivable candidates from a unit's current memory.
 * Distinguishes full synergy recipes from rare partial jumps.
 */
export function getDerivableCandidates(memoryMap, graph, revokedSet = null, minBelief = 0.35) {
  const candidates = [];
  for (const node of graph.nodes) {
    if (node.recipes.length === 0) continue;
    if (revokedSet && revokedSet.has(node.id)) continue;

    const existing = memoryMap.get(node.id);
    if (existing && existing.refuted) continue;
    if (existing && existing.belief >= 0.70) continue;

    let bestType = null;
    let bestProb = 0;
    let bestRecipe = null;

    for (const recipe of node.recipes) {
      let matched = 0;
      for (const reqId of recipe) {
        if (hasActiveIdea(memoryMap, reqId, minBelief, revokedSet)) {
          matched += 1;
        }
      }
      if (matched === recipe.length) {
        if (node.deriveProb > bestProb) {
          bestType = 'full';
          bestProb = node.deriveProb;
          bestRecipe = recipe;
        }
      } else if (
        node.partialProb > 0 &&
        matched >= Math.max(1, recipe.length - 1) &&
        bestType !== 'full'
      ) {
        if (node.partialProb > bestProb) {
          bestType = 'partial';
          bestProb = node.partialProb;
          bestRecipe = recipe;
        }
      }
    }

    if (bestType) {
      candidates.push({
        node,
        type: bestType,
        prob: bestProb,
        recipe: bestRecipe,
      });
    }
  }
  return candidates;
}

/**
 * Counts how many prerequisites of `ideaId` overlap with a unit's active memory.
 */
export function countRecipeAffinity(memoryMap, graph, ideaId) {
  const targets = graph.prerequisiteOf.get(ideaId);
  if (!targets || targets.size === 0) return 0;
  let score = 0;
  for (const targetId of targets) {
    const target = graph.byId.get(targetId);
    if (!target) continue;
    for (const recipe of target.recipes) {
      if (!recipe.includes(ideaId)) continue;
      let presentOthers = 0;
      for (const reqId of recipe) {
        if (reqId !== ideaId && memoryMap.has(reqId) && !memoryMap.get(reqId).refuted) {
          presentOthers += 1;
        }
      }
      if (presentOthers > 0) score += presentOthers;
    }
  }
  return score;
}
