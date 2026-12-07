import { z } from 'zod';
import { isTurnId } from './identity.ts';

// Same record fields and turn identity as dsh-tsp (PR #29).
// The byte bound keeps the hex directory name within filesystem component limits.
const sessionId = z.string().min(1).refine(value =>
  value.isWellFormed() && value.trim().length > 0 && Buffer.byteLength(value, 'utf8') <= 120,
  'Expected a nonempty Session ID of at most 120 UTF-8 bytes.');
const turn = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export const recordSchema = z.object({
  sessionId,
  turn,
  summary: z.string().refine(value => value.trim().length > 0, 'Expected a nonempty summary.'),
}).strict();

export const turnIdSchema = z.string().refine(isTurnId, 'Expected a local Snowflake Turn ID.');
export const storedRecordSchema = recordSchema.extend({ turnId: turnIdSchema });

export const getSchema = z.union([
  z.object({ turnId: turnIdSchema }).strict(),
  z.object({ sessionId, turn }).strict(),
  z.object({
    sessionId,
    beforeTurn: turn.optional(),
    limit: z.number().int().min(1).max(20).optional(),
  }).strict(),
]);

export type TurnSummaryRecord = z.infer<typeof recordSchema>;
export type StoredTurn = z.infer<typeof storedRecordSchema>;
export type GetTsp = z.infer<typeof getSchema>;
