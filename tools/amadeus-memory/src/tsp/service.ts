import { FileError } from '../filesystem/types.ts';
import type { FileSystemService } from '../filesystem/types.ts';
import { getSchema, recordSchema } from './protocol.ts';
import type { GetTsp, TurnSummaryRecord } from './protocol.ts';

const MAX_RECORD_BYTES = 1024 * 1024;
const MAX_PAGE_BYTES = 4 * MAX_RECORD_BYTES;

export type TspPage = {
  records: TurnSummaryRecord[];
  nextBeforeTurn: number | null;
};

export interface TspService {
  write(record: TurnSummaryRecord): Promise<void>;
  get(query: GetTsp): Promise<TspPage>;
}

function sessionDirectory(sessionId: string): string {
  return 'tsp/turn-summary/' + Buffer.from(sessionId, 'utf8').toString('hex');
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

export function createTspService(fs: FileSystemService): TspService {
  async function read(sessionId: string, turn: number): Promise<TurnSummaryRecord> {
    const text = await fs.read(recordPath(sessionId, turn));
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error('Invalid persisted TSP JSON.');
    }
    const result = recordSchema.safeParse(value);
    if (!result.success || result.data.sessionId !== sessionId || result.data.turn !== turn) {
      throw new Error('Persisted TSP identity or schema mismatch.');
    }
    return result.data;
  }

  return {
    async write(input) {
      const record = parseInput(recordSchema.safeParse(input));
      const text = JSON.stringify(record, null, 2) + '\n';
      if (Buffer.byteLength(text, 'utf8') > MAX_RECORD_BYTES) {
        throw new FileError(413, 'TSP record exceeds 1 MiB.');
      }
      await fs.mkdir(sessionDirectory(record.sessionId));
      // Re-summarizing replaces only this turn, as in the DSH store.
      await fs.write(recordPath(record.sessionId, record.turn), text);
    },

    async get(input) {
      const query = parseInput(getSchema.safeParse(input));
      if ('turn' in query) {
        return { records: [await read(query.sessionId, query.turn)], nextBeforeTurn: null };
      }

      let listing: Awaited<ReturnType<FileSystemService['list']>>;
      try {
        listing = await fs.list(sessionDirectory(query.sessionId));
      } catch (error) {
        if (missing(error)) return { records: [], nextBeforeTurn: null };
        throw error;
      }
      // The underlying bounded listing is not guaranteed to be ordered.
      // Never pretend a partial directory listing contains the latest turns.
      if (listing.truncated) throw new FileError(409, 'Session directory exceeds the listing limit; request a specific turn.');
      const turns = listing.entries
        .filter(entry => entry.type === 'file' && /^[1-9]\d*\.json$/.test(entry.name))
        .map(entry => Number(entry.name.slice(0, -5)))
        .filter(turn => Number.isSafeInteger(turn) && (query.beforeTurn === undefined || turn < query.beforeTurn))
        .sort((a, b) => b - a);
      const records: TurnSummaryRecord[] = [];
      let bytes = 0;
      for (const turn of turns.slice(0, query.limit ?? 10)) {
        const record = await read(query.sessionId, turn);
        const size = Buffer.byteLength(JSON.stringify(record), 'utf8');
        if (records.length && bytes + size > MAX_PAGE_BYTES) break;
        records.push(record);
        bytes += size;
      }
      return {
        // Present oldest-to-newest for context recovery.
        nextBeforeTurn: records.length < turns.length ? records.at(-1)!.turn : null,
        records: records.reverse(),
      };
    },
  };
}
