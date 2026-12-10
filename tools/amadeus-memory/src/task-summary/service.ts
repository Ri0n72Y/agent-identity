import type { DebugLog } from '../debug.ts';
import type { GetTaskSummary, SetTaskSummary, TaskRead } from './protocol.ts';

export interface TaskSummaryService {
  set(input: SetTaskSummary, log?: DebugLog): Promise<string>;
  get(query: GetTaskSummary, log?: DebugLog): Promise<TaskRead>;
}
