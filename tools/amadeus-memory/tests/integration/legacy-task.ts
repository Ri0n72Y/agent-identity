import { randomUUID } from 'node:crypto';
import { debug } from '../../src/debug.ts';
import type { DebugLog } from '../../src/debug.ts';
import { FileError } from '../../src/filesystem/types.ts';
import type { FileSystemService } from '../../src/filesystem/types.ts';
import type { TspService } from '../../src/tsp/service.ts';
import { getTaskSummarySchema, taskSummarySchema, replaceTaskSummarySchema, taskRefs, convertLegacyTask, projectTask, expandedTaskLists } from '../../src/task-summary/protocol.ts';
import type { GetTaskSummary, TaskSummary, ReplaceTaskSummary, TaskRead } from '../../src/task-summary/protocol.ts';

const directory = 'task-summary';
const recordPath = (taskId: string) => directory + '/' + taskId.toLowerCase() + '.json';

interface LegacyTaskService {
  set(input:ReplaceTaskSummary,log?:DebugLog):Promise<string>;
  get(query:GetTaskSummary,log?:DebugLog):Promise<TaskRead>;
}

export function createLegacyTaskService(fs: FileSystemService, tsp: Pick<TspService,'get'>): LegacyTaskService {
  return {
    async set(input, log = debug) {
      const parsed = replaceTaskSummarySchema.safeParse(input);
      if (!parsed.success) throw new FileError(400, 'Invalid Task Summary arguments.');
      const record: TaskSummary = { ...parsed.data, taskId: (parsed.data.taskId ?? randomUUID()).toLowerCase() };
      const text = JSON.stringify(record, null, 2) + '\n';
      const bytes = Buffer.byteLength(text, 'utf8');
      if (bytes > 1024 * 1024) throw new FileError(413, 'Task Summary exceeds 1 MiB.');
      const path = recordPath(record.taskId);
      log('task.write.begin', { path, bytes, sources: taskRefs(record).length });
      for (const turnId of taskRefs(record)) {
        try {
          await tsp.get({ turnId }, log);
        } catch (error) {
          if (error instanceof FileError && error.status === 404 ||
              error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            throw new FileError(422, 'Referenced TSP does not exist.');
          }
          throw error;
        }
      }
      await fs.mkdir(directory);
      await fs.write(path, text);
      log('task.write.complete', { path, bytes, sources: taskRefs(record).length });
      return record.taskId;
    },

    async get(input, log = debug) {
      const query = getTaskSummarySchema.safeParse(input);
      if (!query.success) throw new FileError(400, 'Invalid Task Summary arguments.');
      const taskId = query.data.taskId.toLowerCase();
      const path = recordPath(taskId);
      log('task.read.begin', { path });
      const text = await fs.read(path);
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        log('task.read.invalid', { path, reason: 'Invalid persisted JSON.' });
        throw new Error('Invalid persisted Task Summary JSON.');
      }
      const parsed = taskSummarySchema.safeParse(value);
      const record = parsed.success ? parsed.data : convertLegacyTask(value);
      if (record.taskId !== taskId) {
        log('task.read.invalid', { path, reason: 'Persisted identity or schema mismatch.' });
        throw new Error('Persisted Task Summary identity or schema mismatch.');
      }
      log('task.read.complete', { path, bytes: Buffer.byteLength(text, 'utf8'), sources: taskRefs(record).length });
      const result = projectTask(record, query.data);
      let bytes = Buffer.byteLength(JSON.stringify(result));
      for (const field of expandedTaskLists(query.data)) {
        const records = [];
        for (const turnId of record[field]) {
          const turn = (await tsp.get({ turnId }, log)).records[0];
          if (!turn) throw new FileError(422, 'Referenced TSP does not exist.');
          bytes += Buffer.byteLength(JSON.stringify(turn));
          if (bytes > 4 * 1024 * 1024) throw new FileError(413, 'Expanded Task exceeds 4 MiB; request fewer fields or includeTSP:false.');
          records.push(turn);
        }
        result[field === 'new' ? 'newRecords' : 'summarizedRecords'] = records;
      }
      return result;
    },
  };
}
