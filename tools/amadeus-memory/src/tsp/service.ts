import { debug } from '../debug.ts';
import type { DebugLog } from '../debug.ts';
import { FileError } from '../filesystem/types.ts';
import type { FileSystemService } from '../filesystem/types.ts';
import { getSchema, migrationRecordSchema, recordSchema, storedRecordSchema, unknownMetadata, maxTspSummaryBytes } from './protocol.ts';
import type { GetTsp, StoredTurn, TurnMetadata, TurnSummaryRecord } from './protocol.ts';
import { nextTurnId } from './identity.ts';

const directory = 'tsp/turn-summary';
const MAX_RECORD_BYTES = 1024 * 1024;
const MAX_PAGE_BYTES = 4 * MAX_RECORD_BYTES;

export type TspPage = {
  records: StoredTurn[];
  nextBeforeTurn: number | null;
  nextBeforeTurnId?: string | null;
};

export interface TspService {
  write(record: TurnSummaryRecord, log?: DebugLog): Promise<string>;
  get(query: GetTsp, log?: DebugLog): Promise<TspPage>;
}

function sessionDirectory(sessionId: string): string {
  return directory + '/' + Buffer.from(sessionId, 'utf8').toString('hex');
}

function recordPath(sessionId: string, turn: number): string {
  return sessionDirectory(sessionId) + '/' + turn + '.json';
}

function missing(error: unknown): boolean {
  return error instanceof FileError && error.status === 404 ||
    error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function parseInput<T>(result: { success: true; data: T } | { success: false }): T {
  if (!result.success) throw new FileError(400, 'Invalid TSP arguments.');
  return result.data;
}

function serialize(record: StoredTurn): string {
  const text = JSON.stringify(record, null, 2) + '\n';
  if (Buffer.byteLength(text, 'utf8') > MAX_RECORD_BYTES) {
    throw new FileError(413, 'TSP record exceeds 1 MiB.');
  }
  return text;
}

function parseStored(text: string, sessionId: string, turn: number, legacy = false) {
  const value: unknown = JSON.parse(text);
  const result = (legacy ? migrationRecordSchema : storedRecordSchema).safeParse(value);
  if (!result.success || result.data.sessionId !== sessionId || result.data.turn !== turn) {
    throw new Error('Persisted TSP identity or schema mismatch.');
  }
  return result.data;
}

type Location = { sessionId: string; turn: number };
type IndexedTurn = Location & TurnMetadata;

function indexFields(record: StoredTurn): IndexedTurn {
  const { sessionId, turn, source, project, timestamp } = record;
  return { sessionId, turn, source, project, timestamp };
}

export async function createTspService(fs: FileSystemService): Promise<TspService> {
  // Canonical records remain in the original layout. Only the lookup map is in memory.
  // Rebuild once at startup; no persistent secondary index to synchronize.
  const byId = new Map<string, IndexedTurn>();
  const byPath = new Map<string, string>();
  let last = 0n;
  let pending: Promise<unknown> = Promise.resolve();

  function register(record: StoredTurn): void {
    const path = recordPath(record.sessionId, record.turn);
    if (byId.has(record.turnId) || byPath.has(path)) throw new Error('Duplicate persisted Turn ID.');
    byId.set(record.turnId, indexFields(record));
    byPath.set(path, record.turnId);
    if (BigInt(record.turnId) > last) last = BigInt(record.turnId);
  }

  async function listIfPresent(path: string) {
    try {
      const result = await fs.list(path);
      if (result.truncated) throw new FileError(409, 'TSP startup listing exceeds the filesystem limit.');
      return result.entries;
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
  }

  // Inspect all existing IDs before allocating any new IDs. Upgrade old records in place.
  // No event time or origin is inferred from file dates, Session names or ID timestamps.
  const legacy: Location[] = [];
  for (const session of await listIfPresent(directory)) {
    if (session.type !== 'directory' || !/^(?:[0-9a-f]{2}){1,120}$/.test(session.name)) continue;
    const sessionId = Buffer.from(session.name, 'hex').toString('utf8');
    if (sessionDirectory(sessionId) !== directory + '/' + session.name) continue;
    const files = await listIfPresent(sessionDirectory(sessionId));
    const turns = files.filter(entry => entry.type === 'file' && /^[1-9]\d*\.json$/.test(entry.name))
      .map(entry => Number(entry.name.slice(0, -5))).filter(Number.isSafeInteger).sort((a, b) => a - b);
    for (const turn of turns) {
      const record = parseStored(await fs.read(recordPath(sessionId, turn)), sessionId, turn, true);
      if ('turnId' in record) register({ ...unknownMetadata, ...record });
      if (!('source' in record)) legacy.push({ sessionId, turn });
    }
  }
  for (const { sessionId, turn } of legacy) {
    const path = recordPath(sessionId, turn);
    const original = parseStored(await fs.read(path), sessionId, turn, true);
    const previousId = 'turnId' in original ? original.turnId : undefined;
    if ('source' in original || byPath.get(path) !== previousId) {
      throw new Error('TSP changed during startup migration.');
    }
    const record: StoredTurn = { ...unknownMetadata, ...original, turnId: previousId ?? nextTurnId(last).toString() };
    await fs.write(path, serialize(record));
    if (!previousId) register(record);
    debug('tsp.migrate.complete', { path, turnId: record.turnId });
  }
  debug('tsp.index.ready', { records: byId.size, migrated: legacy.length });

  async function read(sessionId: string, turn: number, log: DebugLog): Promise<StoredTurn> {
    const path = recordPath(sessionId, turn);
    log('tsp.read.begin', { path });
    const text = await fs.read(path);
    let record: StoredTurn;
    try {
      const parsed = parseStored(text, sessionId, turn);
      if (!('source' in parsed) || !('turnId' in parsed) || byPath.get(path) !== parsed.turnId) throw new Error('Turn ID mismatch.');
      record = parsed;
    } catch {
      log('tsp.read.invalid', { path, reason: 'Persisted TSP identity or schema mismatch.' });
      throw new Error('Persisted TSP identity or schema mismatch.');
    }
    log('tsp.read.complete', { path, turnId: record.turnId, bytes: Buffer.byteLength(text, 'utf8') });
    return record;
  }

  return {
    async write(input, log = debug) {
      const original = parseInput(recordSchema.safeParse(input));
      if (Buffer.byteLength(original.summary, 'utf8') > maxTspSummaryBytes) throw new FileError(413, 'TSP summary exceeds 16 KiB; compress before writing.');
      // Serialize allocation and replacement together, not just the filesystem write.
      const result = pending.then(async () => {
        const path = recordPath(original.sessionId, original.turn);
        const existingId = byPath.get(path);
        const previous = existingId ? await read(original.sessionId, original.turn, log) : undefined;
        if (previous?.source && original.source && previous.source !== original.source) {
          throw new FileError(409, 'Source conflicts with the existing Turn; use a distinct Session ID.');
        }
        if (!existingId) {
          // Never replace an unindexed record introduced by an external writer.
          try {
            await fs.read(path);
            throw new FileError(409, 'Unindexed TSP; restart the service.');
          } catch (error) {
            if (!missing(error)) throw error;
          }
        }
        const record: StoredTurn = {
          ...original,
          turnId: existingId ?? nextTurnId(last).toString(),
          source: original.source ?? previous?.source ?? null,
          project: original.project ?? previous?.project ?? null,
          timestamp: original.timestamp ?? previous?.timestamp ?? null,
        };
        const text = serialize(record);
        const bytes = Buffer.byteLength(text, 'utf8');
        log('tsp.write.begin', { path, turnId: record.turnId, bytes });
        await fs.mkdir(sessionDirectory(record.sessionId));
        await fs.write(path, text);
        if (!existingId) register(record);
        else byId.set(record.turnId, indexFields(record));
        log('tsp.write.complete', { path, turnId: record.turnId, bytes });
        return record.turnId;
      });
      pending = result.then(() => undefined, () => undefined);
      return result;
    },

    async get(input, log = debug) {
      const query = parseInput(getSchema.safeParse(input));
      if ('turnId' in query) {
        const location = byId.get(query.turnId);
        if (!location) throw new FileError(404, 'Turn ID does not exist.');
        return { records: [await read(location.sessionId, location.turn, log)], nextBeforeTurn: null };
      }
      if (!('sessionId' in query)) {
        const from = query.from === undefined ? undefined : Date.parse(query.from);
        const to = query.to === undefined ? undefined : Date.parse(query.to);
        const before = query.beforeTurnId === undefined ? undefined : BigInt(query.beforeTurnId);
        const matches = [...byId.entries()].filter(([id, entry]) => {
          if (before !== undefined && BigInt(id) >= before) return false;
          if (query.source !== undefined && entry.source !== query.source) return false;
          if (query.project !== undefined && entry.project !== query.project) return false;
          if (query.unknownTime) return entry.timestamp === null;
          if (from === undefined && to === undefined) return true;
          if (entry.timestamp === null) return false;
          const time = Date.parse(entry.timestamp);
          return (from === undefined || time >= from) && (to === undefined || time < to);
        }).sort(([a], [b]) => BigInt(a) > BigInt(b) ? -1 : 1);
        log('tsp.query.begin', { matches: matches.length, limit: query.limit ?? 10 });
        const records: StoredTurn[] = [];
        let bytes = 0;
        for (const [, location] of matches.slice(0, query.limit ?? 10)) {
          const record = await read(location.sessionId, location.turn, log);
          const size = Buffer.byteLength(JSON.stringify(record), 'utf8');
          if (records.length && bytes + size > MAX_PAGE_BYTES) break;
          records.push(record);
          bytes += size;
        }
        const nextBeforeTurnId = records.length < matches.length ? records.at(-1)!.turnId : null;
        log('tsp.query.complete', { records: records.length, bytes, nextBeforeTurnId });
        return { records: records.reverse(), nextBeforeTurn: null, nextBeforeTurnId };
      }
      if ('turn' in query) {
        return { records: [await read(query.sessionId, query.turn, log)], nextBeforeTurn: null };
      }
      const path = sessionDirectory(query.sessionId);
      log('tsp.list.begin', { path, beforeTurn: query.beforeTurn, limit: query.limit ?? 10 });
      let listing: Awaited<ReturnType<FileSystemService['list']>>;
      try {
        listing = await fs.list(path);
      } catch (error) {
        if (missing(error)) {
          log('tsp.list.complete', { path, records: 0, missing: true, nextBeforeTurn: null });
          return { records: [], nextBeforeTurn: null };
        }
        throw error;
      }
      if (listing.truncated) throw new FileError(409, 'Session directory exceeds the listing limit; request a specific turn.');
      const turns = listing.entries
        .filter(entry => entry.type === 'file' && /^[1-9]\d*\.json$/.test(entry.name))
        .map(entry => Number(entry.name.slice(0, -5)))
        .filter(turn => Number.isSafeInteger(turn) && (query.beforeTurn === undefined || turn < query.beforeTurn))
        .sort((a, b) => b - a);
      const records: StoredTurn[] = [];
      let bytes = 0;
      for (const turn of turns.slice(0, query.limit ?? 10)) {
        const record = await read(query.sessionId, turn, log);
        const size = Buffer.byteLength(JSON.stringify(record), 'utf8');
        if (records.length && bytes + size > MAX_PAGE_BYTES) break;
        records.push(record);
        bytes += size;
      }
      const nextBeforeTurn = records.length < turns.length ? records.at(-1)!.turn : null;
      log('tsp.list.complete', { path, records: records.length, bytes, nextBeforeTurn });
      return { nextBeforeTurn, records: records.reverse() };
    },
  };
}
