import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRuntimeConfig } from './config.ts';
import { createClient } from './client.ts';
import { dayKey, shiftDay, dayStart } from './short-memory/dates.ts';
import { createDatabase } from './database/surreal.ts';
import { readDatabaseConfig } from './config.ts';

// This acceptance writes TSPs, Tasks and diaries. NEVER run on a real memory database.
assert.deepEqual(process.argv.slice(2), ['--disposable'], 'Run only on a fresh disposable Compose instance.');
// The launch token belongs to the running server, not to this separate process.
if (process.stdin.isTTY) throw new Error('Pass the current launch token through stdin; see DEPLOYMENT.md.');
const launchToken = readFileSync(0, 'utf8').trim();
if (!/^[0-9a-f]{64}$/.test(launchToken)) throw new Error('Expected a launch token on stdin.');
const config = readRuntimeConfig();
const adminOrigin = 'http://127.0.0.1:' + config.adminPort;
const anonymous = createClient(adminOrigin);
assert.equal((await anonymous.get('/')).status,401);
// Authenticate before any test writes, so a missing or stale token cannot leave partial acceptance data.
const login = await anonymous.get('/', { params: {token:launchToken} }).catch(() => { throw new Error('Dashboard authorization request failed.'); });
assert.equal(login.status,303,'Expected current launch token.');
assert.equal(login.headers.location,'/');
const cookies = login.headers['set-cookie'];
assert.ok(Array.isArray(cookies) && cookies.length === 1);
const cookie = cookies[0].split(';')[0];
const admin = createClient(adminOrigin,{Cookie:cookie,Origin:adminOrigin});
const origin = 'http://127.0.0.1:' + config.port;
const client = createClient(origin, { Authorization: 'Bearer ' + config.key });
async function call(path: string, args: object, status = 200) {
  const response = await client.post(path, args);
  assert.equal(response.status, status, path);
  return response.data;
}
// Check all underlying tables, including undated TSPs, not just the default date view.
const db = createDatabase(readDatabaseConfig());
for (const table of ['tsp','task_summary','diary']) {
  assert.deepEqual(await db.rows('SELECT id FROM ' + table + ' LIMIT 1;'), [], 'Refusing to change a nonempty database.');
}
const today = dayKey(Date.now(),config.memoryTimeZone), yesterday = shiftDay(today,-1), before = shiftDay(today,-2);
const first = { sessionId: 'short-acceptance', turn: 1, summary: 'FIRST RAW', project: 'Test A', timestamp: dayStart(before,config.memoryTimeZone) };
const a = (await call('/tsp/write', first)).turnId;
const b = (await call('/tsp/write', { ...first, turn: 2, summary: 'SECOND RAW', project: 'Test B', timestamp: dayStart(yesterday,config.memoryTimeZone) })).turnId;
const c = (await call('/tsp/write', { ...first, turn: 3, summary: 'THIRD RAW', timestamp: dayStart(today,config.memoryTimeZone) })).turnId;
const undated = (await call('/tsp/write', { sessionId: first.sessionId, turn: 4, summary: 'UNKNOWN TIME' })).turnId;
const taskId = (await call('/task/set', { summary: null, summarized: [], new: [a] })).taskId;
assert.deepEqual((await call('/task/get',{taskId})).newRecords.map((r: {turnId:string})=>r.turnId),[a]);
await call('/task/set',{taskId,summary:null,summarized:[],new:[a,b]});
assert.equal((await call('/task/get',{taskId,includeTSP:false})).summary,null);
assert.deepEqual((await call('/task/get',{taskId})).newRecords.map((r: {turnId:string})=>r.turnId),[a,b]);
await call('/task/set',{taskId,summary:'TASK RESULT',summarized:[a],new:[b]});
const partial = await call('/task/get',{taskId});
assert.equal(partial.summary,'TASK RESULT');
assert.deepEqual(partial.newRecords.map((r: {turnId:string})=>r.turnId),[b]);
assert.equal('summarizedRecords' in partial,false);
assert.deepEqual(await call('/task/get',{taskId,fields:['summary']}),{taskId,summary:'TASK RESULT'});
assert.deepEqual(await call('/task/get',{taskId,fields:['new'],includeTSP:false}),{taskId,new:[b]});
const history = await call('/task/get',{taskId,fields:['summarized','new'],includeTSP:true});
assert.equal('summary' in history,false);
assert.deepEqual(history.summarizedRecords.map((r:{turnId:string})=>r.turnId),[a]);
assert.deepEqual(history.newRecords.map((r:{turnId:string})=>r.turnId),[b]);
const audit = await call('/task/get',{taskId,includeTSP:true});
assert.equal(audit.summary,'TASK RESULT');
assert.deepEqual(audit.summarizedRecords,history.summarizedRecords);
assert.deepEqual(audit.newRecords,history.newRecords);
await call('/task/get',{taskId,fields:['unknown']},400);
await call('/task/set',{taskId,summary:'TASK RESULT',summarized:[a,b],new:[b]},400);
// Task membership never hides daily raw TSPs. Missing yesterday diary asks for
// compression; today's raw list is available even if today's diary exists.
const initial = await call('/short-memory/get',{});
assert.deepEqual(initial.days.map((d:{date:string})=>d.date),[yesterday,today]);
assert.deepEqual(initial.days[0].records.map((r:{turnId:string})=>r.turnId),[b]);
assert.equal(initial.days[0].needsDiary,true);
assert.equal(initial.days[0].tasks[0].taskId,taskId);
assert.deepEqual(initial.days[0].tasks[0].timeRange,{start:first.timestamp,end:dayStart(yesterday,config.memoryTimeZone),unknownCount:0});
assert.deepEqual(initial.days[1].records.map((r:{turnId:string})=>r.turnId),[c]);
assert.equal(initial.days[1].needsDiary,false);
assert.doesNotMatch(initial.document,/UNKNOWN TIME/);
assert.match(initial.document,/SECOND RAW/);
assert.match(initial.document,/set_diary/);
await call('/diary/set',{date:yesterday,summary:'YESTERDAY DIARY'});
await call('/diary/set',{date:today,summary:'TODAY DIARY'});
const current = await call('/short-memory/get',{});
assert.equal(current.days[0].summary,'YESTERDAY DIARY');
assert.deepEqual(current.days[0].records,[]);
assert.equal(current.days[1].kind,'raw');
assert.match(current.document,/THIRD RAW/);
assert.doesNotMatch(current.document,/TODAY DIARY|SECOND RAW/);
assert.equal((await call('/short-memory/get',{date:today})).days[0].summary,'TODAY DIARY');
const range = await call('/short-memory/get',{from:before,to:today});
assert.deepEqual(range.days.map((d:{kind:string})=>d.kind),['raw','diary','diary']);
const raw = await call('/short-memory/get',{from:before,to:today,raw:true});
assert.deepEqual(raw.days.flatMap((d:{records:{turnId:string}[]})=>d.records.map(r=>r.turnId)),[a,b,c]);
await call('/diary/set',{date:yesterday,summary:'REVISED DIARY'});
assert.equal((await call('/short-memory/get',{date:yesterday})).days[0].summary,'REVISED DIARY');
await call('/short-memory/get',{from:today,to:yesterday},400);
await call('/short-memory/get',{date:'2026-02-30'},400);
await call('/diary/set',{date:yesterday,summary:' '},400);
assert.equal((await client.post('/short-memory/set',{})).status,404);
assert.equal((await call('/tsp/get',{turnId:undated})).records[0].timestamp,null);
assert.equal((await call('/tsp/get',{turnId:b})).records[0].summary,'SECOND RAW');
await call('/task/set',{taskId,summary:'TASK RESULT',summarized:[a],new:[b,undated]});
const related = (await call('/task/list',{})).records[0];
assert.equal(related.timeRange.unknownCount,1);
assert.equal(related.timeRange.end,dayStart(yesterday,config.memoryTimeZone));
const secondTask = (await call('/task/set',{summary:null,summarized:[],new:[c]})).taskId;
assert.ok(secondTask);
const tasks = await call('/task/list',{limit:1});
assert.ok(tasks.nextAfterTaskId);
assert.equal((await call('/task/list',{limit:1,afterTaskId:tasks.nextAfterTaskId})).records.length,1);

// Admin shares domain routes behind separate authentication.
assert.equal((await createClient(adminOrigin,{Host:'other.example'}).get('/')).status,403);
assert.equal((await admin.get('/')).status,200);
assert.equal((await admin.get('/debug')).status,200);
assert.equal((await admin.get('/tsp?project=Test+A')).status,200);
assert.equal((await admin.get('/task')).status,200);
assert.equal((await admin.post('/memory/tsp/list',{project:'Test B'})).data.records[0].turnId,b);
assert.deepEqual((await admin.post('/short-memory/get',{date:yesterday,raw:true})).data,await call('/short-memory/get',{date:yesterday,raw:true}));
assert.deepEqual((await admin.post('/task/get',{taskId,includeTSP:true})).data,await call('/task/get',{taskId,includeTSP:true}));
const update = {taskId,summary:'MANUALLY EDITED',summarized:[a],new:[]};
assert.equal((await admin.post('/task/set',update)).status,200);
assert.equal((await call('/task/get',{taskId})).summary,'MANUALLY EDITED');
assert.equal((await anonymous.post('/task/set',update)).status,401);
assert.equal((await createClient(adminOrigin,{Cookie:cookie}).post('/task/set',update)).status,403);
assert.equal((await createClient(adminOrigin,{Cookie:cookie,Origin:'https://other.example'}).post('/task/set',update)).status,403);
const beforeEdit = (await call('/tsp/get',{turnId:a})).records[0];
const tspEdit = {sessionId:beforeEdit.sessionId,turn:beforeEdit.turn,summary:'TSP EDITED IN PANEL'};
assert.equal((await admin.post('/tsp/write',tspEdit)).data.turnId,a);
assert.deepEqual((await call('/tsp/get',{turnId:a})).records[0],{...beforeEdit,summary:tspEdit.summary});
assert.equal((await createClient(adminOrigin).post('/tsp/write',tspEdit)).status,401);
assert.equal((await client.post('/memory/tsp/list',{})).status,404);
assert.equal((await anonymous.post('/diary/set',{date:yesterday,summary:'UNAUTHORIZED'})).status,401);
console.log('PASS: daily diary replacement, raw/range reads, Task time mapping, shared private panel operations.');
