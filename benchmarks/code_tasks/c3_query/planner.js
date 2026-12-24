/**
 * Query execution planner for the Mini Query Engine (C3).
 */

export function buildPlan(query) {
  const steps = ['scan'];
  if (query.leftJoin) steps.push('left_join');
  if (query.where) steps.push('filter');
  if (query.groupBy) steps.push('group_aggregate');
  if (query.limit !== null) steps.push('limit');
  if (query.orderBy) steps.push('sort');
  if (query.select) steps.push('project');
  return steps;
}
