import { randomUUID } from 'node:crypto';
import { debug } from '../debug.ts';
import type { DebugLog } from '../debug.ts';
import { FileError } from '../filesystem/types.ts';
import type { FileSystemService } from '../filesystem/types.ts';
import type { TspService } from '../tsp/service.ts';
import { getTaskSummarySchema, taskSummarySchema, writeTaskSummarySchema } from './protocol.ts';
import type { GetTaskSummary, TaskSummary, WriteTaskSummary } from './protocol.ts';

const directory = 'task-summary';
const recordPath = (taskId: string) => directory + '/' + taskId.toLowerCase() + '.json';

export interface TaskSummaryService {
  write(input: WriteTaskSummary, log?: DebugLog): Promise<string>;
  get(query: GetTaskSummary, log?: DebugLog): Promise<TaskSummary>;
}

export function createTaskSummaryService(fs: FileSystemService, tsp: TspService): TaskSummaryService {
  return {
    async write(input, log = debug) {
      const parsed = writeTaskSummarySchema.safeParse(input);
      if (!parsed.success) throw new FileError(400, 'Invalid Task Summary arguments.');
      const record: TaskSummary = { ...parsed.data, taskId: (parsed.data.taskId ?? randomUUID()).toLowerCase() };
      const text = JSON.stringify(record, null, 2) + '\n';
      const bytes = Buffer.byteLength(text, 'utf8');
      if (bytes > 1024 * 1024) throw new FileError(413, 'Task Summary exceeds 1 MiB.');
      const path = recordPath(record.taskId);
      log('task.write.begin', { path, bytes, sources: record.sources.length });
      for (const turnId of record.sources) {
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
      log('task.write.complete', { path, bytes, sources: record.sources.length });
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
      const record = taskSummarySchema.safeParse(value);
      if (!record.success || record.data.taskId !== taskId) {
        log('task.read.invalid', { path, reason: 'Persisted identity or schema mismatch.' });
        throw new Error('Persisted Task Summary identity or schema mismatch.');
      }
      log('task.read.complete', { path, bytes: Buffer.byteLength(text, 'utf8'), sources: record.data.sources.length });
      return record.data;
    },
  };
}
