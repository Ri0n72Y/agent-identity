import test from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, dayStart, selectedDays, shiftDay } from '../src/short-memory/dates.ts';
import { getShortMemorySchema, diarySchema } from '../src/short-memory/protocol.ts';
import { taskTimeRange } from '../src/task-summary/time.ts';
import { renderShortMemory } from '../src/short-memory/render.ts';
import type { DayMemory } from '../src/short-memory/render.ts';

test('Calendar days follow the memory zone, not the container UTC clock', () => {
  assert.equal(dayKey(Date.parse('2026-12-08T16:00:00Z'),'Asia/Shanghai'),'2026-12-09');
  assert.equal(dayStart('2026-12-09','Asia/Shanghai'),'2026-12-08T16:00:00.000Z');
  assert.equal(dayStart('2026-03-08','America/Los_Angeles'),'2026-03-08T08:00:00.000Z');
  assert.equal(dayStart('2026-03-09','America/Los_Angeles'),'2026-03-09T07:00:00.000Z');
  assert.equal(shiftDay('2024-03-01',-1),'2024-02-29');
});
test('Default recovery prefers yesterday diary and forces live today; explicit dates prefer diaries', () => {
  assert.deepEqual(selectedDays({},'2026-12-09'),[{date:'2026-12-08',raw:false},{date:'2026-12-09',raw:true}]);
  assert.deepEqual(selectedDays({date:'2026-12-09'},'2026-12-09'),[{date:'2026-12-09',raw:false}]);
  assert.deepEqual(selectedDays({from:'2026-12-08',to:'2026-12-09',raw:true},'2026-12-09'),[{date:'2026-12-08',raw:true},{date:'2026-12-09',raw:true}]);
  for (const input of [{date:'2026-02-30'},{date:'2026-12-09',from:'2026-12-09',to:'2026-12-09'},{from:'2026-12-09',to:'2026-12-08'},{from:'2026-12-09'}])
    assert.equal(getShortMemorySchema.safeParse(input).success,false);
  assert.equal(diarySchema.safeParse({date:'2026-12-09',summary:' '}).success,false);
});
test('Task span follows its known source event times and leaves missing times unknown', () => {
  assert.deepEqual(taskTimeRange(['2026-12-09T00:00:00.000Z',null,'2026-12-07T00:00:00.000Z']),{start:'2026-12-07T00:00:00.000Z',end:'2026-12-09T00:00:00.000Z',unknownCount:1});
  assert.deepEqual(taskTimeRange([null]),{start:null,end:null,unknownCount:1});
});
test('Rendering a raw day keeps every TSP even with Task references; diary prose is unchanged', () => {
  const days:DayMemory[]=[{date:'2026-12-08',kind:'diary',summary:'My diary',records:[],tasks:[{taskId:'00000000-0000-4000-8000-000000000002',timeRange:{start:null,end:null,unknownCount:1}}],needsDiary:false},
    {date:'2026-12-09',kind:'raw',summary:null,records:[{sessionId:'test',turn:1,turnId:'4194304',summary:'RAW EXPERIENCE',source:'test',project:'Project',timestamp:'2026-12-09T00:00:00.000Z'}],
      tasks:[{taskId:'00000000-0000-4000-8000-000000000001',timeRange:{start:null,end:null,unknownCount:1}}],needsDiary:true}];
  const output=renderShortMemory(days,'project',true);
  assert.match(output,/My diary/);
  assert.match(output,/00000000-0000-4000-8000-000000000002/);
  assert.match(output,/unknownTime:true/);
  assert.match(output,/RAW EXPERIENCE/);
  assert.match(output,/set_diary/);
  assert.match(output,/00000000-0000-4000-8000-000000000001/);
  assert.ok(output.indexOf('My diary') < output.indexOf('RAW EXPERIENCE'));
});
