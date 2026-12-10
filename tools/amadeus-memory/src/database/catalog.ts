import { FileError } from '../filesystem/types.ts';
import type { Database } from './surreal.ts';
import { decodeTurn, orderKey, turnFields, taskFields, batches, timeCondition, effectiveTime } from './memory.ts';
import { taskSummarySchema, projectedTaskSchema, taskRefs } from '../task-summary/protocol.ts';
import { storedRecordSchema } from '../tsp/protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import { eventTime } from '../tsp/time.ts';
import { taskTimeRange } from '../task-summary/time.ts';
import type { TaskSummary } from '../task-summary/protocol.ts';
import { listTasksSchema, listTurnsSchema } from '../short-memory/protocol.ts';
import type { ListTasks, ListTurns, SortOrder } from '../short-memory/protocol.ts';
import { diarySchema } from '../short-memory/protocol.ts';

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
const originSchema = storedRecordSchema.pick({ turnId: true, timestamp: true, createdAt: true });
const taskIndexSchema = projectedTaskSchema.pick({taskId:true,summarized:true,new:true}).required();
type TaskIndex = Pick<TaskSummary,'taskId'|'summarized'|'new'>;

export function createCatalog(db: Database) {
  /** @summary Read distinct metadata labels across all TSPs, without fetching prose. */
  async function turnFilters() {
    async function labels(field:'project'|'source') {
      const rows=await db.rows('SELECT '+field+' FROM tsp WHERE '+field+' != NONE AND '+field+' != NULL GROUP BY '+field+';');
      return rows.map(row=>storedRecordSchema.shape[field].parse((row as Record<string,unknown>)[field]))
        .filter((value):value is string=>value!==null).sort((a,b)=>a.localeCompare(b));
    }
    const [project,source]=await Promise.all([labels('project'),labels('source')]);
    return {project,source};
  }
  async function listTurns(input: ListTurns) {
    const parsed = listTurnsSchema.safeParse(input);
    if (!parsed.success) throw new FileError(400, 'Invalid TSP list arguments.');
    const q = parsed.data;
    const conditions: string[] = [];
    const vars: Record<string, unknown> = { count: q.limit + 1 };
    if (q.sessionId !== undefined) { conditions.push('sessionId = $sessionId'); vars.sessionId=q.sessionId; }
    for (const field of ['source','project'] as const)
      if (q[field]?.length) { conditions.push(field + ' IN $' + field); vars[field] = q[field]; }
    if (q.from || q.to) conditions.push(timeCondition(q.from,q.to));
    if (q.from) vars.from = q.from;
    if (q.to) vars.to = q.to;
    const direction=q.order==='asc'?'ASC':'DESC', op=q.order==='asc'?'>':'<';
    if (q.beforeTurnId) {
      // The cursor identifies the last record on the previous page. The same
      // time + ID tie-breaker works in either direction and across backfills.
      const cursor=(await db.rows('SELECT turnId, timestamp, createdAt FROM tsp WHERE orderKey = $key;', {key:orderKey(q.beforeTurnId)})).map(row=>originSchema.parse(row))[0];
      if (!cursor) throw new FileError(400,'TSP cursor no longer exists; reset pagination.');
      vars.cursorTime=Date.parse(eventTime(cursor)); vars.cursorKey=orderKey(cursor.turnId);
      conditions.push('(' + effectiveTime + ' ' + op + ' $cursorTime OR (' + effectiveTime + ' = $cursorTime AND orderKey ' + op + ' $cursorKey))');
    }
    const rows = await db.rows('SELECT ' + turnFields + ', ' + effectiveTime + ' AS eventTime FROM tsp' +
      (conditions.length ? ' WHERE ' + conditions.join(' AND ') : '') + ' ORDER BY eventTime ' + direction + ', orderKey ' + direction + ' LIMIT $count;', vars);
    const { records, more } = bounded(rows.map(row=>{
      const {eventTime:time,...record}=row as {eventTime:number};
      const decoded=decodeTurn(record);
      if(!Number.isSafeInteger(time) || time!==Date.parse(eventTime(decoded))) throw new Error('Invalid effective time.');
      return decoded;
    }), q.limit);
    return { records, nextBeforeTurnId: more ? records.at(-1)!.turnId : null };
  }
  async function listTasks(input: ListTasks) {
    const parsed = listTasksSchema.safeParse(input);
    if (!parsed.success) throw new FileError(400, 'Invalid Task list arguments.');
    const q = parsed.data;
    if(q.order) return tasksByTime(q.order,q.limit,q.afterTaskId);
    const rows = await db.rows('SELECT ' + taskFields + ' FROM task_summary' +
      (q.afterTaskId ? ' WHERE taskId > $cursorAfter' : '') + ' ORDER BY taskId ASC LIMIT $count;',
      { ...(q.afterTaskId ? { cursorAfter: q.afterTaskId } : {}), count: q.limit + 1 });
    const { records, more } = bounded(rows.map(row => taskSummarySchema.parse(row)), q.limit);
    return { records: await withTimeRanges(records), nextAfterTaskId: more ? records.at(-1)!.taskId : null };
  }
  /** @summary Sort the derived Task time index before loading the selected page of summaries. */
  async function tasksByTime(order:SortOrder,limit:number,after?:string) {
    const index: {taskId:string;timeRange:ReturnType<typeof taskTimeRange>}[]=[];
    let cursor:string|undefined;
    while(true) {
      const rows=await db.rows('SELECT taskId, summarized, `new` FROM task_summary' +
        (cursor?' WHERE taskId > $cursorAfter':'')+' ORDER BY taskId ASC LIMIT 20;',
        cursor?{cursorAfter:cursor}:{});
      const refs=rows.map(row=>taskIndexSchema.parse(row));
      for(const {taskId,timeRange} of await withTimeRanges(refs)) index.push({taskId,timeRange});
      if(rows.length<20) break;
      cursor=refs.at(-1)!.taskId;
    }
    const sign=order==='asc'?1:-1;
    index.sort((a,b)=>sign*((a.timeRange.end??'').localeCompare(b.timeRange.end??'') || a.taskId.localeCompare(b.taskId)));
    const offset=after?index.findIndex(task=>task.taskId===after)+1:0;
    if(after && !offset) throw new FileError(400,'Task cursor no longer exists; reset pagination.');
    const page=index.slice(offset,offset+limit+1);
    if(!page.length) return {records:[],nextAfterTaskId:null};
    const rows=await db.rows('SELECT '+taskFields+' FROM task_summary WHERE taskId IN $ids;', {ids:page.map(t=>t.taskId)});
    const byId=new Map(rows.map(row=>{const task=taskSummarySchema.parse(row);return [task.taskId,task] as const;}));
    const {records,more}=bounded(page.map(({taskId,timeRange})=>{
      const task=byId.get(taskId);
      if(!task) throw new FileError(409,'Task list changed; reload the page.');
      return {...task,timeRange};
    }),limit);
    return {records,nextAfterTaskId:more?records.at(-1)!.taskId:null};
  }
  /** @summary Resolve source times in batches without loading any TSP prose. */
  async function withTimeRanges<T extends TaskIndex>(tasks: T[]) {
    const times = new Map<string, string>();
    for (const ids of batches([...new Set(tasks.flatMap(taskRefs))], 100)) {
      const rows = await db.rows('SELECT turnId, timestamp, createdAt FROM tsp WHERE orderKey IN $keys;', { keys: ids.map(orderKey) });
      for (const row of rows) {
        const source = originSchema.parse(row);
        times.set(source.turnId, eventTime(source));
      }
    }
    return tasks.map(task => ({ ...task, timeRange: taskTimeRange(taskRefs(task).map(id => {
      if (!times.has(id)) throw new FileError(422, 'Referenced Task source does not exist.');
      return times.get(id)!;
    })) }));
  }

  /** @summary Load date-range source metadata, without fetching compressed-day TSP prose. */
  async function rangeOrigins(from: string, to: string) {
    const origins: {turnId:string;eventTime:string}[] = [];
    let bytes = 0, cursor: string | undefined;
    while (true) {
      const rows = await db.rows('SELECT turnId, timestamp, createdAt, orderKey FROM tsp WHERE ' + timeCondition(from,to) +
        (cursor ? ' AND orderKey > $cursorAfter' : '') + ' ORDER BY orderKey ASC LIMIT 1000;',
        { from, to, ...(cursor ? { cursorAfter: cursor } : {}) });
      for (const row of rows) {
        const {orderKey: key,...fields}=row as {orderKey:string;turnId:string;timestamp:string|null;createdAt:string};
        const origin = originSchema.parse(fields);
        if(key!==orderKey(origin.turnId)) throw new Error('Invalid persisted Turn ordering.');
        bytes += Buffer.byteLength(JSON.stringify(origin));
        if (bytes > maxBytes) throw new FileError(413, 'Date-range source index exceeds 4 MiB; read fewer days.');
        origins.push({turnId:origin.turnId,eventTime:eventTime(origin)});
      }
      if (rows.length < 1000) break;
      cursor = orderKey(origins.at(-1)!.turnId);
    }
    return origins;
  }

  /** @summary Fetch original prose only for sources selected by the daily read. */
  async function turnsByIds(turnIds: string[]) {
    const records: StoredTurn[] = [];
    let bytes = 0;
    for (const ids of batches(turnIds, 20)) {
      const rows = await db.rows('SELECT ' + turnFields + ' FROM tsp WHERE orderKey IN $keys;', {keys:ids.map(orderKey)});
      for (const row of rows) {
        const turn = decodeTurn(row);
        bytes += Buffer.byteLength(JSON.stringify(turn));
        if (bytes > maxBytes) throw new FileError(413, 'Raw TSP data exceeds 4 MiB; read fewer days or page get_tsp.');
        records.push(turn);
      }
    }
    return records.sort((a,b)=>eventTime(a).localeCompare(eventTime(b)) || orderKey(a.turnId).localeCompare(orderKey(b.turnId)));
  }

  /** @summary Fetch the selected existing diaries in bounded batches. */
  async function diariesForDates(dates: string[]) {
    const diaries = [];
    let bytes = 0;
    for (const group of batches(dates, 20)) {
      const rows = await db.rows('SELECT date, summary FROM diary WHERE date IN $dates;', {dates:group});
      for (const row of rows) {
        const diary = diarySchema.parse(row);
        bytes += Buffer.byteLength(JSON.stringify(diary));
        if (bytes > maxBytes) throw new FileError(413, 'Diary data exceeds 4 MiB; read fewer days.');
        diaries.push(diary);
      }
    }
    return diaries;
  }

  /** @summary Resolve matching Tasks once for the selected range, retaining their source IDs for day mapping. */
  async function tasksForTurns(turnIds: string[]) {
    const tasks = new Map<string, TaskSummary>();
    for (const ids of batches(turnIds, 100)) {
      const rows = await db.rows('SELECT ' + taskFields + ' FROM task_summary WHERE summarized CONTAINSANY $ids OR `new` CONTAINSANY $ids;', { ids });
      for (const row of rows) {
        const task = taskSummarySchema.parse(row);
        tasks.set(task.taskId, task);
      }
    }
    return (await withTimeRanges([...tasks.values()])).map(task => ({
      taskId:task.taskId,timeRange:task.timeRange,turnIds:taskRefs(task),
    })).sort((a,b)=>a.taskId.localeCompare(b.taskId));
  }
  return { turnFilters, listTurns, listTasks, rangeOrigins, turnsByIds, diariesForDates, tasksForTurns };
}
export type Catalog = ReturnType<typeof createCatalog>;
