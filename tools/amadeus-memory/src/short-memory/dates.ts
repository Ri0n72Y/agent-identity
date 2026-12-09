import { FileError } from '../filesystem/types.ts';
import type { GetShortMemory } from './protocol.ts';

function formatter(zone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, calendar: 'gregory', numberingSystem: 'latn',
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
}
function key(instant: number, format: Intl.DateTimeFormat): string {
  const parts = format.formatToParts(instant);
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  return part('year').padStart(4, '0') + '-' + part('month') + '-' + part('day');
}
export function dayKey(instant: number, zone: string): string {
  return key(instant, formatter(zone));
}
export function shiftDay(day: string, delta: number): string {
  const date = new Date(day + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
// Resolve local calendar boundaries (including DST and skipped civil days).
export function dayStart(day: string, zone: string): string {
  const format = formatter(zone);
  const center = Date.parse(day + 'T00:00:00.000Z');
  let lo = center - 2 * 86400000, hi = center + 2 * 86400000;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (key(mid, format) < day) lo = mid + 1;
    else hi = mid;
  }
  return new Date(lo).toISOString();
}
export function selectedDays(input: GetShortMemory, today: string) {
  const explicit = 'date' in input || 'from' in input;
  const from = 'date' in input ? input.date : 'from' in input ? input.from : shiftDay(today, -1);
  const to = 'date' in input ? input.date : 'to' in input ? input.to : today;
  const days: { date: string; raw: boolean }[] = [];
  for (let date = from; date <= to; date = shiftDay(date, 1)) {
    if (days.length >= 366) throw new FileError(413, 'Read a date range of at most 366 days at a time.');
    days.push({ date, raw: input.raw === true || (!explicit && date === today) });
  }
  return days;
}
