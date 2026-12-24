# Retry-Aware DAG Task Scheduler Specification (C2)

Fix all defects in `graph.js`, `queue.js`, and/or `scheduler.js` so the entire test suite passes:

1. **Complete cycle detection**: `detectCycle(graph)` MUST detect ANY cycle in the DAG, including pure cycles with zero roots (`A -> B -> A`) and cycles in disconnected components.
2. **Priority queue ordering & live updates**:
   - Higher `priority` MUST pop first (`b.priority - a.priority`).
   - Ties break by smaller `seq` first (`a.seq - b.seq`), then lexicographically smaller `id` (`a.id.localeCompare(b.id)`).
   - `updatePriority(id, newPriority)` MUST re-sort the queue immediately.
3. **Diamond DAG deduplication**: When a task has multiple parents (e.g., `A -> B, A -> C, B -> D, C -> D`), each task MUST transition to `ready` and be enqueued **at most once** per execution (never duplicate `D` in queue or `runLog`), and never overwrite `running`/`done`/`blocked` states.
4. **Defer blocking dependents until retries are exhausted**: When `fail(id)` is called and `attempts <= maxRetries` (retries remain), DO NOT block dependents; re-enqueue `id` as `ready`. Only when retries are exhausted (`attempts > maxRetries`) mark `id` as `failed` and transitively mark its dependents as `blocked`.
