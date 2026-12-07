import { z } from 'zod';
import { turnIdSchema } from '../tsp/protocol.ts';

const taskId = z.uuidv4();
export const taskSummarySchema = z.object({
  taskId,
  summary: z.string().refine(value => value.trim().length > 0, 'Expected a nonempty summary.'),
  sources: z.array(turnIdSchema).min(1).max(100).refine(
    ids => new Set(ids).size === ids.length, 'Source Turn IDs must be unique.'),
}).strict();

export const writeTaskSummarySchema = taskSummarySchema.extend({ taskId: taskId.optional() });
export const getTaskSummarySchema = z.object({ taskId }).strict();
export type TaskSummary = z.infer<typeof taskSummarySchema>;
export type WriteTaskSummary = z.infer<typeof writeTaskSummarySchema>;
export type GetTaskSummary = z.infer<typeof getTaskSummarySchema>;
