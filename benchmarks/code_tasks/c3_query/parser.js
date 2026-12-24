/**
 * Query validator / normalizer for the Mini Query Engine (C3).
 */

export function normalizeQuery(query) {
  if (!query || typeof query !== 'object' || !Array.isArray(query.from)) {
    throw new Error('Query must include an array `from` table');
  }
  return {
    from: query.from,
    leftJoin: query.leftJoin || null,
    where: typeof query.where === 'function' ? query.where : null,
    groupBy: Array.isArray(query.groupBy) ? query.groupBy : null,
    aggregates: query.aggregates || null,
    orderBy: query.orderBy || null, // { field, dir: 'asc' | 'desc' }
    limit: Number.isInteger(query.limit) ? query.limit : null,
    select: Array.isArray(query.select) ? query.select : null,
  };
}
