import { FileError } from '../filesystem/types.ts';
import type { Database } from '../database/surreal.ts';
import type { Catalog } from '../database/catalog.ts';
import { debug } from '../debug.ts';
import { getShortMemorySchema, diarySchema } from './protocol.ts';
import type { GetShortMemory, Diary } from './protocol.ts';
import { dayKey, dayStart, shiftDay, selectedDays } from './dates.ts';
import { renderShortMemory } from './render.ts';
import type { DayMemory } from './render.ts';

type Serialize = <T>(work: () => Promise<T>) => Promise<T>;
const maxBytes = 4 * 1024 * 1024;

export function createShortMemory(db: Database, catalog: Catalog, serialize: Serialize, zone = 'Asia/Shanghai') {
  dayKey(Date.now(), zone);
  async function get(input: GetShortMemory) {
    const parsed = getShortMemorySchema.safeParse(input);
    if (!parsed.success) throw new FileError(400, 'Invalid Short Memory read arguments.');
    const query = parsed.data, today = dayKey(Date.now(), zone), selected = selectedDays(query, today);
    return serialize(async () => {
      const days: DayMemory[] = [];
      let bytes = 0;
      for (const { date, raw } of selected) {
        const rows = raw ? [] : await db.rows('SELECT date, summary FROM type::record("diary", $day);', { day: date });
        if (rows.length) {
          const diary = diarySchema.parse(rows[0]);
          days.push({ date, kind: 'diary', summary: diary.summary, records: [], tasks: [], needsDiary: false });
        } else {
          const records = await catalog.dayTurns(dayStart(date, zone), dayStart(shiftDay(date, 1), zone));
          days.push({ date, kind: 'raw', summary: null, records,
            tasks: await catalog.tasksForTurns(records.map(r => r.turnId)),
            needsDiary: date < today && records.length > 0 && !raw });
        }
        bytes += Buffer.byteLength(JSON.stringify(days.at(-1)));
        if (bytes > maxBytes) throw new FileError(413, 'Short Memory exceeds 4 MiB; read a smaller date range.');
      }
      const document = renderShortMemory(days, query.view ?? 'project');
      const result = { timezone: zone, days, document };
      if (Buffer.byteLength(JSON.stringify(result)) > maxBytes)
        throw new FileError(413, 'Short Memory exceeds 4 MiB; read fewer days or page through get_tsp.');
      return result;
    });
  }
  async function setDiary(input: Diary) {
    const parsed = diarySchema.safeParse(input);
    if (!parsed.success) throw new FileError(400, 'Invalid Diary arguments.');
    const diary = parsed.data;
    if (Buffer.byteLength(JSON.stringify(diary)) > 1024 * 1024)
      throw new FileError(413, 'Diary exceeds 1 MiB.');
    return serialize(async () => {
      await db.query('UPSERT type::record("diary", $day) CONTENT $data RETURN NONE;', { day: diary.date, data: diary });
      debug('diary.write.complete', { date: diary.date });
      return { ok: true as const, date: diary.date };
    });
  }
  return { get, setDiary };
}
export type ShortMemoryService = ReturnType<typeof createShortMemory>;
