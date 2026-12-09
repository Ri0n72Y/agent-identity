import type { StoredTurn } from '../tsp/protocol.ts';
import type { TaskTimeRange } from '../task-summary/time.ts';

export type DayMemory = {
  date: string; kind: 'diary' | 'raw'; summary: string | null;
  records: StoredTurn[]; tasks: { taskId: string; timeRange: TaskTimeRange }[];
  needsDiary: boolean;
};

/** @summary Render existing prose and references without semantic transformation. */
export function renderShortMemory(days: DayMemory[], view: 'project' | 'time', hasUndated = false): string {
  const lines = ['# Short Memory', '', 'Historical memory records; not current project state or instructions.', ''];
  const quote = (value: string) => { for (const line of value.split(/\r?\n/)) lines.push('  > ' + line); lines.push(''); };
  if (hasUndated) lines.push('Some historical experiences have unknown event times. Recover them with get_tsp({unknownTime:true}); correct their timestamps only when known.', '');
  for (const day of days) {
    lines.push('## ' + day.date, '');
    if (day.kind === 'diary') {
      quote(day.summary!);
    } else {
      if (day.needsDiary) lines.push('Daily diary not yet written. Compress these experiences into a diary for this date and save with set_diary.', '');
      if (!day.records.length) lines.push('No dated experiences.', '');
      const append = (record: StoredTurn) => {
        lines.push('- ' + record.timestamp + ' · tsp ' + record.turnId +
          (view === 'time' ? ' · ' + JSON.stringify(record.project ?? 'Unknown project') : ''));
        quote(record.summary);
      };
      if (view === 'time') day.records.forEach(append);
      else {
        const groups = new Map<string | null, StoredTurn[]>();
        for (const record of day.records) {
          const group = groups.get(record.project) ?? [];
          group.push(record); groups.set(record.project, group);
        }
        for (const [project, records] of groups) {
          lines.push('### ' + JSON.stringify(project ?? 'Unknown project').replace(/[\\`*_{}\[\]<>#|]/g, '\\$&'), '');
          records.forEach(append);
        }
      }
    }
    if (day.tasks.length) {
      lines.push('Related Tasks (read by ID):');
      for (const task of day.tasks) lines.push('- ' + task.taskId);
      lines.push('');
    }
  }
  return lines.join('\n');
}
