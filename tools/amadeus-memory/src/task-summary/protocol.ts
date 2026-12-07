import { z } from 'zod';
import { turnIdSchema } from '../tsp/protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';

const taskId = z.uuidv4();
const text = z.string().refine(value => value.trim().length > 0, 'Expected a nonempty summary.');
const fields = z.object({
  taskId,
  summary: text.nullable(),
  summarized: z.array(turnIdSchema),
  new: z.array(turnIdSchema),
}).strict();
function validTask(task: { summary: string | null; summarized: string[]; new: string[] }) {
  const ids = [...task.summarized, ...task.new];
  return ids.length > 0 && new Set(ids).size === ids.length &&
    (task.summary === null) === (task.summarized.length === 0);
}
const invalidTask = 'Task references must be nonempty, unique across both lists; summary is null exactly when summarized is empty.';
export const taskSummarySchema = fields.refine(validTask, invalidTask);
export const setTaskSummarySchema = fields.extend({ taskId: taskId.optional() }).refine(validTask, invalidTask);
export const getTaskSummarySchema = z.object({ taskId, view: z.enum(['expanded', 'index']).default('expanded') }).strict();

// Only the explicit legacy JSON import and historical FS service accept the old shape.
export const legacyTaskSummarySchema = z.object({
  taskId, summary: text, sources: z.array(turnIdSchema).min(1),
}).strict();
export function convertLegacyTask(value: unknown): TaskSummary {
  const old = legacyTaskSummarySchema.parse(value);
  return taskSummarySchema.parse({ taskId: old.taskId, summary: old.summary, summarized: old.sources, new: [] });
}
export type TaskSummary = z.infer<typeof taskSummarySchema>;
export type SetTaskSummary = z.infer<typeof setTaskSummarySchema>;
export type GetTaskSummary = z.input<typeof getTaskSummarySchema>;
export type TaskRead = TaskSummary & { newRecords?: StoredTurn[] };
export const taskRefs = (task: TaskSummary) => [...task.summarized, ...task.new];
