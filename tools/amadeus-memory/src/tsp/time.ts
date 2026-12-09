import { snowflakeEpoch } from './identity.ts';
import { identifiedRecordSchema } from './protocol.ts';
import type { StoredTurn, TurnSummaryRecord } from './protocol.ts';

/** @summary Historical event override takes precedence over server creation time. */
export function eventTime(record: Pick<StoredTurn,'timestamp'|'createdAt'>): string {
  return record.timestamp ?? record.createdAt;
}

/** @summary Recover an old record's allocation time, not an invented event or revision time. */
export function normalizeIdentifiedTurn(input: unknown): StoredTurn {
  const record = identifiedRecordSchema.parse(input);
  if ('createdAt' in record) return record;
  return { ...record, createdAt: new Date(snowflakeEpoch + Number(BigInt(record.turnId) >> 22n)).toISOString(), updatedAt: null };
}

/** @summary Create or revise a record from authoritative server time; identical retries are no-ops. */
export function buildTurn(input: TurnSummaryRecord, turnId: string, previous?: StoredTurn, now = new Date().toISOString()): StoredTurn {
  const record: StoredTurn = {
    sessionId: input.sessionId, turn: input.turn, summary: input.summary, turnId,
    source: input.source ?? previous?.source ?? null,
    project: input.project ?? previous?.project ?? null,
    timestamp: input.timestamp === undefined ? previous?.timestamp ?? null : input.timestamp,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
  if (previous && previous.summary === record.summary && previous.source === record.source &&
      previous.project === record.project && previous.timestamp === record.timestamp) return previous;
  return record;
}
