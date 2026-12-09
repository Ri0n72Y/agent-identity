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
    // Read-only recovery does not hold the global mutation queue. Results are a
    // live view: concurrent source edits may be reflected by the next read.
    const diaries = new Map((await catalog.diariesForDates(selected.filter(d=>!d.raw).map(d=>d.date))).map(d=>[d.date,d]));
    const origins = await catalog.rangeOrigins(dayStart(selected[0].date,zone),dayStart(shiftDay(selected.at(-1)!.date,1),zone));
    const sourceDays = new Map(origins.map(o=>[o.turnId,dayKey(Date.parse(o.timestamp),zone)]));
    const rawDates = new Set(selected.filter(d=>d.raw || !diaries.has(d.date)).map(d=>d.date));
    const records = await catalog.turnsByIds(origins.filter(o=>rawDates.has(sourceDays.get(o.turnId)!)).map(o=>o.turnId));
    const days: DayMemory[] = selected.map(({date})=>{
      const diary=diaries.get(date);
      return {date,kind:diary?'diary':'raw',summary:diary?.summary ?? null,records:[],tasks:[],needsDiary:false};
    });
    const byDay = new Map(days.map(day=>[day.date,day]));
    for(const record of records) {
      if(record.timestamp === null) continue;
      const day=byDay.get(dayKey(Date.parse(record.timestamp),zone));
      if(day?.kind==='raw') day.records.push(record);
    }
    for(const task of await catalog.tasksForTurns(origins.map(o=>o.turnId))) {
      const dates=new Set(task.turnIds.map(id=>sourceDays.get(id)).filter((d):d is string=>d!==undefined));
      for(const date of dates) byDay.get(date)?.tasks.push({taskId:task.taskId,timeRange:task.timeRange});
    }
    for(const {date,raw} of selected) {
      const day=byDay.get(date)!;
      day.needsDiary=day.kind==='raw' && date<today && day.records.length>0 && !raw;
    }
    const hasUndated=await catalog.hasUndated();
    const result = query.format==='json'
      ? {format:'json' as const,timezone:zone,hasUndated,days}
      : {format:'markdown' as const,timezone:zone,hasUndated,
          days:days.map(({date,kind,needsDiary})=>({date,kind,needsDiary})),
          document:renderShortMemory(days,query.view ?? 'project',hasUndated)};
    if (Buffer.byteLength(JSON.stringify(result)) > maxBytes)
      throw new FileError(413, 'Short Memory exceeds 4 MiB; read fewer days or page through get_tsp.');
    return result;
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
