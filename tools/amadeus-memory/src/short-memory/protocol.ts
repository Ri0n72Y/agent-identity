import { z } from 'zod';
import { turnIdSchema } from '../tsp/protocol.ts';

const taskId = z.uuidv4().transform(id => id.toLowerCase());
export const entrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tsp'), id: turnIdSchema }).strict(),
  z.object({ type: z.literal('task'), id: taskId }).strict(),
]);
export const shortIndexSchema = z.object({
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  throughTurnId: turnIdSchema.nullable(),
  entries: z.array(entrySchema).max(200).refine(entries =>
    new Set(entries.map(e => e.type + ':' + e.id)).size === entries.length, 'Duplicate Short Memory reference.'),
}).strict();
export const getShortMemorySchema = z.object({
  view: z.enum(['project', 'time', 'index']).default('project'),
  pendingLimit: z.number().int().min(1).max(20).default(20),
}).strict();
export const listTasksSchema = z.object({
  afterTaskId: taskId.optional(),
  needsRefreshOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(20).default(10),
}).strict();
const label = (max: number) => z.string().min(1).max(max).refine(s => s.trim() === s && !/[\x00-\x1f\x7f]/.test(s));
const date = z.iso.datetime({ offset: true }).refine(s => Number.isFinite(Date.parse(s))).transform(s => new Date(s).toISOString());
export const listTurnsSchema = z.object({
  sessionId: label(120).optional(), source: label(64).optional(), project: label(256).optional(),
  from: date.optional(), to: date.optional(), beforeTurnId: turnIdSchema.optional(),
  limit: z.number().int().min(1).max(20).default(10),
}).strict().refine(q => !q.from || !q.to || q.from < q.to, 'Expected from before to.');
export type ShortIndex = z.infer<typeof shortIndexSchema>;
export type MemoryRef = z.infer<typeof entrySchema>;
export type GetShortMemory = z.infer<typeof getShortMemorySchema>;
export type ListTasks = z.infer<typeof listTasksSchema>;
export type ListTurns = z.infer<typeof listTurnsSchema>;
