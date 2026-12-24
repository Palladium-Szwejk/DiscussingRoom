/**
 * DAG helpers for the Retry-Aware Task Scheduler (C2).
 */

export function buildGraph(tasks) {
  const byId = new Map();
  const dependents = new Map();
  const inDegree = new Map();

  for (const t of tasks) {
    byId.set(t.id, {
      id: t.id,
      deps: Array.isArray(t.deps) ? [...new Set(t.deps)] : [],
      priority: Number(t.priority ?? 0),
      maxRetries: Number(t.maxRetries ?? 0),
      seq: Number(t.seq ?? 0),
    });
    dependents.set(t.id, []);
    inDegree.set(t.id, 0);
  }

  for (const [id, task] of byId.entries()) {
    for (const depId of task.deps) {
      if (!byId.has(depId)) {
        throw new Error(`Unknown dependency ${depId} for task ${id}`);
      }
      dependents.get(depId).push(id);
      inDegree.set(id, inDegree.get(id) + 1);
    }
  }

  return { byId, dependents, inDegree };
}

export function detectCycle(graph) {
  const visited = new Set();
  const inStack = new Set();

  const dfs = (u) => {
    visited.add(u);
    inStack.add(u);
    for (const v of graph.dependents.get(u) || []) {
      if (!visited.has(v)) {
        if (dfs(v)) return true;
      } else if (inStack.has(v)) {
        return true;
      }
    }
    inStack.delete(u);
    return false;
  };

  for (const [id, deg] of graph.inDegree.entries()) {
    if (deg === 0 && !visited.has(id)) {
      if (dfs(id)) return true;
    }
  }
  return false;
}
