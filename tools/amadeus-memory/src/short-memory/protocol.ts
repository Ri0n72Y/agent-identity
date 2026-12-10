import { z } from 'zod';
import { turnIdSchema } from '../tsp/protocol.ts';

const taskId = z.uuidv4().transform(id => id.toLowerCase());
export const entrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tsp'), id: turnIdSchema }).strict(),
  z.object({ type: z.literal('task'), id: taskId }).strict(),
]);
// Calendar dates are interpreted in the configured memory time zone.
export const daySchema = z.iso.date().refine(day => day >= '0001-01-01' && day < '9999-12-31');
const view = z.enum(['project', 'time']).optional();
const raw = z.boolean().optional();
const format = z.enum(['markdown', 'json']).optional();
export const getShortMemorySchema = z.union([
  z.object({ view, raw, format }).strict(),
  z.object({ date: daySchema, view, raw, format }).strict(),
  z.object({ from: daySchema, to: daySchema, view, raw, format }).strict()
    .refine(q => q.from <= q.to, 'Expected from on or before to.'),
]);
export const diarySchema = z.object({
  date: daySchema,
  summary: z.string().refine(s => s.trim().length > 0, 'Expected a nonempty diary.'),
}).strict();
export type Diary = z.infer<typeof diarySchema>;
const sortOrder = z.enum(['desc','asc']);
export type SortOrder = z.infer<typeof sortOrder>;
export const listTasksSchema = z.object({
  order: sortOrder.optional(), // absent preserves the MCP UUID cursor contract
  afterTaskId: taskId.optional(),
  limit: z.number().int().min(1).max(20).default(10),
}).strict();
const label = (max: number) => z.string().min(1).max(max).refine(s => s.trim() === s && !/[\x00-\x1f\x7f]/.test(s));
const date = z.iso.datetime({ offset: true }).refine(s => Number.isFinite(Date.parse(s))).transform(s => new Date(s).toISOString());
export const listTurnsSchema = z.object({
  order: sortOrder.default('desc'),
  sessionId: label(120).optional(), source: z.array(label(64)).optional(), project: z.array(label(256)).optional(),
  from: date.optional(), to: date.optional(), beforeTurnId: turnIdSchema.optional(),
  limit: z.number().int().min(1).max(20).default(10),
}).strict().refine(q => !q.from || !q.to || q.from < q.to, 'Expected from before to.');
export type MemoryRef = z.infer<typeof entrySchema>;
export type GetShortMemory = z.infer<typeof getShortMemorySchema>;
export type ListTasks = z.infer<typeof listTasksSchema>;
export type ListTurns = z.infer<typeof listTurnsSchema>;
