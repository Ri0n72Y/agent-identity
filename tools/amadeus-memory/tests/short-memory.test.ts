import test from 'node:test';
import assert from 'node:assert/strict';
import { organize, renderShortMemory } from '../src/short-memory/render.ts';
import type { Origin, Resolved } from '../src/short-memory/render.ts';

const a: Origin = { turnId: '4194304', project: 'Project A', timestamp: '2026-12-07T08:00:00.000Z' };
const b: Origin = { turnId: '8388608', project: 'Project B', timestamp: '2026-12-07T09:00:00.000Z' };
const c: Origin = { turnId: '12582912', project: null, timestamp: null };
const raw = (o: Origin, summary: string): Resolved => ({ ref: { type: 'tsp', id: o.turnId }, summary, origins: [o] });
const task: Resolved = { ref: { type: 'task', id: '00000000-0000-4000-8000-000000000001' }, summary: 'TASK RESULT', origins: [a,b,c] };

test('Short Memory suppresses repeated raw turns without deleting their references and restores them when a task is split', () => {
  const entries = [raw(a, 'RAW A'), raw(b, 'RAW B'), raw(c, 'RAW C'), task];
  assert.deepEqual(organize(entries).map(e => e.ref.id), [task.ref.id]);
  const original = renderShortMemory(entries, 'project');
  assert.match(original, /TASK RESULT/);
  assert.match(original, /Project A.*Project B.*Unknown project/);
  assert.match(original, /some source times unknown/);
  assert.doesNotMatch(original, /RAW [ABC]/);
  const split = [...entries.slice(0,3), { ...task, origins: [a] }];
  const updated = renderShortMemory(split, 'time');
  assert.match(updated, /RAW B/);
  assert.match(updated, /RAW C/);
  assert.doesNotMatch(updated, /RAW A/);
  assert.ok(updated.indexOf('RAW B') < updated.indexOf('TASK RESULT'));
  assert.ok(updated.indexOf('TASK RESULT') < updated.indexOf('RAW C'));
  assert.match(updated, /Unknown event time/);
  assert.equal(entries.length, 4);
});

test('Overlapping task summaries stay independently visible; event time is not derived from allocation IDs', () => {
  const other = { ...task, ref: { type: 'task' as const, id: '00000000-0000-4000-8000-000000000002' }, summary: 'SECOND TASK', origins: [c] };
  const output = renderShortMemory([other, task, raw(c,'RAW C')], 'time');
  assert.match(output,/TASK RESULT/);
  assert.match(output,/SECOND TASK/);
  assert.match(output,/Unknown event time/);
  assert.doesNotMatch(output,/RAW C/);
});

test('A task needing review does not hide corrected raw text', () => {
  const output = renderShortMemory([{ ...task, needsRefresh: true }, raw(b, 'CORRECTED RAW')], 'project');
  assert.match(output, /NEEDS REVIEW/);
  assert.match(output, /CORRECTED RAW/);
  assert.match(output, /TASK RESULT/);
});
