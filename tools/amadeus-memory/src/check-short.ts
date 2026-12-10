import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRuntimeConfig } from './config.ts';
import { createClient } from './client.ts';
import { dayKey, shiftDay, dayStart } from './short-memory/dates.ts';
import { createDatabase } from './database/surreal.ts';
import { importTurn } from './database/memory.ts';
import { initializeDatabase } from './database/initialize.ts';
import { normalizeIdentifiedTurn } from './tsp/time.ts';
import { readDatabaseConfig } from './config.ts';

// This acceptance writes TSPs, Tasks and diaries. NEVER run on a real memory database.
assert.equal(process.env.MEMORY_ENV, 'test', 'Use the isolated .env.test environment; production is not a test target.');
const args=process.argv.slice(2);
const verifyDate=args[0]==='--verify-diary' && args.length===2 ? args[1] : undefined;
if(!verifyDate) assert.deepEqual(args, ['--disposable'], 'Run only on a fresh disposable Compose instance.');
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
if(verifyDate) {
  const stored=await call('/short-memory/get',{date:verifyDate,format:'json'});
  assert.equal(stored.days[0].summary,'REVISED DIARY');
  assert.equal(stored.days[0].kind,'diary');
  assert.ok(stored.days[0].tasks.length>0);
  console.log('PASS: diary and Task reference persisted across restart: '+verifyDate);
  process.exit(0);
}
// Check all underlying tables, not just the default date view.
const db = createDatabase(readDatabaseConfig());
for (const table of ['tsp','task_summary','diary']) {
  assert.deepEqual(await db.rows('SELECT id FROM ' + table + ' LIMIT 1;'), [], 'Refusing to change a nonempty database.');
}
const today = dayKey(Date.now(),config.memoryTimeZone), yesterday = shiftDay(today,-1), before = shiftDay(today,-2);
const first = { sessionId: 'short-acceptance', turn: 1, summary: 'FIRST RAW', source:'Harness A', timestamp: dayStart(before,config.memoryTimeZone) };
const a = (await call('/tsp/write', first)).turnId;
const b = (await call('/tsp/write', { ...first, turn: 2, summary: 'SECOND RAW', source:'Harness B', timestamp: dayStart(yesterday,config.memoryTimeZone) })).turnId;
const started=Date.now();
const c = (await call('/tsp/write', {sessionId:first.sessionId,turn:3,summary:'THIRD RAW'})).turnId;
const live=(await call('/tsp/get',{turnId:c})).records[0];
assert.equal(live.timestamp,null);
assert.equal(live.createdAt,live.updatedAt);
assert.ok(Date.parse(live.createdAt)>=started && Date.parse(live.createdAt)<=Date.now());
assert.equal(dayKey(Date.parse(live.createdAt),config.memoryTimeZone),today);
await call('/tsp/write',{sessionId:first.sessionId,turn:3,summary:'THIRD RAW'});
assert.deepEqual((await call('/tsp/get',{turnId:c})).records[0],live);
const legacy={sessionId:first.sessionId,turn:4,summary:'UNKNOWN TIME',source:null,project:null,timestamp:null,turnId:'4194304'};
assert.equal(await importTurn(db,legacy),true);
assert.equal(await importTurn(db,legacy),false);
const legacyStored=normalizeIdentifiedTurn(legacy);
assert.equal('project' in legacyStored,false);
await call('/tsp/write',{sessionId:first.sessionId,turn:100,summary:'REJECTED',project:'obsolete'},400);
await call('/tsp/get',{project:'obsolete'},400);
await call('/short-memory/get',{view:'project'},400);
const legacyId=legacy.turnId;
assert.deepEqual((await call('/tsp/get',{turnId:legacyId})).records,[legacyStored]);
// Exercise the actual upgrade on disposable records; retain all other fields.
const beforeUpgrade=(await call('/tsp/get',{turnId:a})).records[0];
await db.query('UPDATE type::record("tsp", $id) SET project = $label RETURN NONE;', {id:a,label:'obsolete'});
await db.query('DEFINE INDEX IF NOT EXISTS tsp_project ON TABLE tsp FIELDS project, orderKey;');
await initializeDatabase(db);
const upgraded=await db.rows('SELECT * FROM type::record("tsp", $id);',{id:a});
assert.equal('project' in (upgraded[0] as object),false);
assert.deepEqual((await call('/tsp/get',{turnId:a})).records,[beforeUpgrade]);
assert.deepEqual((await call('/tsp/get',{from:legacyStored.createdAt,to:new Date(Date.parse(legacyStored.createdAt)+1).toISOString()})).records,[legacyStored]);
const taskId = (await call('/task/set', { summary: null, summarized: [], new: [a] })).taskId;
assert.deepEqual((await call('/task/get',{taskId})).newRecords.map((r: {turnId:string})=>r.turnId),[a]);
// An identical Turn can acquire membership without changing its time or body.
const beforeAssociation=(await call('/tsp/get',{turnId:b})).records[0];
await call('/tsp/write',{sessionId:first.sessionId,turn:2,summary:'SECOND RAW',taskIds:[taskId]});
await call('/tsp/write',{sessionId:first.sessionId,turn:2,summary:'SECOND RAW',taskIds:[taskId]});
assert.deepEqual((await call('/tsp/get',{turnId:b})).records[0],beforeAssociation);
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
// Compressed references are not appended again. An invalid Task
// leaves both the TSP and existing Task unchanged.
await call('/tsp/write',{sessionId:first.sessionId,turn:1,summary:first.summary,taskIds:[taskId]});
const missingTask='00000000-0000-4000-8000-000000000000';
await call('/tsp/write',{sessionId:first.sessionId,turn:1,summary:'REJECTED',taskIds:[taskId,missingTask]},422);
await call('/tsp/write',{sessionId:first.sessionId,turn:99,summary:'REJECTED',taskIds:[taskId,missingTask]},422);
await call('/tsp/get',{sessionId:first.sessionId,turn:99},404);
assert.equal((await call('/tsp/get',{turnId:a})).records[0].summary,first.summary);
assert.deepEqual(await call('/task/get',{taskId,fields:['summarized','new'],includeTSP:false}),{taskId,summarized:[a],new:[b]});
const audit = await call('/task/get',{taskId,includeTSP:true});
assert.equal(audit.summary,'TASK RESULT');
assert.deepEqual(audit.summarizedRecords,history.summarizedRecords);
assert.deepEqual(audit.newRecords,history.newRecords);
await call('/task/get',{taskId,fields:['unknown']},400);
await call('/task/set',{taskId,summary:'TASK RESULT',summarized:[a,b],new:[b]},400);
// Task membership never hides daily raw TSPs. Missing yesterday diary asks for
// compression; today's raw list is available even if today's diary exists.
const initial = await call('/short-memory/get',{format:'json'});
assert.deepEqual(initial.days.map((d:{date:string})=>d.date),[yesterday,today]);
assert.deepEqual(initial.days[0].records.map((r:{turnId:string})=>r.turnId),[b]);
assert.equal(initial.days[0].needsDiary,true);
assert.equal(initial.days[0].tasks[0].taskId,taskId);
assert.deepEqual(initial.days[0].tasks[0].timeRange,{start:first.timestamp,end:dayStart(yesterday,config.memoryTimeZone)});
assert.deepEqual(initial.days[1].records.map((r:{turnId:string})=>r.turnId),[c]);
assert.equal(initial.days[1].needsDiary,false);
assert.equal(initial.format,'json');
assert.equal('document' in initial,false);
const initialMarkdown=await call('/short-memory/get',{});
assert.equal(initialMarkdown.format,'markdown');
assert.equal('records' in initialMarkdown.days[0],false);
assert.equal('summary' in initialMarkdown.days[0],false);
assert.doesNotMatch(initialMarkdown.document,/UNKNOWN TIME/);
assert.match(initialMarkdown.document,/SECOND RAW/);
assert.match(initialMarkdown.document,/set_diary/);
await call('/diary/set',{date:yesterday,summary:'YESTERDAY DIARY'});
await call('/diary/set',{date:today,summary:'TODAY DIARY'});
const current = await call('/short-memory/get',{format:'json'});
assert.equal(current.days[0].summary,'YESTERDAY DIARY');
assert.deepEqual(current.days[0].records,[]);
assert.equal(current.days[1].kind,'raw');
assert.equal(current.days[0].tasks[0].taskId,taskId);
const currentMarkdown=await call('/short-memory/get',{});
assert.match(currentMarkdown.document,/THIRD RAW/);
assert.match(currentMarkdown.document,new RegExp(taskId));
assert.doesNotMatch(currentMarkdown.document,/TODAY DIARY|SECOND RAW/);
assert.equal((await call('/short-memory/get',{date:today,format:'json'})).days[0].summary,'TODAY DIARY');
const range = await call('/short-memory/get',{from:before,to:today,format:'json'});
assert.deepEqual(range.days.map((d:{kind:string})=>d.kind),['raw','diary','diary']);
const raw = await call('/short-memory/get',{from:before,to:today,raw:true,format:'json'});
assert.deepEqual(raw.days.flatMap((d:{records:{turnId:string}[]})=>d.records.map(r=>r.turnId)),[a,b,c]);
await call('/diary/set',{date:yesterday,summary:'REVISED DIARY'});
assert.equal((await call('/short-memory/get',{date:yesterday,format:'json'})).days[0].summary,'REVISED DIARY');
await call('/short-memory/get',{from:today,to:yesterday},400);
await call('/short-memory/get',{date:'2026-02-30'},400);
await call('/diary/set',{date:yesterday,summary:' '},400);
assert.equal((await client.post('/short-memory/set',{})).status,404);
assert.equal((await call('/tsp/get',{turnId:legacyId})).records[0].timestamp,null);
assert.equal((await call('/tsp/get',{turnId:b})).records[0].summary,'SECOND RAW');
await call('/task/set',{taskId,summary:'TASK RESULT',summarized:[a],new:[b,legacyId]});
const related = (await call('/task/list',{})).records[0];
assert.equal(related.timeRange.start,legacyStored.createdAt);
assert.equal(related.timeRange.end,dayStart(yesterday,config.memoryTimeZone));
// More than one raw-text batch, exact day boundary, and explicit backfill.
const extraIds:string[]=[];
for(let i=0;i<21;i++) {
  const timestamp=new Date(Date.parse(dayStart(today,config.memoryTimeZone))-1).toISOString();
  extraIds.push((await call('/tsp/write',{...first,turn:10+i,timestamp,summary:'BOUNDARY '+i})).turnId);
}
const paged=await call('/short-memory/get',{date:yesterday,raw:true,format:'json'});
assert.deepEqual(paged.days[0].records.map((r:{turnId:string})=>r.turnId),[b,...extraIds]);
assert.deepEqual((await call('/short-memory/get',{date:today,raw:true,format:'json'})).days[0].records.map((r:{turnId:string})=>r.turnId),[c]);
assert.equal((await call('/tsp/write',{sessionId:legacy.sessionId,turn:legacy.turn,summary:legacy.summary,timestamp:first.timestamp})).turnId,legacyId);
const corrected=(await call('/tsp/get',{turnId:legacyId})).records[0];
assert.equal(corrected.createdAt,legacyStored.createdAt);
assert.equal(corrected.timestamp,first.timestamp);
assert.ok(corrected.updatedAt);
assert.equal((await call('/task/list',{})).records[0].timeRange.start,first.timestamp);
await call('/tsp/write',{sessionId:legacy.sessionId,turn:legacy.turn,summary:legacy.summary,timestamp:null});
assert.equal((await call('/task/list',{})).records[0].timeRange.start,legacyStored.createdAt);
const secondTask = (await call('/task/set',{summary:null,summarized:[],new:[c]})).taskId;
assert.ok(secondTask);
const tasks = await call('/task/list',{limit:1});
assert.ok(tasks.nextAfterTaskId);
assert.equal((await call('/task/list',{limit:1,afterTaskId:tasks.nextAfterTaskId})).records.length,1);

// Admin shares domain routes behind separate authentication.
assert.equal((await createClient(adminOrigin,{Host:'other.example'}).get('/')).status,403);
assert.equal((await admin.get('/')).status,200);
assert.equal((await admin.get('/debug')).status,200);
assert.equal((await admin.get('/tsp?source=Harness+A')).status,200);
assert.equal((await admin.get('/task')).status,200);
assert.equal((await admin.post('/memory/tsp/list',{source:['Harness B']})).data.records[0].turnId,b);
// All distinct labels, independent of page limits and current filters.
// Multiple records share Harness A; older records include null metadata.
const filters=await admin.post('/memory/tsp/filters',{});
assert.equal(filters.status,200);
assert.deepEqual(filters.data,{source:['Harness A','Harness B']});
const selected=await admin.post('/memory/tsp/list',{source:['Harness B'],sessionId:first.sessionId});
assert.equal(selected.status,200);
assert.deepEqual(selected.data.records.map((r:{turnId:string})=>r.turnId),[b]);
const multi={source:['Harness A','Harness B'],from:first.timestamp,to:new Date(Date.parse(dayStart(yesterday,config.memoryTimeZone))+1).toISOString(),order:'asc',limit:1};
const multiFirst=await admin.post('/memory/tsp/list',multi);
assert.equal(multiFirst.status,200);
assert.deepEqual(multiFirst.data.records.map((r:{turnId:string})=>r.turnId),[a]);
const multiNext=await admin.post('/memory/tsp/list',{...multi,beforeTurnId:multiFirst.data.nextBeforeTurnId});
assert.equal(multiNext.status,200);
assert.deepEqual(multiNext.data.records.map((r:{turnId:string})=>r.turnId),[b]);
assert.equal(multiNext.data.nextBeforeTurnId,null);
assert.equal((await admin.post('/memory/tsp/list',{source:['Harness B'],sessionId:'missing-session'})).data.records.length,0);
assert.equal((await admin.post('/memory/tsp/list',{source:'Harness B'})).status,400);
assert.deepEqual((await admin.post('/memory/tsp/list',{source:[]})).data,(await admin.post('/memory/tsp/list',{})).data);
assert.equal((await anonymous.post('/memory/tsp/filters',{})).status,401);
assert.equal((await client.post('/memory/tsp/filters',{})).status,404);
// Reproduce historical rows whose valid time is not stored in canonical ISO
// spelling. This script is restricted to an initially empty disposable DB.
const equivalentTime=dayStart(yesterday,config.memoryTimeZone).replace('.000Z','+00:00');
await db.query('UPDATE type::record("tsp", $id) SET timestamp = $timestamp RETURN NONE;', {id:b,timestamp:equivalentTime});
assert.equal((await call('/tsp/get',{turnId:b})).records[0].timestamp,dayStart(yesterday,config.memoryTimeZone));
const lower=dayStart(yesterday,config.memoryTimeZone);
const upper=new Date(Date.parse(lower)+1).toISOString();
assert.deepEqual((await call('/tsp/get',{from:lower,to:upper})).records.map((r:{turnId:string})=>r.turnId),[b]);
assert.deepEqual((await admin.post('/memory/tsp/list',{from:lower,to:upper})).data.records.map((r:{turnId:string})=>r.turnId),[b]);
assert.equal((await call('/short-memory/get',{date:yesterday,raw:true,format:'json'})).days[0].records[0].turnId,b);
// Historical overrides and equal effective times must sort before pagination.
// Legacy override was cleared above; its 2020 allocation time is the earliest.
const expectedTurns=[legacyId,a,b,...extraIds,c];
for(const order of ['asc','desc'] as const) {
  const seen:string[]=[];
  let cursor:string|undefined;
  do {
    const result=await admin.post('/memory/tsp/list',{order,limit:3,...(cursor?{beforeTurnId:cursor}:{})});
    assert.equal(result.status,200);
    seen.push(...result.data.records.map((record:{turnId:string})=>record.turnId));
    cursor=result.data.nextBeforeTurnId;
  } while(cursor && seen.length<=expectedTurns.length);
  assert.equal(cursor,null);
  assert.deepEqual(seen,order==='asc'?expectedTurns:[...expectedTurns].reverse());
  const ordered=order==='asc'?[taskId,secondTask]:[secondTask,taskId];
  const firstPage=await call('/task/list',{order,limit:1});
  assert.deepEqual(firstPage.records.map((task:{taskId:string})=>task.taskId),ordered.slice(0,1));
  assert.ok(firstPage.nextAfterTaskId);
  const nextPage=await call('/task/list',{order,limit:1,afterTaskId:firstPage.nextAfterTaskId});
  assert.deepEqual(nextPage.records.map((task:{taskId:string})=>task.taskId),ordered.slice(1));
  assert.equal(nextPage.nextAfterTaskId,null);
}
assert.deepEqual((await admin.post('/short-memory/get',{date:yesterday,raw:true})).data,await call('/short-memory/get',{date:yesterday,raw:true}));
assert.deepEqual((await admin.post('/task/get',{taskId,includeTSP:true})).data,await call('/task/get',{taskId,includeTSP:true}));
const update = {taskId,summary:'MANUALLY EDITED',summarized:[a,b]};
assert.equal((await admin.post('/task/set',update)).status,200);
assert.equal((await call('/task/get',{taskId})).summary,'MANUALLY EDITED');
assert.equal((await anonymous.post('/task/set',update)).status,401);
assert.equal((await createClient(adminOrigin,{Cookie:cookie}).post('/task/set',update)).status,403);
assert.equal((await createClient(adminOrigin,{Cookie:cookie,Origin:'https://other.example'}).post('/task/set',update)).status,403);
// Compression must preserve uncovered references and any later append.
const stale=await call('/task/get',{taskId,includeTSP:false});
assert.deepEqual(stale.new,[legacyId]);
const secondBefore=await call('/task/get',{taskId:secondTask,includeTSP:false});
const linkedInput={sessionId:first.sessionId,turn:99,summary:'SHARED LABOR',taskIds:[taskId,secondTask]};
// The actual API transaction writes the TSP first. Reject the subsequent
// Task UPDATE inside SurrealDB, not during application validation.
await db.query('DEFINE EVENT acceptance_rollback ON TABLE task_summary WHEN $event = "UPDATE" THEN { THROW "acceptance rollback"; };');
try {
  await call('/tsp/write',linkedInput,500);
} finally {
  await db.query('REMOVE EVENT acceptance_rollback ON TABLE task_summary;');
}
await call('/tsp/get',{sessionId:first.sessionId,turn:99},404);
assert.deepEqual(await call('/task/get',{taskId,includeTSP:false}),stale);
assert.deepEqual(await call('/task/get',{taskId:secondTask,includeTSP:false}),secondBefore);
const linked=(await call('/tsp/write',linkedInput)).turnId;
assert.equal((await call('/tsp/write',linkedInput)).turnId,linked);
assert.deepEqual((await call('/task/get',{taskId,fields:['new'],includeTSP:false})).new,[legacyId,linked]);
assert.deepEqual((await call('/task/get',{taskId:secondTask,fields:['new'],includeTSP:false})).new,[c,linked]);
assert.equal('taskIds' in (await call('/tsp/get',{turnId:linked})).records[0],false);
const compressed={taskId,summary:'COMPRESSED SNAPSHOT',summarized:[...stale.summarized,...stale.new]};
assert.equal((await call('/task/set',compressed)).taskId,taskId);
assert.deepEqual(await call('/task/get',{taskId,includeTSP:false}),{...compressed,new:[linked]});
await call('/task/set',{taskId,summary:'STALE COVERAGE',summarized:[a,b]},409);
await call('/task/set',{...compressed,summarized:[...compressed.summarized,c]},409);
assert.deepEqual(await call('/task/get',{taskId,includeTSP:false}),{...compressed,new:[linked]});
const beforeEdit = (await call('/tsp/get',{turnId:a})).records[0];
const tspEdit = {sessionId:beforeEdit.sessionId,turn:beforeEdit.turn,summary:'TSP EDITED IN PANEL'};
assert.equal((await admin.post('/tsp/write',tspEdit)).data.turnId,a);
const afterEdit=(await call('/tsp/get',{turnId:a})).records[0];
assert.deepEqual(afterEdit,{...beforeEdit,summary:tspEdit.summary,updatedAt:afterEdit.updatedAt});
assert.ok(afterEdit.updatedAt >= beforeEdit.updatedAt);
assert.equal((await call('/short-memory/get',{date:yesterday,format:'json'})).days[0].tasks[0].taskId,taskId);
assert.equal((await createClient(adminOrigin).post('/tsp/write',tspEdit)).status,401);
assert.equal((await client.post('/memory/tsp/list',{})).status,404);
assert.equal((await anonymous.post('/diary/set',{date:yesterday,summary:'UNAUTHORIZED'})).status,401);
console.log('PASS: daily diary replacement, raw/range reads, Task time mapping, shared private panel operations.');
console.log('Restart verification: node dist/node/src/check-short.js --verify-diary '+yesterday+' (current launch token on stdin)');
