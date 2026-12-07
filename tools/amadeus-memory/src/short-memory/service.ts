import { FileError } from '../filesystem/types.ts';
import type { Database } from '../database/surreal.ts';
import type { Catalog } from '../database/catalog.ts';
import { debug } from '../debug.ts';
import { getShortMemorySchema, shortIndexSchema } from './protocol.ts';
import type { GetShortMemory, ShortIndex } from './protocol.ts';
import { renderShortMemory } from './render.ts';

type Serialize = <T>(work: () => Promise<T>) => Promise<T>;
const empty: ShortIndex = { revision: 0, throughTurnId: null, entries: [] };

export function createShortMemory(db: Database, catalog: Catalog, serialize: Serialize) {
  async function readIndex(): Promise<ShortIndex> {
    const rows = await db.rows('SELECT revision, throughTurnId, entries FROM short_memory:current;');
    return rows.length ? shortIndexSchema.parse(rows[0]) : empty;
  }
  async function get(input: GetShortMemory) {
    const parsed = getShortMemorySchema.safeParse(input);
    if (!parsed.success) throw new FileError(400, 'Invalid Short Memory read arguments.');
    const { view, pendingLimit } = parsed.data;
    return serialize(async () => {
      const index = await readIndex();
      const pending = await catalog.pending(index.throughTurnId, pendingLimit);
      const needsRefreshTaskIds = await catalog.tasksNeedingRefresh(index.entries);
      if (view === 'index') return { ...index, pending, needsRefreshTaskIds };
      const document = renderShortMemory(await catalog.resolve(index.entries, needsRefreshTaskIds), view);
      if (Buffer.byteLength(document) > 4 * 1024 * 1024)
        throw new FileError(413, 'Short Memory document exceeds 4 MiB; read index view and reduce references.');
      return { ...index, document, pending, needsRefreshTaskIds };
    });
  }
  async function set(input: ShortIndex) {
    const parsed = shortIndexSchema.safeParse(input);
    if (!parsed.success) throw new FileError(400, 'Invalid Short Memory index.');
    const candidate = parsed.data;
    return serialize(async () => {
      const previous = await readIndex();
      if (candidate.revision !== previous.revision) throw new FileError(409, 'Short Memory changed; reload before updating.');
      if (candidate.throughTurnId !== previous.throughTurnId) {
        // Only advance within the next bounded pending batch. A caller explicitly
        // decides which experiences to retain; the cursor is not event time.
        const next = await catalog.pending(previous.throughTurnId, 20);
        if (!candidate.throughTurnId || !next.records.some(r => r.turnId === candidate.throughTurnId))
          throw new FileError(409, 'Cursor must identify a turn in the next pending batch.');
      }
      await catalog.resolve(candidate.entries);
      if (previous.revision >= Number.MAX_SAFE_INTEGER) throw new FileError(409, 'Short Memory revision exhausted.');
      const updated: ShortIndex = { ...candidate, revision: previous.revision + 1 };
      await db.query('UPSERT short_memory:current CONTENT $data RETURN NONE;', { data: updated });
      debug('short.write.complete', { revision: updated.revision, entries: updated.entries.length });
      return { ok: true as const, revision: updated.revision };
    });
  }
  return { get, set };
}
export type ShortMemoryService = ReturnType<typeof createShortMemory>;
