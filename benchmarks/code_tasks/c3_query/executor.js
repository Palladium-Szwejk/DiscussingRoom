/**
 * Query executor for the Mini Query Engine (C3).
 */

import { normalizeQuery } from './parser.js';
import { buildPlan } from './planner.js';

function applyLeftJoin(rows, joinSpec) {
  const out = [];
  for (const lRow of rows) {
    const matches = [];
    for (const rRow of joinSpec.rows) {
      if (lRow[joinSpec.leftKey] === rRow[joinSpec.rightKey]) {
        matches.push(rRow);
      }
    }
    for (const rRow of matches) {
      const merged = { ...lRow };
      if (joinSpec.prefix) {
        for (const [k, v] of Object.entries(rRow)) {
          merged[`${joinSpec.prefix}${k}`] = v;
        }
      } else {
        Object.assign(merged, rRow);
      }
      out.push(merged);
    }
  }
  return out;
}

function makeGroupKey(row, groupByFields) {
  return groupByFields.map((f) => row[f] || '').join('|');
}

function applyGroupAggregate(rows, groupByFields, aggregates) {
  const groups = new Map();
  for (const row of rows) {
    const key = makeGroupKey(row, groupByFields);
    if (!groups.has(key)) {
      const base = {};
      for (const f of groupByFields) base[f] = row[f];
      groups.set(key, { base, items: [] });
    }
    groups.get(key).items.push(row);
  }

  const out = [];
  for (const { base, items } of groups.values()) {
    const record = { ...base };
    if (aggregates) {
      for (const [alias, spec] of Object.entries(aggregates)) {
        if (spec.op === 'count') {
          record[alias] = items.length;
        } else if (spec.op === 'sum') {
          record[alias] = items.reduce((acc, r) => acc + (Number(r[spec.field]) || 0), 0);
        }
      }
    }
    out.push(record);
  }
  return out;
}

function applyOrderBy(rows, orderBy) {
  const dir = orderBy.dir === 'desc' ? -1 : 1;
  return rows.sort((a, b) => {
    const av = String(a[orderBy.field]);
    const bv = String(b[orderBy.field]);
    return av < bv ? -dir : av > bv ? dir : 0;
  });
}

function applyProject(rows, fields) {
  return rows.map((row) => {
    const out = {};
    for (const f of fields) out[f] = row[f];
    return out;
  });
}

export function executeQuery(rawQuery) {
  const query = normalizeQuery(rawQuery);
  const plan = buildPlan(query);
  let rows = query.from;

  for (const step of plan) {
    if (step === 'scan') continue;
    if (step === 'left_join') rows = applyLeftJoin(rows, query.leftJoin);
    else if (step === 'filter') rows = rows.filter(query.where);
    else if (step === 'group_aggregate') rows = applyGroupAggregate(rows, query.groupBy, query.aggregates);
    else if (step === 'sort') rows = applyOrderBy(rows, query.orderBy);
    else if (step === 'limit') rows = rows.slice(0, query.limit);
    else if (step === 'project') rows = applyProject(rows, query.select);
  }

  return rows;
}
