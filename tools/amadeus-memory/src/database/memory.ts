import { randomUUID } from 'node:crypto';
import { FileError } from '../filesystem/types.ts';
import { debug } from '../debug.ts';
import type { Database } from './surreal.ts';
import { storedRecordSchema, recordSchema, getSchema, maxTspSummaryBytes } from '../tsp/protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import { nextTurnId } from '../tsp/identity.ts';
import { buildTurn, normalizeIdentifiedTurn } from '../tsp/time.ts';
import type { TspPage, TspService } from '../tsp/service.ts';
import { taskSummarySchema, setTaskSummarySchema, getTaskSummarySchema, taskRefs, projectedTaskSchema, projectTask, expandedTaskLists } from '../task-summary/protocol.ts';
import type { TaskSummary } from '../task-summary/protocol.ts';
import type { TaskSummaryService } from '../task-summary/service.ts';

const maxRecord = 1024 * 1024;
const maxPage = 4 * maxRecord;
// Lexicographic ordering of fixed-width decimal strings preserves 63-bit precision.
// External IDs and all API representations remain unchanged.
export const orderKey = (id: string) => id.padStart(19, '0');
export const turnFields = 'sessionId, turn, summary, turnId, source, project, timestamp, createdAt, updatedAt, orderKey';
// The same effective-time predicate is used by every dated DB query. ISO UTC strings sort chronologically.
export function timeCondition(from?: string, to?: string) {
  const bounds = (field:string) => [from !== undefined ? field + ' >= $from' : '', to !== undefined ? field + ' < $to' : ''].filter(Boolean).join(' AND ');
  return '((timestamp != NULL AND timestamp != NONE AND ' + bounds('timestamp') + ') OR ((timestamp = NULL OR timestamp = NONE) AND ' + bounds('createdAt') + '))';
}
export const taskFields = 'taskId, summary, summarized, `new`';
export function* batches<T>(values: T[], size: number) {
  for (let i = 0; i < values.length; i += size) yield values.slice(i, i + size);
}
export async function validateTurnRefs(db: Database, ids: string[]) {
  for (const group of batches(ids, 100)) {
    const rows = await db.rows('SELECT turnId FROM tsp WHERE orderKey IN $keys;', { keys: group.map(orderKey) });
    if (rows.length !== group.length) throw new FileError(422, 'Referenced TSP does not exist.');
  }
}
export function decodeTurn(value: unknown): StoredTurn {
  const { orderKey: key, ...record } = value as StoredTurn & { orderKey: string };
  const parsed = storedRecordSchema.parse(record);
  if (key !== orderKey(parsed.turnId)) throw new Error('Invalid persisted Turn ordering.');
  return parsed;
}
function checkSize(value: unknown) {
  const bytes = Buffer.byteLength(JSON.stringify(value, null, 2) + '\n', 'utf8');
  if (bytes > maxRecord) throw new FileError(413, 'Memory record exceeds 1 MiB.');
  return bytes;
}
function page(rows: StoredTurn[], limit: number, metadata: boolean): TspPage {
  const records: StoredTurn[] = [];
  let bytes = 0;
  for (const record of rows.slice(0, limit)) {
    const size = Buffer.byteLength(JSON.stringify(record), 'utf8');
    if (records.length && bytes + size > maxPage) break;
    records.push(record);
    bytes += size;
  }
  const more = records.length < rows.length;
  const oldest = records.at(-1);
  return metadata
    ? { records: records.reverse(), nextBeforeTurn: null, nextBeforeTurnId: more ? oldest!.turnId : null }
    : { records: records.reverse(), nextBeforeTurn: more ? oldest!.turn : null };
}

export async function createDatabaseMemory(db: Database): Promise<{ tsp: TspService; tasks: TaskSummaryService; serialize: <T>(work: () => Promise<T>) => Promise<T> }> {
  // Retain the existing worker-zero allocator: one application writer per database.
  // A unique index and CREATE (not UPSERT) reject allocation collisions.
  const latest = await db.rows('SELECT orderKey FROM tsp ORDER BY orderKey DESC LIMIT 1;');
  let last = latest.length ? BigInt((latest[0] as { orderKey: string }).orderKey) : 0n;
  let pending: Promise<unknown> = Promise.resolve();
  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const result = pending.then(work);
    pending = result.then(() => undefined, () => undefined);
    return result;
  }
  async function byId(turnId: string) {
    return (await db.rows('SELECT ' + turnFields + ' FROM type::record("tsp", $id);', { id: turnId })).map(decodeTurn)[0];
  }
  async function bySession(sessionId: string, turn: number) {
    return (await db.rows('SELECT ' + turnFields + ' FROM tsp WHERE sessionId = $sessionId AND turn = $turn LIMIT 1;', { sessionId, turn })).map(decodeTurn)[0];
  }
  const tsp: TspService = {
    async write(input, log = debug) {
      const parsed = recordSchema.safeParse(input);
      if (!parsed.success) throw new FileError(400, 'Invalid TSP arguments.');
      const original = parsed.data;
      if (Buffer.byteLength(original.summary, 'utf8') > maxTspSummaryBytes) throw new FileError(413, 'TSP summary exceeds 16 KiB; compress before writing.');
      return serialize(async () => {
        const previous = await bySession(original.sessionId, original.turn);
        if (previous?.source && original.source && previous.source !== original.source)
          throw new FileError(409, 'Source conflicts with the existing Turn; use a distinct Session ID.');
        // Reserve before the write: an uncertain outcome must never reuse an ID.
        const turnId = previous?.turnId ?? (last = nextTurnId(last)).toString();
        const record = buildTurn(original, turnId, previous);
        if (record === previous) return turnId;
        const bytes = checkSize(record);
        log('tsp.write.begin', { turnId, bytes });
        const verb = previous ? 'UPDATE' : 'CREATE';
        const write = verb + ' type::record("tsp", $id) CONTENT $data RETURN NONE;';
        const vars = { id: turnId, data: { ...record, orderKey: orderKey(turnId) } };
        await db.query(write, vars);
        log('tsp.write.complete', { turnId, bytes });
        return turnId;
      });
    },
    async get(input, log = debug) {
      const parsed = getSchema.safeParse(input);
      if (!parsed.success) throw new FileError(400, 'Invalid TSP arguments.');
      const q = parsed.data;
      if ('turnId' in q || ('sessionId' in q && 'turn' in q)) {
        const record = 'turnId' in q ? await byId(q.turnId) : await bySession(q.sessionId, q.turn);
        if (!record) throw new FileError(404, 'TSP does not exist.');
        log('tsp.read.complete', { turnId: record.turnId });
        return { records: [record], nextBeforeTurn: null };
      }
      const conditions: string[] = [];
      const limit = q.limit ?? 10;
      const vars: Record<string, unknown> = { count: limit + 1 };
      const metadata = !('sessionId' in q);
      if ('sessionId' in q) {
        conditions.push('sessionId = $sessionId');
        vars.sessionId = q.sessionId;
        if (q.beforeTurn !== undefined) {
          conditions.push('turn < $cursorBefore');
          vars.cursorBefore = q.beforeTurn;
        }
      } else {
        if (q.source !== undefined) { conditions.push('source = $source'); vars.source = q.source; }
        if (q.project !== undefined) { conditions.push('project = $project'); vars.project = q.project; }
        if (q.from !== undefined || q.to !== undefined) conditions.push(timeCondition(q.from,q.to));
        if (q.from !== undefined) vars.from = q.from;
        if (q.to !== undefined) vars.to = q.to;
        if (q.beforeTurnId !== undefined) { conditions.push('orderKey < $cursorBefore'); vars.cursorBefore = orderKey(q.beforeTurnId); }
      }
      const result = await db.rows('SELECT ' + turnFields + ' FROM tsp WHERE ' + conditions.join(' AND ') +
        ' ORDER BY ' + (metadata ? 'orderKey' : 'turn') + ' DESC LIMIT $count;', vars);
      const output = page(result.map(decodeTurn), limit, metadata);
      log('tsp.query.complete', { records: output.records.length });
      return output;
    },
  };
  const tasks: TaskSummaryService = {
    async set(input, log = debug) {
      const parsed = setTaskSummarySchema.safeParse(input);
      if (!parsed.success) throw new FileError(400, 'Invalid Task Summary arguments.');
      const taskId = (parsed.data.taskId ?? randomUUID()).toLowerCase();
      const record: TaskSummary = { ...parsed.data, taskId };
      const bytes = checkSize(record);
      return serialize(async () => {
        await validateTurnRefs(db, taskRefs(record));
        await db.query('UPSERT type::record("task_summary", $id) CONTENT $data RETURN NONE;', { id: taskId, data: record });
        log('task.write.complete', { taskId, bytes, summarized: record.summarized.length, new: record.new.length });
        return taskId;
      });
    },
    async get(input, log = debug) {
      const parsed = getTaskSummarySchema.safeParse(input);
      if (!parsed.success) throw new FileError(400, 'Invalid Task Summary arguments.');
      const taskId = parsed.data.taskId.toLowerCase();
      return serialize(async () => {
        const selected = ['taskId', ...parsed.data.fields.map(field => field === 'new' ? '`new`' : field)].join(', ');
        const rows = await db.rows('SELECT ' + selected + ' FROM type::record("task_summary", $id);', { id: taskId });
        if (!rows.length) throw new FileError(404, 'Task does not exist.');
        const record = projectTask(projectedTaskSchema.parse(rows[0]), parsed.data);
        let bytes = Buffer.byteLength(JSON.stringify(record));
        for (const field of expandedTaskLists(parsed.data)) {
          const turns = new Map<string, StoredTurn>();
          const refs = record[field]!;
          for (const ids of batches(refs, 10)) {
            for (const row of await db.rows('SELECT ' + turnFields + ' FROM tsp WHERE orderKey IN $keys;', { keys: ids.map(orderKey) })) {
              const turn = decodeTurn(row);
              bytes += Buffer.byteLength(JSON.stringify(turn));
              if (bytes > maxPage) throw new FileError(413, 'Expanded Task exceeds 4 MiB; request fewer fields or includeTSP:false.');
              turns.set(turn.turnId, turn);
            }
          }
          record[field === 'new' ? 'newRecords' : 'summarizedRecords'] = refs.map(id => {
            const turn = turns.get(id);
            if (!turn) throw new FileError(422, 'Referenced TSP does not exist.');
            return turn;
          });
        }
        log('task.read.complete', { taskId, fields: parsed.data.fields.join(',') });
        return record;
      });
    },
  };
  return { tsp, tasks, serialize };
}

// Import only already migrated canonical JSON. Refuse conflicting data, never overwrite.
export async function importTurn(db: Database, input: unknown): Promise<boolean> {
  const record = normalizeIdentifiedTurn(input);
  checkSize(record);
  const rows = await db.rows('SELECT ' + turnFields + ' FROM tsp WHERE orderKey = $key OR (sessionId = $sessionId AND turn = $turn);',
    { key: orderKey(record.turnId), sessionId: record.sessionId, turn: record.turn });
  if (rows.length) {
    if (rows.length !== 1 || JSON.stringify(decodeTurn(rows[0])) !== JSON.stringify(storedRecordSchema.parse(record)))
      throw new Error('Conflicting TSP in destination.');
    return false;
  }
  await db.query('CREATE type::record("tsp", $id) CONTENT $data RETURN NONE;',
    { id: record.turnId, data: { ...record, orderKey: orderKey(record.turnId) } });
  return true;
}
export async function importTask(db: Database, record: TaskSummary): Promise<boolean> {
  checkSize(record);
  await validateTurnRefs(db, taskRefs(record));
  const rows = await db.rows('SELECT ' + taskFields + ' FROM type::record("task_summary", $id);', { id: record.taskId });
  if (rows.length) {
    if (JSON.stringify(taskSummarySchema.parse(rows[0])) !== JSON.stringify(taskSummarySchema.parse(record)))
      throw new Error('Conflicting Task Summary in destination.');
    return false;
  }
  await db.query('CREATE type::record("task_summary", $id) CONTENT $data RETURN NONE;', { id: record.taskId, data: record });
  return true;
}
