import type { TaskTimeRange } from '../../task-summary/time.ts';

/** Display only: preserve source timestamps and never reinterpret date-only memory keys. */
export function displayTime(value:string|null|undefined,timeZone?:string) {
  if(!value) return '未知时间';
  const date=new Date(value);
  if(!Number.isFinite(date.getTime())) return '未知时间';
  return new Intl.DateTimeFormat('zh-CN',{
    year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
    timeZone,timeZoneName:'short',
  }).format(date);
}

export function displaySpan(range:TaskTimeRange|undefined,timeZone?:string) {
  if(!range?.start) return displayTime(range?.end,timeZone);
  const start=displayTime(range.start,timeZone);
  return range.end && range.end!==range.start ? start+' – '+displayTime(range.end,timeZone) : start;
}
