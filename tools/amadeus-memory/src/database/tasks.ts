import { randomUUID } from 'node:crypto';
import { FileError } from '../filesystem/types.ts';
import type { DebugLog } from '../debug.ts';
import type { Database } from './surreal.ts';
import type { WriteState } from './write-state.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import { setTaskSummarySchema,getTaskSummarySchema,taskRefs,projectedTaskSchema,projectTask,expandedTaskLists } from '../task-summary/protocol.ts';
import type { TaskSummary } from '../task-summary/protocol.ts';
import type { TaskSummaryService } from '../task-summary/service.ts';
import { maxPage,checkSize,validateTurnRefs,taskFields,turnFields,batches,orderKey,decodeTurn } from './memory.ts';

/** @summary Create Task operations using the same writer service as TSP and Diary. */
export function createTasks(db:Database,state:WriteState,debug:DebugLog):TaskSummaryService {
  const {serialize}=state;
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
  return tasks;
}
