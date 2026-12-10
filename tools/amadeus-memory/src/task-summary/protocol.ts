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
// Creation and deliberate regrouping replace the full record. Ordinary
// compression declares the full coverage of the new summary, not a stale new list.
export const replaceTaskSummarySchema = fields.extend({ taskId: taskId.optional() }).refine(validTask, invalidTask);
export const compressTaskSummarySchema = z.object({
  taskId, summary: text, summarized: z.array(turnIdSchema).min(1)
    .refine(ids=>new Set(ids).size===ids.length,'Expected distinct covered Turn IDs.'),
}).strict();
export const setTaskSummarySchema = z.union([replaceTaskSummarySchema,compressTaskSummarySchema]);
export const taskFieldNames = ['summary', 'summarized', 'new'] as const;
export const getTaskSummarySchema = z.object({
  taskId,
  fields: z.array(z.enum(taskFieldNames)).min(1).max(3)
    .refine(values => new Set(values).size === values.length).default([...taskFieldNames]),
  includeTSP: z.boolean().optional(),
}).strict();
export const projectedTaskSchema = fields.partial().required({ taskId: true });

// Only the explicit legacy JSON import and historical FS service accept the old shape.
export const legacyTaskSummarySchema = z.object({
  taskId, summary: text, sources: z.array(turnIdSchema).min(1),
}).strict();
export function convertLegacyTask(value: unknown): TaskSummary {
  const old = legacyTaskSummarySchema.parse(value);
  return taskSummarySchema.parse({ taskId: old.taskId, summary: old.summary, summarized: old.sources, new: [] });
}
export type TaskSummary = z.infer<typeof taskSummarySchema>;
export type ReplaceTaskSummary = z.infer<typeof replaceTaskSummarySchema>;
export type SetTaskSummary = z.infer<typeof setTaskSummarySchema>;
export type GetTaskSummary = z.input<typeof getTaskSummarySchema>;
export type TaskRead = z.infer<typeof projectedTaskSchema> & { summarizedRecords?: StoredTurn[]; newRecords?: StoredTurn[] };
export type TaskQuery = z.output<typeof getTaskSummarySchema>;
export function projectTask(record: z.infer<typeof projectedTaskSchema>, query: TaskQuery): TaskRead {
  const selected: TaskRead = { taskId: record.taskId };
  for (const field of query.fields) {
    if (record[field] === undefined) throw new Error('Missing persisted Task field.');
    if (field === 'summary') selected.summary = record.summary;
    else selected[field] = record[field];
  }
  return selected;
}
export function expandedTaskLists(query: TaskQuery): ('summarized' | 'new')[] {
  return (['summarized', 'new'] as const).filter(field =>
    query.fields.includes(field) && (query.includeTSP ?? field === 'new'));
}
export const taskRefs = (task: Pick<TaskSummary,'summarized'|'new'>) => [...task.summarized, ...task.new];
