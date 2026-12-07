import assert from 'node:assert/strict';
import { readRuntimeConfig, secret } from './config.ts';
import { createClient } from './client.ts';

// This acceptance changes the singleton Short Memory index. NEVER run on a real
// memory database. Require both explicit intent and a completely empty database.
assert.deepEqual(process.argv.slice(2), ['--disposable'], 'Run only on a fresh disposable Compose instance.');
const config = readRuntimeConfig();
const origin = 'http://127.0.0.1:' + config.port;
const client = createClient(origin, { Authorization: 'Bearer ' + config.key });
async function call(path: string, args: object, status = 200) {
  const response = await client.post(path, args);
  assert.equal(response.status, status, path);
  return response.data;
}
const empty = await call('/short-memory/get', { view: 'index' });
assert.deepEqual(empty, { revision: 0, throughTurnId: null, entries: [], pending: { records: [], more: false } },
  'Refusing to change a nonempty database.');
assert.deepEqual((await call('/task-summary/list', {})).records, []);
assert.equal((await call('/prompt/get', { name: 'short_memory' })).name, 'short_memory');
const first = { sessionId: 'short-acceptance', turn: 1, summary: 'FIRST RAW', project: 'Test A', timestamp: '2026-12-07T08:00:00Z' };
const a = (await call('/tsp/write', first)).turnId;
const b = (await call('/tsp/write', { ...first, turn: 2, summary: 'SECOND RAW', project: 'Test B', timestamp: '2026-12-07T09:00:00Z' })).turnId;
const c = (await call('/tsp/write', { sessionId: first.sessionId, turn: 3, summary: 'THIRD RAW' })).turnId;
const taskId = (await call('/task-summary/set', { summary: null, summarized: [], new: [a] })).taskId;
assert.deepEqual((await call('/task-summary/get',{taskId})).newRecords.map((r: {turnId:string})=>r.turnId),[a]);
await call('/task-summary/set',{taskId,summary:null,summarized:[],new:[a,b]});
assert.equal((await call('/task-summary/get',{taskId,view:'index'})).summary,null);
assert.deepEqual((await call('/task-summary/get',{taskId})).newRecords.map((r: {turnId:string})=>r.turnId),[a,b]);
await call('/task-summary/set',{taskId,summary:'TASK RESULT',summarized:[a],new:[b]});
const partial = await call('/task-summary/get',{taskId});
assert.equal(partial.summary,'TASK RESULT');
assert.deepEqual(partial.newRecords.map((r: {turnId:string})=>r.turnId),[b]);
await call('/task-summary/set',{taskId,summary:'TASK RESULT',summarized:[a,b],new:[b]},400);
const pending = await call('/short-memory/get', { view: 'index', pendingLimit: 2 });
assert.deepEqual(pending.pending.records.map((r: { turnId: string }) => r.turnId), [a,b]);
assert.equal(pending.pending.more,true);
const entries = [{type:'task',id:taskId},{type:'tsp',id:b},{type:'tsp',id:c}];
const initial = { revision:0,throughTurnId:b,entries };
assert.deepEqual(await call('/short-memory/set',initial),{ok:true,revision:1});
const current = await call('/short-memory/get',{view:'project'});
assert.equal(current.revision,1);
assert.match(current.document,/TASK RESULT/);
assert.match(current.document,/Test A.*Test B/);
assert.match(current.document,/THIRD RAW/);
assert.match(current.document,/SECOND RAW/);
assert.equal(current.document.split('SECOND RAW').length,2);
assert.deepEqual(current.pending.records.map((r: { turnId: string })=>r.turnId),[c]);
await call('/short-memory/set',initial,409);
await call('/short-memory/set',{...initial,revision:1,throughTurnId:a},409);
await call('/short-memory/set',{...initial,revision:1,entries:[{type:'task',id:'00000000-0000-4000-8000-000000000001'}]},422);
// New experiences are read live; compression remains an explicit write.
assert.equal((await call('/tsp/write',{...first,turn:2,summary:'SECOND REVISED',project:'Test B',timestamp:'2026-12-07T10:00:00Z'})).turnId,b);
const pendingTask = await call('/task-summary/get',{taskId});
assert.equal(pendingTask.summary,'TASK RESULT');
assert.equal(pendingTask.newRecords[0].summary,'SECOND REVISED');
assert.match((await call('/short-memory/get',{view:'time'})).document,/SECOND REVISED/);
await call('/task-summary/set',{taskId,summary:'COMPRESSED BOTH',summarized:[a,b],new:[]});
const compressed = await call('/short-memory/get',{view:'project'});
assert.match(compressed.document,/COMPRESSED BOTH/);
assert.doesNotMatch(compressed.document,/SECOND REVISED/);
await call('/task-summary/set',{taskId,summary:'SPLIT TASK',summarized:[a],new:[]});
const split = await call('/short-memory/get',{view:'time'});
assert.match(split.document,/SPLIT TASK/);
assert.match(split.document,/SECOND REVISED/);
assert.doesNotMatch(split.document,/COMPRESSED BOTH/);
const secondTask = (await call('/task-summary/set',{summary:'NEW TASK',summarized:[b],new:[]})).taskId;
assert.deepEqual(await call('/short-memory/set',{revision:1,throughTurnId:c,entries:[{type:'task',id:secondTask},{type:'tsp',id:c}]}),{ok:true,revision:2});
const rolled = await call('/short-memory/get',{view:'project'});
assert.match(rolled.document,/NEW TASK/);
assert.doesNotMatch(rolled.document,/SPLIT TASK/);
assert.equal(rolled.pending.records.length,0);
assert.equal((await call('/task-summary/get',{taskId})).summary,'SPLIT TASK');
assert.equal((await call('/tsp/get',{turnId:a})).records[0].summary,'FIRST RAW');
const tasks = await call('/task-summary/list',{limit:1});
assert.ok(tasks.nextAfterTaskId);
assert.equal((await call('/task-summary/list',{limit:1,afterTaskId:tasks.nextAfterTaskId})).records.length,1);

// Admin is separately authenticated, read-only, and absent from the public API.
const adminOrigin = 'http://127.0.0.1:' + config.adminPort;
const admin = createClient(adminOrigin,{Authorization:'Basic '+Buffer.from('admin:'+secret('ADMIN_PASSWORD')).toString('base64')});
assert.equal((await createClient(adminOrigin).get('/')).status,401);
assert.equal((await createClient(adminOrigin,{Host:'other.example'}).get('/')).status,403);
assert.equal((await admin.get('/')).status,200);
assert.equal((await admin.get('/debug')).status,200);
assert.equal((await admin.post('/memory/tsp/list',{project:'Test B'})).data.records[0].turnId,b);
assert.equal((await admin.post('/memory/short/get',{view:'index'})).data.revision,2);
assert.equal((await admin.post('/memory/short/set',{})).status,404);
assert.equal((await client.post('/memory/tsp/list',{})).status,404);
console.log('PASS: rolling index, live source revisions, task regrouping, cursor and conflict safety, private panel reads.');
