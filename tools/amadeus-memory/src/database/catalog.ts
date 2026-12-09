import { FileError } from '../filesystem/types.ts';
import type { Database } from './surreal.ts';
import { decodeTurn, orderKey, turnFields, taskFields, batches } from './memory.ts';
import { taskSummarySchema, taskRefs } from '../task-summary/protocol.ts';
import { storedRecordSchema } from '../tsp/protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import { taskTimeRange } from '../task-summary/time.ts';
import type { TaskSummary } from '../task-summary/protocol.ts';
import { listTasksSchema, listTurnsSchema } from '../short-memory/protocol.ts';
import type { ListTasks, ListTurns } from '../short-memory/protocol.ts';

const maxBytes = 4 * 1024 * 1024;
function bounded<T>(rows: T[], limit: number) {
  const records: T[] = [];
  let bytes = 0;
  for (const row of rows.slice(0, limit)) {
    const size = Buffer.byteLength(JSON.stringify(row));
    if (records.length && bytes + size > maxBytes) break;
    records.push(row); bytes += size;
  }
  return { records, more: records.length < rows.length };
}
const originSchema = storedRecordSchema.pick({ turnId: true, timestamp: true });

export function createCatalog(db: Database) {
  async function listTurns(input: ListTurns) {
    const parsed = listTurnsSchema.safeParse(input);
    if (!parsed.success) throw new FileError(400, 'Invalid TSP list arguments.');
    const q = parsed.data;
    const conditions: string[] = [];
    const vars: Record<string, unknown> = { count: q.limit + 1 };
    for (const field of ['sessionId', 'source', 'project'] as const)
      if (q[field] !== undefined) { conditions.push(field + ' = $' + field); vars[field] = q[field]; }
    if (q.from || q.to) conditions.push('timestamp != NULL AND timestamp != NONE');
    if (q.from) { conditions.push('timestamp >= $from'); vars.from = q.from; }
    if (q.to) { conditions.push('timestamp < $to'); vars.to = q.to; }
    if (q.beforeTurnId) { conditions.push('orderKey < $cursorBefore'); vars.cursorBefore = orderKey(q.beforeTurnId); }
    const rows = await db.rows('SELECT ' + turnFields + ' FROM tsp' +
      (conditions.length ? ' WHERE ' + conditions.join(' AND ') : '') + ' ORDER BY orderKey DESC LIMIT $count;', vars);
    const { records, more } = bounded(rows.map(decodeTurn), q.limit);
    return { records, nextBeforeTurnId: more ? records.at(-1)!.turnId : null };
  }
  async function listTasks(input: ListTasks) {
    const parsed = listTasksSchema.safeParse(input);
    if (!parsed.success) throw new FileError(400, 'Invalid Task list arguments.');
    const q = parsed.data;
    const rows = await db.rows('SELECT ' + taskFields + ' FROM task_summary' +
      (q.afterTaskId ? ' WHERE taskId > $cursorAfter' : '') + ' ORDER BY taskId ASC LIMIT $count;',
      { ...(q.afterTaskId ? { cursorAfter: q.afterTaskId } : {}), count: q.limit + 1 });
    const { records, more } = bounded(rows.map(row => taskSummarySchema.parse(row)), q.limit);
    return { records: await withTimeRanges(records), nextAfterTaskId: more ? records.at(-1)!.taskId : null };
  }
  /** @summary Resolve source times in batches without loading any TSP prose. */
  async function withTimeRanges(tasks: TaskSummary[]) {
    const times = new Map<string, string | null>();
    for (const ids of batches([...new Set(tasks.flatMap(taskRefs))], 100)) {
      const rows = await db.rows('SELECT turnId, timestamp FROM tsp WHERE orderKey IN $keys;', { keys: ids.map(orderKey) });
      for (const row of rows) {
        const source = originSchema.parse(row);
        times.set(source.turnId, source.timestamp);
      }
    }
    return tasks.map(task => ({ ...task, timeRange: taskTimeRange(taskRefs(task).map(id => {
      if (!times.has(id)) throw new FileError(422, 'Referenced Task source does not exist.');
      return times.get(id)!;
    })) }));
  }

  /** @summary Read the entire day, bounded by response bytes, never silently truncate it. */
  async function dayTurns(from: string, to: string) {
    const records: StoredTurn[] = [];
    let bytes = 0, cursor: string | undefined;
    while (true) {
      const rows = await db.rows('SELECT ' + turnFields + ' FROM tsp WHERE timestamp != NULL AND timestamp != NONE AND timestamp >= $from AND timestamp < $to' +
        (cursor ? ' AND orderKey > $cursorAfter' : '') + ' ORDER BY orderKey ASC LIMIT 20;',
        { from, to, ...(cursor ? { cursorAfter: cursor } : {}) });
      for (const row of rows) {
        const turn = decodeTurn(row);
        bytes += Buffer.byteLength(JSON.stringify(turn));
        if (bytes > maxBytes) throw new FileError(413, 'Daily TSP data exceeds 4 MiB; use get_tsp with time filters and pagination.');
        records.push(turn);
      }
      if (rows.length < 20) break;
      cursor = orderKey(records.at(-1)!.turnId);
    }
    return records.sort((a, b) => (a.timestamp ?? '').localeCompare(b.timestamp ?? '') || orderKey(a.turnId).localeCompare(orderKey(b.turnId)));
  }
  /** @summary Link Tasks to days with actual source events, not dates in gaps of their span. */
  async function tasksForTurns(turnIds: string[]) {
    const tasks = new Map<string, TaskSummary>();
    for (const ids of batches(turnIds, 100)) {
      const rows = await db.rows('SELECT ' + taskFields + ' FROM task_summary WHERE summarized CONTAINSANY $ids OR `new` CONTAINSANY $ids;', { ids });
      for (const row of rows) {
        const task = taskSummarySchema.parse(row);
        tasks.set(task.taskId, task);
      }
    }
    return (await withTimeRanges([...tasks.values()])).map(({ taskId, timeRange }) => ({ taskId, timeRange }))
      .sort((a, b) => a.taskId.localeCompare(b.taskId));
  }
  return { listTurns, listTasks, dayTurns, tasksForTurns };
}
export type Catalog = ReturnType<typeof createCatalog>;
