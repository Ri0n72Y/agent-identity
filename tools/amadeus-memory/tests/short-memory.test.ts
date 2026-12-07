import test from 'node:test';
import assert from 'node:assert/strict';
import { organize, renderShortMemory, taskEntry } from '../src/short-memory/render.ts';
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

test('Uncompressed and partly compressed Tasks expand new TSP text without duplicating raw references', () => {
  const turn = { ...b, sessionId: 's', turn: 2, source: null, summary: 'NEW EXPERIENCE' };
  const id = task.ref.id;
  const pending = taskEntry({ taskId: id, summary: null, summarized: [], new: [b.turnId] }, [b], [turn]);
  const first = renderShortMemory([pending, raw(b, 'RAW DUPLICATE')], 'time');
  assert.match(first, /NEW EXPERIENCE/);
  assert.doesNotMatch(first, /RAW DUPLICATE/);
  const partial = taskEntry({ taskId: id, summary: 'FIRST RESULT', summarized: [a.turnId], new: [b.turnId] }, [a,b], [turn]);
  const second = renderShortMemory([partial, raw(a,'RAW A'),raw(b,'RAW DUPLICATE')], 'project');
  assert.match(second, /FIRST RESULT/);
  assert.match(second, /NEW EXPERIENCE/);
  assert.doesNotMatch(second, /RAW A|RAW DUPLICATE/);
});
