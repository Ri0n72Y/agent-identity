import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { packageRoot } from '../../src/runtime/paths.ts';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, link, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileSystem } from '../../src/filesystem/local.ts';
import { FileError } from '../../src/filesystem/types.ts';
import { createLegacyTspService } from './legacy-tsp.ts';
import { createApp } from '../../src/app.ts';
import { createLegacyTaskService } from './legacy-task.ts';
import { nextTurnId, isTurnId, snowflakeEpoch } from '../../src/tsp/identity.ts';
import { normalizeIdentifiedTurn, eventTime, buildTurn } from '../../src/tsp/time.ts';
import { Context, Logger } from '@deepseek-ai/cordis';
import { configureLogger, createDiagnostics } from '../../src/debug.ts';
import type { DebugLog } from '../../src/debug.ts';
import { createAdminApp } from '../../src/admin/app.ts';
import { createAdminCredentials } from '../../src/admin/auth.ts';

const key = 'test-key-'.repeat(4);
const unknownMetadata = { source: null, timestamp: null };

async function fixture(t: TestContext, log?: DebugLog) {
  const dir = await mkdtemp(join(tmpdir(), 'memory-'));
  const root = join(dir, 'workspace');
  await mkdir(root);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fs = await createFileSystem(root);
  const tsp = await createLegacyTspService(fs);
  // These historical filesystem fixtures cover only the old operations.
  // Live association/compression/transactions use the disposable SurrealDB check.
  const tasks=createLegacyTaskService(fs,tsp);
  const app=createApp({
    get:tsp.get,
    write(input,trace) {
      if(input.taskIds!==undefined) throw new FileError(400,'Legacy fixture does not support Task association.');
      return tsp.write(input,trace);
    },
  },{
    get:tasks.get,
    set(input,trace) {
      if(!('new' in input)) throw new FileError(400,'Legacy fixture does not support incremental compression.');
      return tasks.set(input,trace);
    },
  },key,log);
  function post(endpoint: string, args: object, authenticated = true) {
    return app.request(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(authenticated ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify(args),
    });
  }
  async function call(endpoint: string, args: object) {
    const response = await post(endpoint, args);
    assert.equal(response.status, 200, endpoint);
    return response.json();
  }
  return { dir, root, fs, post, call };
}

test('TSP preserves source fields, stable Turn IDs and paginated numeric order', async t => {
  const { root, call, post } = await fixture(t);
  const sessionId = 'a/会话';
  const record = { sessionId, turn: 2, summary: '我记录了第二轮。' };
  const next = { sessionId, turn: 10, summary: '我记录了第十轮。' };
  const other = { sessionId: 'other', turn: 2, summary: '独立会话' };
  const started=Date.now();
  const nextId=(await call('/tsp/write',next)).turnId;
  const nextStored=(await call('/tsp/get',{turnId:nextId})).records[0];
  assert.deepEqual(nextStored,{...unknownMetadata,...next,turnId:nextId,createdAt:nextStored.createdAt,updatedAt:nextStored.createdAt});
  assert.ok(Date.parse(nextStored.createdAt)>=started && Date.parse(nextStored.createdAt)<=Date.now());
  const recordId = (await call('/tsp/write', record)).turnId;
  const firstStored=(await call('/tsp/get',{turnId:recordId})).records[0];
  const otherId=(await call('/tsp/write',other)).turnId;
  const otherStored=(await call('/tsp/get',{turnId:otherId})).records[0];
  assert.deepEqual(otherStored,{...unknownMetadata,...other,turnId:otherId,createdAt:otherStored.createdAt,updatedAt:otherStored.createdAt});
  const revisedInput = { ...record, summary: '修订' };
  assert.equal((await call('/tsp/write', revisedInput)).turnId, recordId);
  const revised=(await call('/tsp/get',{turnId:recordId})).records[0];
  assert.deepEqual(revised,{...firstStored,...revisedInput,updatedAt:revised.updatedAt});
  assert.ok(revised.updatedAt>=firstStored.updatedAt);
  await call('/tsp/write',revisedInput);
  assert.deepEqual((await call('/tsp/get',{turnId:recordId})).records,[revised]);
  assert.ok(isTurnId(recordId));
  assert.equal(new Set([recordId, nextStored.turnId, otherStored.turnId]).size, 3);
  assert.deepEqual(await call('/tsp/get', { turnId: recordId }), { records: [revised], nextBeforeTurn: null });
  const path = join(root, 'tsp', 'turn-summary', '612fe4bc9ae8af9d', '2.json');
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), revised);
  assert.deepEqual(await call('/tsp/get', { sessionId, turn: 2 }), { records: [revised], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId }), { records: [revised, nextStored], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId, limit: 1 }), { records: [nextStored], nextBeforeTurn: 10 });
  assert.deepEqual(await call('/tsp/get', { sessionId, beforeTurn: 10 }), { records: [revised], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId: 'other' }), { records: [otherStored], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId: 'missing' }), { records: [], nextBeforeTurn: null });
  assert.equal((await post('/tsp/get', { sessionId, turn: 3 })).status, 404);
  // Recreate the service to verify that no in-memory record cache is required.
  assert.deepEqual(await (await createLegacyTspService(await createFileSystem(root))).get({ sessionId, turn: 2 }),
    { records: [revised], nextBeforeTurn: null });
  assert.equal((await post('/tsp/write', { ...record, summary: '  ' })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, extra: true })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, turn: 0 })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, sessionId: '\ud800' })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, sessionId: 'x'.repeat(121) })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, summary: '字'.repeat(5500) })).status, 413);
  assert.equal((await post('/tsp/write', record, false)).status, 401);
  assert.equal((await post('/tsp/get', { sessionId, turn: 2 }, false)).status, 401);
  assert.equal((await post('/tsp/get', { sessionId, turn: 2, limit: 1 })).status, 400);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), revised);
  for (const route of ['/files/list', '/files/read', '/files/write', '/files/append', '/files/edit', '/files/search', '/files/info', '/directories/create']) {
    assert.equal((await post(route, { path: '.' })).status, 404, route);
  }
});

test('TSP rejects persisted identity mismatch rather than returning another Session record', async t => {
  const { root, call, post } = await fixture(t);
  await call('/tsp/write', { sessionId: 'a', turn: 1, summary: 'valid' });
  await writeFile(join(root, 'tsp', 'turn-summary', '61', '1.json'),
    JSON.stringify({ sessionId: 'b', turn: 1, summary: 'wrong' }));
  assert.equal((await post('/tsp/get', { sessionId: 'a', turn: 1 })).status, 500);
});

test('filesystem service refuses traversal, Windows aliases, links and metadata', async t => {
  const { dir, root, fs } = await fixture(t);
  const outside = join(dir, 'outside.txt');
  await writeFile(outside, 'outside');
  await mkdir(join(root, '.git'));
  await writeFile(join(root, '.git', 'config'), 'private');
  await mkdir(join(dir, 'other'));
  await writeFile(join(dir, 'other', 'note.md'), 'outside');
  await symlink(join(dir, 'other'), join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await link(outside, join(root, 'hardlink'));
  const forbidden = (error: unknown) => error instanceof FileError && error.status === 403;
  for (const path of ['../outside.txt', outside, 'C:/Windows/test', 'CON.txt', 'note.md:stream', 'x\\..\\a', '.git/config', 'linked/note.md', 'hardlink']) {
    await assert.rejects(fs.read(path), forbidden);
    await assert.rejects(fs.write(path, 'no'), forbidden);
  }
  assert.equal(await readFile(outside, 'utf8'), 'outside');
  assert.equal(await readFile(join(dir, 'other', 'note.md'), 'utf8'), 'outside');
  assert.deepEqual((await fs.list('.')).entries, []);
});

test('TSP never follows a linked session directory', async t => {
  const { root, dir, fs, post } = await fixture(t);
  const outside = join(dir, 'other');
  await mkdir(outside);
  await fs.mkdir('tsp/turn-summary');
  await symlink(outside, join(root, 'tsp', 'turn-summary', '61'), process.platform === 'win32' ? 'junction' : 'dir');
  await writeFile(join(outside, '1.json'), 'outside');
  assert.equal((await post('/tsp/write', { sessionId: 'a', turn: 1, summary: 'no' })).status, 403);
  assert.equal((await post('/tsp/get', { sessionId: 'a', turn: 1 })).status, 403);
  assert.equal(await readFile(join(outside, '1.json'), 'utf8'), 'outside');
});

test('HTTP diagnostics correlate real persistence, reads and rejection without logging credentials or summaries', async t => {
  const events: Array<{ event: string; fields: Parameters<DebugLog>[1] }> = [];
  const { post, root } = await fixture(t, (event, fields) => events.push({ event, fields }));
  const summary = 'private-summary-marker';
  const record = { sessionId: 'debug-session', turn: 1, summary };
  const path = 'tsp/turn-summary/64656275672d73657373696f6e/1.json';
  const written = await post('/tsp/write', record);
  assert.equal(written.status, 200);
  const requestId = written.headers.get('X-Request-Id');
  assert.ok(requestId);
  const { turnId } = await written.json();
  const persisted=JSON.parse(await readFile(join(root,path),'utf8'));
  assert.deepEqual(persisted,{...unknownMetadata,...record,turnId,createdAt:persisted.createdAt,updatedAt:persisted.createdAt});
  assert.ok(Number.isFinite(Date.parse(persisted.createdAt)));
  const writtenEvents = events.filter(e => e.fields?.requestId === requestId);
  assert.ok(writtenEvents.some(e => e.event === 'tsp.write.complete' && e.fields?.path === path));
  assert.ok(writtenEvents.some(e => e.event === 'http.response' && e.fields?.status === 200));

  const read = await post('/tsp/get', { sessionId: record.sessionId, turn: 1 });
  assert.equal(read.status, 200);
  assert.ok(events.some(e => e.event === 'tsp.read.complete' &&
    e.fields?.requestId === read.headers.get('X-Request-Id') && e.fields?.path === path));

  const denied = await post('/tsp/write', record, false);
  assert.equal(denied.status, 401);
  const deniedEvents = events.filter(e => e.fields?.requestId === denied.headers.get('X-Request-Id'));
  assert.ok(deniedEvents.some(e => e.event === 'http.response' && e.fields?.status === 401));
  assert.ok(!deniedEvents.some(e => e.event.startsWith('tsp.')));

  assert.equal((await post('/tsp/write', { ...record, summary: '' })).status, 400);
  assert.ok(events.some(e => e.event === 'http.validation_failed'));
  assert.equal((await post('/tsp/get', { sessionId: record.sessionId, turn: 2 })).status, 404);
  assert.ok(events.some(e => e.event === 'http.error' && e.fields?.status === 404));
  const logs = JSON.stringify(events);
  assert.ok(!logs.includes(key));
  assert.ok(!logs.includes(summary));
});

test('local admin serves real terminal assets and incremental logs without exposing them through the API', async t => {
  const { post } = await fixture(t);
  const port = 3183;
  const host = '127.0.0.1:' + port;
  const credentials = createAdminCredentials();
  const {token} = credentials;
  const ctx=new Context();
  configureLogger(ctx);
  t.after(()=>ctx.fiber.dispose());
  const diagnostics=createDiagnostics(ctx);
  const admin = await createAdminApp(port, credentials,undefined,diagnostics);
  const request = (path: string, headers: Record<string, string> = {}) =>
    admin.request('http://' + host + path, { headers: { Host: host, ...headers } });
  const unauthorized = await request('/');
  assert.equal(unauthorized.status, 401);
  assert.equal(await unauthorized.text(), 'Unauthorized');
  const assets = (await readdir(new URL('dist/admin/assets/', packageRoot))).map(name => '/assets/' + name);
  assert.ok(assets.some(path => path.endsWith('.js')));
  assert.ok(assets.some(path => path.endsWith('.css')));
  const denied = await request(assets.find(path => path.endsWith('.js'))!);
  assert.equal(denied.status,401);
  assert.equal(denied.headers.get('Cache-Control'),'no-store');
  assert.equal((await request('/logs')).status,401);
  assert.equal((await request('/client-plugins')).status,401);
  assert.equal((await request('/?token=wrong')).status,401);
  assert.equal((await request('/debug?token='+token)).status,401);
  const login = await request('/?token='+token);
  assert.equal(login.status,303);
  assert.equal(login.headers.get('Location'),'/');
  assert.equal(login.headers.get('Referrer-Policy'),'no-referrer');
  const signed = login.headers.get('Set-Cookie')!;
  assert.match(signed,/HttpOnly/i);
  assert.match(signed,/SameSite=Strict/i);
  assert.doesNotMatch(signed,/; Secure/i);
  assert.ok(!signed.includes(token));
  const local = (path: string, headers: Record<string, string> = {}) =>
    request(path, {Cookie:signed.split(';')[0], ...headers});
  const page = await local('/');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('Cache-Control'),'no-store');
  const html = await page.text();
  assert.match(html,/data-debug-only="true"/);
  const buildResponse=await local('/client-plugins');
  assert.equal(buildResponse.status,200);
  assert.equal(buildResponse.headers.get('Cache-Control'),'no-store');
  const build=await buildResponse.json() as import('../../src/admin/client-build.ts').ClientBuild;
  assert.ok(html.includes(build.shell));
  // The initial document must carry the exact complete graph, not require
  // a first poll against a possibly newer release.
  const initial=html.match(/data-client-build="([^"]+)"/)?.[1];
  assert.ok(initial);
  assert.deepEqual(JSON.parse(decodeURIComponent(initial)),build);
  assert.ok(build.shellCss.length>0);
  const importMap=JSON.stringify({imports:build.imports});
  assert.ok(html.includes('<script type="importmap">'+importMap+'</script>'));
  const expectedHash=createHash('sha256').update(importMap).digest('base64');
  assert.ok(page.headers.get('Content-Security-Policy')?.includes("script-src 'self' 'sha256-"+expectedHash+"';"));
  for(const path of Object.values(build.imports)) assert.ok(assets.includes(path));
  for(const path of build.shellCss) {assert.ok(html.includes(path));assert.ok(assets.includes(path));}
  assert.equal(new Set(Object.values(build.pages)).size,4);
  for(const path of Object.values(build.pages)) assert.ok(assets.includes(path));
  assert.equal((await local('/debug')).status, 200);
  // A real split build has lazy JS chunks not directly linked by the HTML.
  assert.ok(assets.some(path => path.endsWith('.js') && !html.includes(path)));
  assert.ok(assets.some(path => path.endsWith('.js') && html.includes(path)));
  for (const path of assets) {
    const response = await local(path);
    assert.equal(response.status, 200,path);
    assert.equal(response.headers.get('Cache-Control'),'private, max-age=31536000, immutable');
    if(path.endsWith('.js')) assert.match(response.headers.get('Content-Type') ?? '',/javascript/);
    if(path.endsWith('.css')) assert.match(response.headers.get('Content-Type') ?? '',/text\/css/);
    assert.ok((await response.arrayBuffer()).byteLength>0);
  }
  const missing=await local('/assets/missing-12345678.js');
  assert.equal(missing.status,404);
  assert.equal(missing.headers.get('Cache-Control'),'no-store');
  assert.equal((await local('/assets/index.html')).status,404);
  assert.equal((await local('/memory.js')).status,404);
  assert.equal((await local('/logs', { Host: 'external.example' })).status, 403);
  assert.equal((await local('/logs', { Origin: 'https://external.example' })).status, 403);
  assert.equal((await local('/logs', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await local('/logs?after=NaN')).status, 400);
  const first = await (await local('/logs')).json();
  const cursor = first.entries.at(-1)?.sn ?? 0;
  diagnostics.debug('admin.acceptance', { status: 200 });
  ctx.logger('framework-test').warn('load %s','component');
  ctx.logger('framework-test').error(new Error('Rejected token '+token+'; literal %s'));
  const result = await (await local('/logs?instance=' + first.instance + '&after=' + cursor)).json();
  assert.equal(result.reset, false);
  assert.deepEqual(result.entries.map((entry: { name:string;type:string;args:unknown[] }) => [entry.type,entry.args[0]]), [['debug','admin.acceptance'],['warn','load %s'],['error','%s']]);
  assert.equal(result.entries[1].name,'framework-test');
  assert.equal(result.entries[1].args[1],'component');
  const rendered=Logger.format({colors:false,export:()=>{}},result.entries[2]);
  assert.match(rendered,/^Error: Rejected token \[redacted\]; literal %s\n/);
  assert.match(rendered,/\n\s+at /);
  assert.ok(!rendered.includes(token));
  assert.ok(result.entries[0].sn<result.entries[1].sn && result.entries[1].sn<result.entries[2].sn);
  assert.ok(!JSON.stringify(result).includes(token));
  assert.equal(result.entries[0].type,'debug');
  assert.deepEqual(result.entries[0].args[1],{status:200});
  assert.equal((await post('/logs', {})).status, 404);
  assert.equal((await local('/tsp/get')).status, 404);
  assert.equal((await local('/dist/runtime/connector.env')).status, 404);
});

test('Public dashboard requires its exact HTTPS origin and an unexpired signed cookie', async () => {
  const port = 3183;
  const credentials = createAdminCredentials();
  const {token, signingKey} = credentials;
  const publicOrigin = 'https://memory.example.com';
  const host = new URL(publicOrigin).host;
  const admin = await createAdminApp(port,{...credentials,publicOrigin});
  const request = (path:string, headers:Record<string,string> = {}, method='GET') =>
    admin.request('http://127.0.0.1:'+port+path,{method,headers:{Host:host,'X-Forwarded-Proto':'https',...headers}});
  const login = await request('/?token='+token);
  assert.equal(login.status,303);
  assert.equal(login.headers.get('Location'),'/');
  assert.equal(login.headers.get('Cache-Control'),'no-store');
  const signed = login.headers.get('Set-Cookie')!;
  assert.match(signed,/^__Host-amadeus_admin=/);
  assert.match(signed,/; Secure/i);
  assert.match(signed,/; HttpOnly/i);
  assert.doesNotMatch(signed,/; Domain=/i);
  const Cookie = signed.split(';')[0];
  assert.equal((await request('/debug',{Cookie})).status,200);
  assert.equal((await request('/logs',{Cookie:Cookie+'x'})).status,401);
  assert.equal((await request('/?token='+token,{Host:'mcp.example.com'})).status,403);
  assert.equal((await request('/?token='+token,{'X-Forwarded-Proto':'http'})).status,403);
  assert.equal((await request('/logs',{Cookie,Origin:'https://mcp.example.com'})).status,403);
  assert.equal((await request('/logs',{Cookie,'Sec-Fetch-Site':'same-site'})).status,403);
  assert.equal((await request('/task/set',{Cookie},'POST')).status,403);
  const { generateSignedCookie } = await import('hono/cookie');
  const expired = await generateSignedCookie('__Host-amadeus_admin',publicOrigin+'|1',signingKey,{secure:true,path:'/'});
  assert.equal((await request('/logs',{Cookie:expired.split(';')[0]})).status,401);
  const wrongOrigin = await generateSignedCookie('__Host-amadeus_admin','http://127.0.0.1:3183|'+(Math.floor(Date.now()/1000)+60),signingKey,{secure:true,path:'/'});
  assert.equal((await request('/logs',{Cookie:wrongOrigin.split(';')[0]})).status,401);
  const forged = await generateSignedCookie('__Host-amadeus_admin',publicOrigin+'|'+(Math.floor(Date.now()/1000)+60),token,{secure:true,path:'/'});
  assert.equal((await request('/logs',{Cookie:forged.split(';')[0]})).status,401);
  // Construct a fresh server instance using the same credential factory as start.ts.
  const restarted = createAdminCredentials();
  assert.notEqual(restarted.token,token);
  assert.notEqual(restarted.signingKey,signingKey);
  const rotated = await createAdminApp(port,{...restarted,publicOrigin});
  const afterRestart = (path:string, headers:Record<string,string> = {}) =>
    rotated.request('http://127.0.0.1:'+port+path,{headers:{Host:host,'X-Forwarded-Proto':'https',...headers}});
  assert.equal((await afterRestart('/logs',{Cookie})).status,401);
  assert.equal((await afterRestart('/?token='+token)).status,401);
  const newLogin = await afterRestart('/?token='+restarted.token);
  assert.equal(newLogin.status,303);
  assert.equal((await afterRestart('/logs',{Cookie:newLogin.headers.get('Set-Cookie')!.split(';')[0]})).status,200);
});

test('Legacy TSPs receive stable Snowflake IDs, preserve text, and survive restart and concurrent writes', async t => {
  const { root, fs } = await fixture(t);
  const original = { sessionId: 'legacy', turn: 7, summary: 'original text' };
  await fs.mkdir('tsp/turn-summary/6c6567616379');
  await fs.write('tsp/turn-summary/6c6567616379/7.json', JSON.stringify(original));
  const existingId = (10n << 22n).toString();
  const oldIdentified = { ...original, turn: 8, turnId: existingId };
  await fs.write('tsp/turn-summary/6c6567616379/8.json', JSON.stringify(oldIdentified));
  const tsp = await createLegacyTspService(fs);
  const first = (await tsp.get({ sessionId: 'legacy', turn: 7 })).records[0];
  assert.deepEqual((await tsp.get({ turnId: existingId })).records, [normalizeIdentifiedTurn({ ...unknownMetadata, ...oldIdentified })]);
  assert.deepEqual(JSON.parse(await readFile(join(root, 'tsp/turn-summary/6c6567616379/8.json'), 'utf8')),
    normalizeIdentifiedTurn({ ...unknownMetadata, ...oldIdentified }));
  assert.ok(isTurnId(first.turnId));
  assert.deepEqual(first, normalizeIdentifiedTurn({ ...unknownMetadata, ...original, turnId: first.turnId }));
  const reopened = await createLegacyTspService(await createFileSystem(root));
  assert.deepEqual((await reopened.get({ turnId: first.turnId })).records, [first]);
  assert.equal(await reopened.write({ ...original, summary: 'revised' }), first.turnId);
  const ids = await Promise.all(Array.from({ length: 20 }, (_, i) =>
    reopened.write({ sessionId: 'new', turn: i + 1, summary: 'new turn' })));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => BigInt(id) > BigInt(first.turnId)));
  const lastInMs = (100n << 22n) | 4095n;
  assert.equal(nextTurnId(lastInMs, snowflakeEpoch + 99), 101n << 22n);
});

test('Task Summary persists independent UUID and cross-session Turn IDs, preserving source records', async t => {
  const { root, call, post } = await fixture(t);
  const a = { sessionId: 'first', turn: 2, summary: 'first original' };
  const b = { sessionId: 'second', turn: 5, summary: 'second original' };
  const aId = (await call('/tsp/write', a)).turnId;
  const bId = (await call('/tsp/write', b)).turnId;
  const aStored=(await call('/tsp/get',{turnId:aId})).records[0];
  const bStored=(await call('/tsp/get',{turnId:bId})).records[0];
  const sources = [aId, bId];
  const input = { summary: 'I completed the task.', summarized: sources, new: [] };
  const created = await call('/task/set', input);
  assert.equal(created.ok, true);
  const taskId: string = created.taskId;
  assert.match(taskId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const task = { taskId, ...input };
  const path = join(root, 'task-summary', taskId + '.json');
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), task);
  assert.deepEqual(await call('/task/get', { taskId, includeTSP: false }), task);
  // The pre-migration three-field JSON must retain its UUID, text and sources.
  await writeFile(path, JSON.stringify({ taskId, summary: input.summary, sources }));
  const reopened = await createFileSystem(root);
  assert.deepEqual(await createLegacyTaskService(reopened, await createLegacyTspService(reopened)).get({ taskId, includeTSP: false }), task);

  const revised = { ...task, summary: 'I revised the summary.' };
  assert.equal((await call('/task/set', revised)).taskId, taskId);
  const missingId = (BigInt(bId) + (1n << 22n)).toString();
  assert.equal((await post('/task/set', { ...task, summarized: [missingId] })).status, 422);
  assert.equal((await post('/task/set', { ...task, summarized: [aId, aId] })).status, 400);
  assert.equal((await post('/task/set', { ...task, summarized: [] })).status, 400);
  assert.equal((await post('/task/set', { ...task, status: 'done' })).status, 400);
  assert.equal((await post('/task/set', task, false)).status, 401);
  assert.equal((await post('/task/get', { taskId }, false)).status, 401);
  assert.equal((await post('/task/get', { taskId: '00000000-0000-4000-8000-000000000001' })).status, 404);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), revised);
  assert.deepEqual((await call('/tsp/get', { turnId: aId })).records, [aStored]);
  assert.deepEqual((await call('/tsp/get', { turnId: bId })).records, [bStored]);
  await writeFile(path, JSON.stringify({ ...revised, taskId: '00000000-0000-4000-8000-000000000001' }));
  assert.equal((await post('/task/get', { taskId })).status, 500);
});

test('The standard Task Summary prompt is available only through its fixed authenticated name', async t => {
  const { post, call } = await fixture(t);
  const result = await call('/prompt/get', { name: 'task_summary' });
  assert.equal(result.name, 'task_summary');
  assert.equal(result.prompt, await readFile(new URL('prompts/task_summary.md', packageRoot), 'utf8'));
  assert.ok(result.prompt.trim());
  assert.equal((await post('/prompt/get', { name: '../dist/runtime/connector.env' })).status, 400);
  assert.equal((await post('/prompt/get', { name: 'task_summary' }, false)).status, 401);
  assert.equal((await post('/task/write', {})).status, 404);
});

test('TSP metadata survives old writes and restart, supports filtered recovery, and never fabricates event time', async t => {
  const { root, call, post } = await fixture(t);
  const base = { sessionId: 'origin-a', turn: 1, summary: 'first' };
  const metadata = { source: 'chatgpt', timestamp: '2026-12-07T15:49:00+08:00' };
  const id = (await call('/tsp/write', { ...base, ...metadata })).turnId;
  const expected=(await call('/tsp/get',{turnId:id})).records[0];
  assert.deepEqual(expected,{...base,...metadata,timestamp:'2026-12-07T07:49:00.000Z',turnId:id,createdAt:expected.createdAt,updatedAt:expected.createdAt});
  assert.deepEqual((await call('/tsp/get', { turnId: id })).records, [expected]);
  const revised = { ...base, summary: 'revised' };
  assert.equal((await call('/tsp/write', revised)).turnId, id);
  const changed=(await call('/tsp/get',{turnId:id})).records[0];
  assert.deepEqual(changed,{...expected,...revised,updatedAt:changed.updatedAt});
  assert.ok(changed.updatedAt>=expected.updatedAt);
  assert.equal((await post('/tsp/write', { ...base, source: 'dsh' })).status, 409);
  assert.equal((await post('/tsp/write', { ...base, timestamp: '2026-12-07T15:49:00' })).status, 400);
  const second = { sessionId: 'origin-b', turn: 1, summary: 'second', source: 'dsh', timestamp: '2026-12-08T00:00:00Z' };
  const secondId = (await call('/tsp/write', second)).turnId;
  const unknown = { sessionId: 'origin-c', turn: 1, summary: 'unknown', source:'chatgpt' };
  const unknownId = (await call('/tsp/write', unknown)).turnId;
  await call('/tsp/write', { sessionId: 'outside', turn: 1, summary: 'unrelated', source: 'outside' });
  const page = await call('/tsp/get', { source: 'chatgpt', limit: 1 });
  assert.equal(page.records[0].turnId, unknownId);
  assert.equal(page.records[0].timestamp, null);
  assert.equal(page.nextBeforeTurnId, unknownId);
  const live=page.records[0];
  assert.equal(eventTime(live),live.createdAt);
  assert.deepEqual((await call('/tsp/get',{source:'chatgpt',from:live.createdAt,to:new Date(Date.parse(live.createdAt)+1).toISOString()})).records.map((r:{turnId:string})=>r.turnId),[unknownId]);
  assert.equal((await post('/tsp/write',{...base,createdAt:live.createdAt})).status,400);
  const older = await call('/tsp/get', { source: 'chatgpt', beforeTurnId: page.nextBeforeTurnId, limit: 2 });
  assert.deepEqual(older.records.map((r: { turnId: string }) => r.turnId), [id]);
  assert.equal(older.nextBeforeTurnId, null);
  const timeQuery = { from: '2026-12-07T07:49:00Z', to: '2026-12-08T00:00:00Z' };
  assert.deepEqual((await call('/tsp/get', timeQuery)).records, [changed]);
  assert.deepEqual((await call('/tsp/get', { source: 'dsh' })).records.map((r: { turnId: string }) => r.turnId), [secondId]);
  assert.equal((await post('/tsp/get', { from: '2026-12-08T00:00:00Z', to: '2026-12-07T00:00:00Z' })).status, 400);
  assert.equal((await post('/tsp/get', { limit: 1 })).status, 400);
  const reopened = await createLegacyTspService(await createFileSystem(root));
  assert.deepEqual((await reopened.get(timeQuery)).records, [changed]);
  const backfilled = { ...unknown, source: 'chatgpt', timestamp: '2026-12-09T00:00:00Z' };
  assert.equal(await reopened.write(backfilled), unknownId);
  assert.equal(eventTime((await reopened.get({turnId:unknownId})).records[0]),'2026-12-09T00:00:00.000Z');
  await reopened.write({...unknown,timestamp:null});
  const cleared=(await reopened.get({turnId:unknownId})).records[0];
  assert.equal(cleared.createdAt,live.createdAt);
  assert.equal(cleared.timestamp,null);
  assert.equal(eventTime(cleared),live.createdAt);
  assert.deepEqual((await reopened.get({ source: 'chatgpt' })).records.map(r => r.turnId), [id, unknownId]);
});

// LAN is intentionally HTTP on a trusted private network. Its launch credential
// and signed cookie must not grant access at the public or loopback origins.
test('LAN dashboard accepts only its configured origin and separate launch credential', async () => {
  const credentials = createAdminCredentials();
  const lanOrigin = 'http://192.168.1.12:3183';
  const publicOrigin = 'https://memory.example.com';
  const admin = await createAdminApp(3183,{...credentials,lanOrigin,publicOrigin});
  const request = (origin:string,path:string,headers:Record<string,string>={}) =>
    admin.request(origin+path,{headers:{Host:new URL(origin).host,...headers}});
  assert.equal((await request(lanOrigin,'/')).status,401);
  assert.equal((await request(lanOrigin,'/?token='+credentials.token)).status,401);
  const login = await request(lanOrigin,'/?token='+credentials.lanToken);
  assert.equal(login.status,303);
  const Cookie = login.headers.get('Set-Cookie')!.split(';')[0];
  assert.equal((await request(lanOrigin,'/',{Cookie})).status,200);
  assert.equal((await request('http://127.0.0.1:3183','/',{Cookie})).status,401);
  assert.equal((await request(publicOrigin,'/?token='+credentials.lanToken,{'X-Forwarded-Proto':'https'})).status,401);
  assert.equal((await request('http://192.168.1.13:3183','/?token='+credentials.lanToken)).status,403);
});
