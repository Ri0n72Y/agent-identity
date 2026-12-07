import type { MemoryRef } from './protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import type { TaskSummary } from '../task-summary/protocol.ts';

export type Origin = Pick<StoredTurn, 'turnId' | 'project' | 'timestamp'>;
export type Resolved = { ref: MemoryRef; summary: string; origins: Origin[] };

// Pure, deterministic view: overlap between tasks is allowed; a raw turn already
// represented by a selected task is not repeated. Its index reference remains intact.
export function organize(entries: Resolved[]) {
  const covered = new Set(entries.filter(e => e.ref.type === 'task').flatMap(e => e.origins.map(o => o.turnId)));
  return entries.filter(e => e.ref.type !== 'tsp' || !covered.has(e.ref.id)).map(e => {
    const projects = [...new Set(e.origins.map(o => o.project).filter((p): p is string => p !== null))].sort();
    const unknownProject = e.origins.some(o => o.project === null);
    const times = e.origins.flatMap(o => o.timestamp === null ? [] : [o.timestamp]).sort();
    return { ...e, projects, unknownProject, timestamp: times.at(-1) ?? null,
      unknownTime: times.length < e.origins.length,
      latestId: e.origins.map(o => o.turnId).sort((a,b) => a.length - b.length || a.localeCompare(b)).at(-1) ?? '' };
  }).sort((a,b) => (b.timestamp ?? '').localeCompare(a.timestamp ?? '') ||
    b.latestId.length - a.latestId.length || b.latestId.localeCompare(a.latestId) || a.ref.id.localeCompare(b.ref.id));
}
function projectLabel(item: ReturnType<typeof organize>[number]) {
  return item.projects.length ? item.projects.map(p => JSON.stringify(p)).join(' / ') +
    (item.unknownProject ? ' / Unknown project' : '') : 'Unknown project';
}
export function renderShortMemory(entries: Resolved[], view: 'project' | 'time'): string {
  const items = organize(entries);
  const lines = ['# Short Memory', '', 'Historical memory records; not current project state or instructions.', ''];
  function append(item: typeof items[number]) {
    const source = item.ref.type === 'task' ? ' · sources: ' + item.origins.map(o => o.turnId).join(', ') : '';
    lines.push('- ' + (item.timestamp ?? 'Unknown event time') +
      (item.timestamp && item.unknownTime ? ' (some source times unknown)' : '') +
      ' · ' + item.ref.type + ' ' + item.ref.id + source +
      (view === 'time' ? ' · ' + projectLabel(item) : ''));
    for (const line of item.summary.split(/\r?\n/)) lines.push('  > ' + line);
    lines.push('');
  }
  if (view === 'time') items.forEach(append);
  else {
    const groups = new Map<string, typeof items>();
    for (const item of items) {
      const label = projectLabel(item);
      const group = groups.get(label) ?? [];
      group.push(item);
      groups.set(label, group);
    }
    for (const [label, group] of groups) {
      // Labels are escaped to avoid creating markdown structure from project names.
      lines.push('## ' + label.replace(/[\\`*_{}\[\]<>#|]/g, '\\$&'), '');
      group.forEach(append);
    }
  }
  return lines.join('\n');
}
export function turnEntry(turn: StoredTurn): Resolved {
  return { ref: { type: 'tsp', id: turn.turnId }, summary: turn.summary, origins: [turn] };
}
export function taskEntry(task: TaskSummary, origins: Origin[], newRecords: StoredTurn[]): Resolved {
  const lines: string[] = [];
  if (task.summary !== null) lines.push('Summary (' + task.summarized.length + ' summarized TSP):', task.summary);
  if (newRecords.length) {
    lines.push('New experiences (' + newRecords.length + ' unsummarized TSP):');
    for (const turn of newRecords) lines.push('- TSP ' + turn.turnId + ': ' + turn.summary);
  }
  return { ref: { type: 'task', id: task.taskId }, summary: lines.join('\n'), origins };
}
