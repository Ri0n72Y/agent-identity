import { z } from 'zod';
import { isTurnId } from './identity.ts';

// Session/turn remain the compatibility locator, not the independent Turn identity.
const sessionId = z.string().min(1).refine(value =>
  value.isWellFormed() && value.trim().length > 0 && Buffer.byteLength(value, 'utf8') <= 120,
  'Expected a nonempty Session ID of at most 120 UTF-8 bytes.');
const turn = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const maxTspSummaryBytes = 16 * 1024;
const summary = z.string().refine(value => value.trim().length > 0, 'Expected a nonempty summary.');
const label = (max: number) => z.string().min(1).max(max).refine(value =>
  value.isWellFormed() && value.trim() === value && !/[\x00-\x1f\x7f]/.test(value),
  'Expected a nonempty, trimmed metadata label.');
const source = label(64);
const timestamp = z.iso.datetime({ offset: true })
  .refine(value => Number.isFinite(Date.parse(value)), 'Expected a valid event timestamp.')
  .transform(value => new Date(value).toISOString());
const limit = z.number().int().min(1).max(20).optional();

const legacyRecordSchema = z.object({ sessionId, turn, summary }).strict();
export const turnIdSchema = z.string().refine(isTurnId, 'Expected a local Snowflake Turn ID.');
const legacyStoredRecordSchema = legacyRecordSchema.extend({ turnId: turnIdSchema });

const metadataSchema = z.object({
  source: source.nullable(),
  timestamp: timestamp.nullable(),
}).strict();
export const unknownMetadata = { source: null, timestamp: null } as const;
export type TurnMetadata = z.infer<typeof metadataSchema>;

// Source omission or null preserves prior metadata. Timestamp omission preserves; explicit null clears the historical override.
export const recordSchema = legacyRecordSchema.extend({
  source: metadataSchema.shape.source.optional(),
  timestamp: metadataSchema.shape.timestamp.optional(),
});
// Task membership is a write operation, never a field of the stored Turn.
export const writeTspSchema = recordSchema.extend({
  taskIds: z.array(z.uuidv4().transform(id=>id.toLowerCase()))
    .refine(ids=>new Set(ids).size===ids.length,'Expected distinct Task IDs.').optional(),
});
export type WriteTsp = z.infer<typeof writeTspSchema>;
export const oldStoredRecordSchema = legacyStoredRecordSchema.extend(metadataSchema.shape);
export const storedRecordSchema = oldStoredRecordSchema.extend({createdAt:timestamp,updatedAt:timestamp.nullable()});
// Historical imports may still contain the retired project label. Strip it
// at the import boundary, never accept it as part of a new TSP write.
const retiredProject = {project:label(256).nullable().optional()};
export const identifiedRecordSchema = z.union([
  storedRecordSchema.extend(retiredProject).transform(({project,...record})=>record),
  oldStoredRecordSchema.extend(retiredProject).transform(({project,...record})=>record),
]);
export const migrationRecordSchema = z.union([
  identifiedRecordSchema, legacyStoredRecordSchema, legacyRecordSchema,
]);

export const metadataQuerySchema = z.object({
  source: source.optional(),
  from: timestamp.optional(),
  to: timestamp.optional(),
  beforeTurnId: turnIdSchema.optional(),
  limit,
}).strict().refine(q =>
  q.source !== undefined || q.from !== undefined || q.to !== undefined,
  'Expected at least one metadata filter.')
  .refine(q => !q.from || !q.to || Date.parse(q.from) < Date.parse(q.to),
    'Expected from before to.');

export const getSchema = z.union([
  z.object({ turnId: turnIdSchema }).strict(),
  z.object({ sessionId, turn }).strict(),
  z.object({ sessionId, beforeTurn: turn.optional(), limit }).strict(),
  metadataQuerySchema,
]);

export type TurnSummaryRecord = z.infer<typeof recordSchema>;
export type StoredTurn = z.infer<typeof storedRecordSchema>;
export type GetTsp = z.infer<typeof getSchema>;
