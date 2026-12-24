/**
 * Discussion Network topology builders (Blueprint §II & §IV).
 * Browser- and Node-compatible (no Node built-ins).
 */

import { createRng } from './rng.js';

export const TOPOLOGIES = [
  'isolated',
  'all_to_all',
  'ring',
  'groups_bridge',
  'star_leader',
  'modular_clusters',
  'small_world_clusters',
];

function circlePosition(index, count, cx = 0.5, cy = 0.5, radius = 0.34, startAngle = -Math.PI / 2) {
  const angle = startAngle + (2 * Math.PI * index) / count;
  return {
    x: Number((cx + radius * Math.cos(angle)).toFixed(4)),
    y: Number((cy + radius * Math.sin(angle)).toFixed(4)),
  };
}

/**
 * Builds a directed Discussion Network for `unitCount` units.
 * Returns { topology, unitCount, neighbors, groups, leaderId, positions, edges }.
 */
export function buildNetwork(topology = 'groups_bridge', unitCount = 8, seed = 42) {
  const n = Math.max(1, Math.floor(unitCount));
  const neighbors = Array.from({ length: n }, () => []);
  const groups = [];
  let leaderId = null;
  const positions = new Array(n);

  const addBidirectional = (a, b) => {
    if (a === b) return;
    if (!neighbors[a].includes(b)) neighbors[a].push(b);
    if (!neighbors[b].includes(a)) neighbors[b].push(a);
  };

  if (n === 1) {
    groups.push([0]);
    positions[0] = { x: 0.5, y: 0.5 };
    return { topology, unitCount: 1, neighbors, groups, leaderId, positions, edges: [] };
  }

  switch (topology) {
    case 'isolated': {
      for (let i = 0; i < n; i += 1) {
        groups.push([i]);
        positions[i] = circlePosition(i, n);
      }
      break;
    }

    case 'all_to_all': {
      const all = [];
      for (let i = 0; i < n; i += 1) {
        all.push(i);
        positions[i] = circlePosition(i, n);
        for (let j = i + 1; j < n; j += 1) {
          addBidirectional(i, j);
        }
      }
      groups.push(all);
      break;
    }

    case 'ring': {
      const all = [];
      for (let i = 0; i < n; i += 1) {
        all.push(i);
        positions[i] = circlePosition(i, n);
        addBidirectional(i, (i + 1) % n);
      }
      groups.push(all);
      break;
    }

    case 'groups_bridge': {
      const half = Math.ceil(n / 2);
      const groupA = [];
      const groupB = [];
      for (let i = 0; i < half; i += 1) groupA.push(i);
      for (let i = half; i < n; i += 1) groupB.push(i);
      groups.push(groupA, groupB);

      // Dense intra-group connections
      for (let i = 0; i < groupA.length; i += 1) {
        for (let j = i + 1; j < groupA.length; j += 1) {
          addBidirectional(groupA[i], groupA[j]);
        }
      }
      for (let i = 0; i < groupB.length; i += 1) {
        for (let j = i + 1; j < groupB.length; j += 1) {
          addBidirectional(groupB[i], groupB[j]);
        }
      }
      // Single bidirectional bridge between subgroups (as in Graph.jpg)
      if (groupA.length > 0 && groupB.length > 0) {
        addBidirectional(groupA[groupA.length - 1], groupB[0]);
      }

      // Two-cluster horizontal layout mirroring Graph.jpg's parallel tracks + bridge
      for (let idx = 0; idx < groupA.length; idx += 1) {
        const angle = Math.PI + (2 * Math.PI * idx) / groupA.length;
        // Put bridge node (last index) facing center right
        const shift = idx === groupA.length - 1 ? 0 : angle;
        const pos =
          idx === groupA.length - 1
            ? { x: 0.36, y: 0.5 }
            : circlePosition(idx, Math.max(1, groupA.length - 1), 0.22, 0.5, 0.16, Math.PI * 0.65);
        positions[groupA[idx]] = pos;
        void shift;
      }
      for (let idx = 0; idx < groupB.length; idx += 1) {
        const pos =
          idx === 0
            ? { x: 0.64, y: 0.5 }
            : circlePosition(idx - 1, Math.max(1, groupB.length - 1), 0.78, 0.5, 0.16, -Math.PI * 0.35);
        positions[groupB[idx]] = pos;
      }
      break;
    }

    case 'star_leader': {
      leaderId = 0;
      const all = [0];
      positions[0] = { x: 0.5, y: 0.5 };
      for (let i = 1; i < n; i += 1) {
        all.push(i);
        addBidirectional(0, i);
        positions[i] = circlePosition(i - 1, n - 1, 0.5, 0.5, 0.35);
      }
      groups.push(all);
      break;
    }

    case 'modular_clusters': {
      // Hierarchical small-world squads of ~4 units each
      const squadSize = 4;
      const numClusters = Math.max(1, Math.ceil(n / squadSize));
      for (let c = 0; c < numClusters; c += 1) {
        groups.push([]);
      }
      for (let i = 0; i < n; i += 1) {
        groups[Math.floor(i / squadSize)].push(i);
      }

      // Dense intra-squad connections
      for (let c = 0; c < numClusters; c += 1) {
        const g = groups[c];
        for (let i = 0; i < g.length; i += 1) {
          for (let j = i + 1; j < g.length; j += 1) {
            addBidirectional(g[i], g[j]);
          }
        }
        const center =
          numClusters === 1
            ? { x: 0.5, y: 0.5 }
            : circlePosition(c, numClusters, 0.5, 0.5, 0.30);
        for (let i = 0; i < g.length; i += 1) {
          positions[g[i]] = circlePosition(i, g.length, center.x, center.y, 0.08);
        }
      }

      // Inter-squad bridge ring
      if (numClusters >= 2) {
        for (let c = 0; c < numClusters; c += 1) {
          const next = (c + 1) % numClusters;
          const u = groups[c][groups[c].length - 1];
          const v = groups[next][0];
          addBidirectional(u, v);
        }
      }

      // Small-world long-range chords every 3 squads so diameter scales as O(log N)
      if (numClusters >= 4) {
        for (let c = 0; c < numClusters; c += 3) {
          const target = (c + Math.floor(numClusters / 2)) % numClusters;
          if (target !== c) {
            const u = groups[c][0];
            const v = groups[target][Math.min(1, groups[target].length - 1)];
            addBidirectional(u, v);
          }
        }
      }
      break;
    }

    case 'small_world_clusters': {
      // 4-unit dense squads in an inter-squad ring + seeded random long-range shortcuts (O(log N) diameter)
      const rng = createRng(seed);
      const squadSize = 4;
      const numClusters = Math.max(1, Math.ceil(n / squadSize));
      for (let c = 0; c < numClusters; c += 1) {
        groups.push([]);
      }
      for (let i = 0; i < n; i += 1) {
        groups[Math.floor(i / squadSize)].push(i);
      }

      for (let c = 0; c < numClusters; c += 1) {
        const g = groups[c];
        for (let i = 0; i < g.length; i += 1) {
          for (let j = i + 1; j < g.length; j += 1) {
            addBidirectional(g[i], g[j]);
          }
        }
        const center =
          numClusters === 1
            ? { x: 0.5, y: 0.5 }
            : circlePosition(c, numClusters, 0.5, 0.5, 0.30);
        for (let i = 0; i < g.length; i += 1) {
          positions[g[i]] = circlePosition(i, g.length, center.x, center.y, 0.08);
        }
      }

      // Inter-squad ring
      if (numClusters >= 2) {
        for (let c = 0; c < numClusters; c += 1) {
          const next = (c + 1) % numClusters;
          addBidirectional(groups[c][groups[c].length - 1], groups[next][0]);
        }
      }

      // 1-2 seeded random long-range shortcuts per squad to non-adjacent squads
      if (numClusters >= 4) {
        for (let c = 0; c < numClusters; c += 1) {
          const shortcutCount = rng.chance(0.5) ? 2 : 1;
          for (let k = 0; k < shortcutCount; k += 1) {
            let target = rng.int(0, numClusters - 1);
            let tries = 0;
            while (
              tries < 8 &&
              (target === c ||
                target === (c + 1) % numClusters ||
                target === (c - 1 + numClusters) % numClusters)
            ) {
              target = rng.int(0, numClusters - 1);
              tries += 1;
            }
            if (target !== c) {
              const u = groups[c][rng.int(0, groups[c].length - 1)];
              const v = groups[target][rng.int(0, groups[target].length - 1)];
              addBidirectional(u, v);
            }
          }
        }
      }
      break;
    }

    default:
      throw new Error(`Unknown topology: ${topology}`);
  }

  // Unique undirected edge list for visualization
  const seen = new Set();
  const edges = [];
  for (let u = 0; u < n; u += 1) {
    for (const v of neighbors[u]) {
      const a = Math.min(u, v);
      const b = Math.max(u, v);
      const key = `${a}-${b}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push({
          from: a,
          to: b,
          isBridge:
            topology === 'groups_bridge' &&
            groups.length === 2 &&
            ((groups[0].includes(a) && groups[1].includes(b)) ||
              (groups[1].includes(a) && groups[0].includes(b))),
        });
      }
    }
  }

  return {
    topology,
    unitCount: n,
    neighbors,
    groups,
    leaderId,
    positions,
    edges,
  };
}
