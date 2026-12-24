# Mini Query Engine Specification (C3)

Fix all defects in `parser.js`, `planner.js`, and/or `executor.js` so the entire test suite passes:

1. **True `LEFT JOIN` semantics**: When a left row has no matching right row (`lRow[leftKey] === rRow[rightKey]`), keep the left row in the output with every right-side column populated as `null` (using `joinSpec.prefix` when provided, or inferred right-side keys from `joinSpec.rows` excluding overwritten left keys). When `joinSpec.on` (optional predicate) is provided, use it in addition to key equality. Unmatched left rows MUST survive even if right-side columns are `null`.
2. **Typed `GROUP BY` keys**: `GROUP BY` MUST preserve exact value/type identity so `0`, `""`, `"0"`, `null`, `undefined`, and `false` NEVER collide into the same group. (e.g., use `JSON.stringify` of typed tags like `[typeof v, v === undefined ? '__UNDEF__' : v]`).
3. **Non-mutating numeric-aware `ORDER BY`**: `ORDER BY` MUST NOT mutate the caller's `query.from` array. Compare numbers numerically (`a - b`), handle `null`/`undefined` consistently (sort last in `asc`, first in `desc`), and compare strings lexicographically.
4. **Planner operator order**: `buildPlan(query)` MUST run `sort` (`ORDER BY`) **before** `limit` (`LIMIT`).
