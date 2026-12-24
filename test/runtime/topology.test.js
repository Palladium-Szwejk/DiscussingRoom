import test from 'node:test';
import assert from 'node:assert/strict';
import { DynamicTopology } from '../../src/runtime/topology.js';

test('DynamicTopology: initializes 7 equal fast peers in a sparse directed graph', () => {
  const topo = new DynamicTopology({
    initialNodes: 7,
    minNodes: 2,
    maxNodes: 10,
    initialTier: 'fast',
    providerFamilies: ['codex', 'gemini'],
    maxUpgrades: 2,
  });

  const m = topo.metrics();
  assert.equal(m.activeCount, 7);
  assert.equal(m.tierDistribution.fast, 7);
  assert.equal(m.tierDistribution.mid, 0);
  assert.equal(m.tierDistribution.strong, 0);
  assert.ok(m.density < 0.5, `Expected sparse graph density < 0.5, got ${m.density}`);

  const families = new Set(topo.getActiveNodes().map((n) => n.providerFamily));
  assert.deepEqual([...families].sort(), ['codex', 'gemini']);
});

test('DynamicTopology: edge strengthen, decay/prune, and bridge rewiring work accurately', () => {
  const topo = new DynamicTopology({ initialNodes: 5 });
  const before = topo.getIncomingNeighbors('node_2', 5);
  assert.ok(before.length >= 1);

  topo.strengthenEdge('node_1', 'node_2', 0.4, 1);
  const strengthened = topo.edges.get('node_1->node_2').weight;
  assert.ok(strengthened > 1.0);

  topo.rewireBridge('node_5', 'node_2', 0.8, 1);
  assert.ok(topo.edges.has('node_5->node_2'));

  // Heavy decay should prune weak edges while keeping at least 1 incoming edge per node
  const pruned = topo.decayAndPruneEdges({ decay: 0.1, minWeight: 0.25, round: 2 });
  assert.ok(pruned >= 1);
  for (const n of topo.getActiveNodes()) {
    assert.ok(topo.getIncomingNeighbors(n.id, 10).length >= 1);
  }
});

test('DynamicTopology: upgrade/downgrade respect maxUpgrades and spawn/retire respect bounds', () => {
  const topo = new DynamicTopology({ initialNodes: 3, minNodes: 2, maxNodes: 4, maxUpgrades: 2 });

  assert.equal(topo.upgradeNode('node_1', 1).toTier, 'mid');
  assert.equal(topo.upgradeNode('node_1', 1).toTier, 'strong');
  assert.equal(topo.upgradeNode('node_2', 1).ok, false); // cap reached
  assert.equal(topo.downgradeNode('node_1', 2).toTier, 'mid');

  const sp1 = topo.spawnNode({ tier: 'fast', round: 2 });
  assert.equal(sp1.ok, true);
  assert.equal(topo.metrics().activeCount, 4);
  assert.equal(topo.spawnNode({ tier: 'fast', round: 2 }).ok, false); // maxNodes reached

  assert.equal(topo.retireNode('node_2', 'low credit', 2).ok, true);
  assert.equal(topo.retireNode('node_3', 'low credit', 2).ok, true);
  assert.equal(topo.retireNode('node_1', 'low credit', 2).ok, false); // minNodes reached
  assert.equal(topo.metrics().activeCount, 2);
});

test('DynamicTopology: switchNodeFamily switches agent family and tracks family history', () => {
  const topo = new DynamicTopology({ initialNodes: 4, providerFamilies: ['codex', 'claude', 'gemini'] });
  const beforeFam = topo.getNode('node_1').providerFamily;
  const target = beforeFam === 'gemini' ? 'claude' : 'gemini';
  const sw = topo.switchNodeFamily('node_1', target, 1);
  assert.equal(sw.ok, true);
  assert.equal(topo.getNode('node_1').providerFamily, target);
  assert.deepEqual(topo.getNode('node_1').familyHistory, [beforeFam, target]);
  assert.equal(topo.switchNodeFamily('node_1', target, 2).ok, false);
});

test('DynamicTopology: supports 5-rung eco->fast->balanced->deep->frontier auto-scaling ladder', () => {
  const topo = new DynamicTopology({
    initialNodes: 4,
    initialTier: 'eco',
    tierLadder: ['eco', 'fast', 'balanced', 'deep', 'frontier'],
    maxUpgrades: 5,
  });
  assert.equal(topo.metrics().tierDistribution.eco, 4);
  assert.equal(topo.upgradeNode('node_1', 1).toTier, 'fast');
  assert.equal(topo.upgradeNode('node_1', 1).toTier, 'balanced');
  assert.equal(topo.upgradeNode('node_1', 2).toTier, 'deep');
  assert.equal(topo.upgradeNode('node_1', 2).toTier, 'frontier');
  assert.equal(topo.upgradeNode('node_1', 2).ok, false);
  assert.equal(topo.downgradeNode('node_1', 3).toTier, 'deep');
  assert.equal(topo.downgradeNode('node_1', 3).toTier, 'balanced');
});
