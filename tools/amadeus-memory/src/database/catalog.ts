import { z } from 'zod';
import { FileError } from '../filesystem/types.ts';
import type { Database } from './surreal.ts';
import { decodeTurn, orderKey, turnFields, taskFields } from './memory.ts';
import { taskSummarySchema } from '../task-summary/protocol.ts';
import { storedRecordSchema } from '../tsp/protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import type { TaskSummary } from '../task-summary/protocol.ts';
import { listTasksSchema, listTurnsSchema } from '../short-memory/protocol.ts';
import type { ListTasks, ListTurns, MemoryRef } from '../short-memory/protocol.ts';
import { taskEntry, turnEntry } from '../short-memory/render.ts';
import type { Origin, Resolved } from '../short-memory/render.ts';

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
function* batches<T>(values: T[], size: number) {
  for (let i = 0; i < values.length; i += size) yield values.slice(i, i + size);
}
const originSchema = storedRecordSchema.pick({ turnId: true, project: true, timestamp: true });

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
    if (q.beforeTurnId) { conditions.push('orderKey < $before'); vars.before = orderKey(q.beforeTurnId); }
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
      (q.afterTaskId ? ' WHERE taskId > $after' : '') + ' ORDER BY taskId ASC LIMIT $count;',
      { ...(q.afterTaskId ? { after: q.afterTaskId } : {}), count: q.limit + 1 });
    const { records, more } = bounded(rows.map(row => taskSummarySchema.parse(row)), q.limit);
    return { records, nextAfterTaskId: more ? records.at(-1)!.taskId : null };
  }
  async function pending(after: string | null, limit: number) {
    const rows = await db.rows('SELECT ' + turnFields + ' FROM tsp' + (after ? ' WHERE orderKey > $after' : '') +
      ' ORDER BY orderKey ASC LIMIT $count;', { ...(after ? { after: orderKey(after) } : {}), count: limit + 1 });
    const { records, more } = bounded(rows.map(decodeTurn), limit);
    return { records, more };
  }
  async function resolve(refs: MemoryRef[]): Promise<Resolved[]> {
    const turns = new Map<string, StoredTurn>();
    const tasks = new Map<string, TaskSummary>();
    let bytes = 0;
    function account(summary: string) {
      bytes += Buffer.byteLength(summary);
      if (bytes > maxBytes) throw new FileError(413, 'Short Memory text exceeds 4 MiB; read index view and reduce references.');
    }
    for (const ids of batches(refs.filter(r => r.type === 'tsp').map(r => r.id), 10)) {
      for (const row of await db.rows('SELECT ' + turnFields + ' FROM tsp WHERE orderKey IN $keys;', { keys: ids.map(orderKey) })) {
        const turn = decodeTurn(row); account(turn.summary); turns.set(turn.turnId, turn);
      }
    }
    for (const ids of batches(refs.filter(r => r.type === 'task').map(r => r.id), 10)) {
      for (const row of await db.rows('SELECT ' + taskFields + ' FROM task_summary WHERE taskId IN $ids;', { ids })) {
        const task = taskSummarySchema.parse(row); account(task.summary); tasks.set(task.taskId, task);
      }
    }
    const origins = new Map<string, Origin>();
    for (const ids of batches([...new Set([...tasks.values()].flatMap(t => t.sources))], 100)) {
      for (const row of await db.rows('SELECT turnId, project, timestamp FROM tsp WHERE orderKey IN $keys;', { keys: ids.map(orderKey) })) {
        const origin = originSchema.parse(row); origins.set(origin.turnId, origin);
      }
    }
    return refs.map(ref => {
      if (ref.type === 'tsp') {
        const turn = turns.get(ref.id);
        if (!turn) throw new FileError(422, 'Referenced TSP does not exist.');
        return turnEntry(turn);
      }
      const task = tasks.get(ref.id);
      if (!task) throw new FileError(422, 'Referenced Task does not exist.');
      return taskEntry(task, task.sources.map(id => {
        const origin = origins.get(id);
        if (!origin) throw new FileError(422, 'Referenced Task source does not exist.');
        return origin;
      }));
    });
  }
  return { listTurns, listTasks, pending, resolve };
}
export type Catalog = ReturnType<typeof createCatalog>;
