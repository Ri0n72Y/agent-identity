import { FileError } from '../filesystem/types.ts';
import type { Database } from './surreal.ts';
import { storedRecordSchema } from '../tsp/protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import { normalizeIdentifiedTurn } from '../tsp/time.ts';
import { taskSummarySchema, taskRefs } from '../task-summary/protocol.ts';
import type { TaskSummary } from '../task-summary/protocol.ts';

const maxRecord = 1024 * 1024;
export const maxPage = 4 * maxRecord;
// Lexicographic ordering of fixed-width decimal strings preserves 63-bit precision.
// External IDs and all API representations remain unchanged.
export const orderKey = (id: string) => id.padStart(19, '0');
export const turnFields = 'sessionId, turn, summary, turnId, source, project, timestamp, createdAt, updatedAt, orderKey';
// Match the protocol's Date/toISOString millisecond precision. Historical
// rows need not have the same UTC offset or fractional-second spelling.
export const effectiveTime = 'time::millis(<datetime> (timestamp ?? createdAt))';
export function timeCondition(from?: string, to?: string) {
  return [from !== undefined ? effectiveTime + ' >= time::millis(<datetime> $from)' : '',
    to !== undefined ? effectiveTime + ' < time::millis(<datetime> $to)' : ''].filter(Boolean).join(' AND ');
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
export function checkSize(value: unknown) {
  const bytes = Buffer.byteLength(JSON.stringify(value, null, 2) + '\n', 'utf8');
  if (bytes > maxRecord) throw new FileError(413, 'Memory record exceeds 1 MiB.');
  return bytes;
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
