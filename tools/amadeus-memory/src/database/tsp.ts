import { FileError } from '../filesystem/types.ts';
import type { DebugLog } from '../debug.ts';
import type { Database } from './surreal.ts';
import type { WriteState } from './write-state.ts';
import { writeTspSchema, getSchema, maxTspSummaryBytes } from '../tsp/protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import { buildTurn } from '../tsp/time.ts';
import type { TspPage,TspService } from '../tsp/service.ts';
import { taskSummarySchema, taskRefs } from '../task-summary/protocol.ts';
import { maxPage,checkSize,orderKey,turnFields,timeCondition,decodeTurn,taskFields,batches } from './memory.ts';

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

/** @summary Create TSP operations around the writer plugin's queue and ID allocator. */
export function createTsp(db:Database,state:WriteState,debug:DebugLog):TspService {
  const {serialize,allocateTurnId}=state;
  async function byId(turnId: string) {
    return (await db.rows('SELECT ' + turnFields + ' FROM type::record("tsp", $id);', { id: turnId })).map(decodeTurn)[0];
  }
  async function bySession(sessionId: string, turn: number) {
    return (await db.rows('SELECT ' + turnFields + ' FROM tsp WHERE sessionId = $sessionId AND turn = $turn LIMIT 1;', { sessionId, turn })).map(decodeTurn)[0];
  }
  const tsp: TspService = {
    async write(input, log = debug) {
      const parsed = writeTspSchema.safeParse(input);
      if (!parsed.success) throw new FileError(400, 'Invalid TSP arguments.');
      const {taskIds=[],...original} = parsed.data;
      if (Buffer.byteLength(original.summary, 'utf8') > maxTspSummaryBytes) throw new FileError(413, 'TSP summary exceeds 16 KiB; compress before writing.');
      return serialize(async () => {
        const previous = await bySession(original.sessionId, original.turn);
        if (previous?.source && original.source && previous.source !== original.source)
          throw new FileError(409, 'Source conflicts with the existing Turn; use a distinct Session ID.');
        // Reserve before the write: an uncertain outcome must never reuse an ID.
        const turnId = previous?.turnId ?? allocateTurnId();
        const record = buildTurn(original, turnId, previous);
        // The shared writer owns both types of mutation. Validate all target
        // Tasks before persisting anything, even on an identical TSP retry.
        const statements:string[]=[];
        const vars:Record<string,unknown>={};
        const bytes=checkSize(record);
        if(record!==previous) {
          statements.push((previous?'UPDATE':'CREATE')+' type::record("tsp", $id) CONTENT $data RETURN NONE;');
          vars.id=turnId; vars.data={...record,orderKey:orderKey(turnId)};
        }
        for(const group of batches(taskIds,100)) {
          const tasks=(await db.rows('SELECT '+taskFields+' FROM task_summary WHERE taskId IN $ids;', {ids:group})).map(row=>taskSummarySchema.parse(row));
          if(tasks.length!==group.length) throw new FileError(422,'Referenced Task does not exist.');
          for(const task of tasks) {
            if(taskRefs(task).includes(turnId)) continue;
            const next={...task,new:[...task.new,turnId]};
            checkSize(next);
            const index=statements.length;
            statements.push('UPDATE type::record("task_summary", $task'+index+') SET `new` = $refs'+index+' RETURN NONE;');
            vars['task'+index]=task.taskId; vars['refs'+index]=next.new;
          }
        }
        if(!statements.length) return turnId;
        log('tsp.write.begin',{turnId,bytes,tasks:taskIds.length});
        // One native transaction commits the TSP and all reference updates together.
        await db.query(statements.length===1?statements[0]:'BEGIN TRANSACTION; '+statements.join(' ')+' COMMIT TRANSACTION;',vars);
        log('tsp.write.complete',{turnId,bytes,tasks:taskIds.length});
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
  return tsp;
}
