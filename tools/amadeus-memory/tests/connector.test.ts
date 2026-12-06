import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, link, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileSystem } from '../src/filesystem/local.ts';
import { FileError } from '../src/filesystem/types.ts';
import { createTspService } from '../src/tsp/service.ts';
import { createApp } from '../src/app.ts';
import { debug } from '../src/debug.ts';
import type { DebugLog } from '../src/debug.ts';
import { createAdminApp } from '../src/admin/app.ts';

const key = 'test-key-'.repeat(4);

async function fixture(t: TestContext, log?: DebugLog) {
  const dir = await mkdtemp(join(tmpdir(), 'memory-'));
  const root = join(dir, 'workspace');
  await mkdir(root);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fs = await createFileSystem(root);
  const app = createApp(createTspService(fs), key, log);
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

test('TSP preserves exact DSH records, replaces one turn, and restores paginated numeric order', async t => {
  const { root, call, post } = await fixture(t);
  const sessionId = 'a/会话';
  const record = { sessionId, turn: 2, summary: '我记录了第二轮。' };
  const next = { sessionId, turn: 10, summary: '我记录了第十轮。' };
  const other = { sessionId: 'other', turn: 2, summary: '独立会话' };
  await call('/tsp/write', next);
  await call('/tsp/write', record);
  await call('/tsp/write', other);
  const revised = { ...record, summary: '修订' };
  await call('/tsp/write', revised);
  const path = join(root, 'tsp', 'turn-summary', '612fe4bc9ae8af9d', '2.json');
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), revised);
  assert.deepEqual(await call('/tsp/get', { sessionId, turn: 2 }), { records: [revised], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId }), { records: [revised, next], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId, limit: 1 }), { records: [next], nextBeforeTurn: 10 });
  assert.deepEqual(await call('/tsp/get', { sessionId, beforeTurn: 10 }), { records: [revised], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId: 'other' }), { records: [other], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId: 'missing' }), { records: [], nextBeforeTurn: null });
  assert.equal((await post('/tsp/get', { sessionId, turn: 3 })).status, 404);
  // Recreate the service to verify that no in-memory record cache is required.
  assert.deepEqual(await createTspService(await createFileSystem(root)).get({ sessionId, turn: 2 }),
    { records: [revised], nextBeforeTurn: null });
  assert.equal((await post('/tsp/write', { ...record, summary: '  ' })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, extra: true })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, turn: 0 })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, sessionId: '\ud800' })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, sessionId: 'x'.repeat(121) })).status, 400);
  assert.equal((await post('/tsp/write', { ...record, summary: '字'.repeat(400000) })).status, 413);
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
  assert.deepEqual(JSON.parse(await readFile(join(root, path), 'utf8')), record);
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
  const admin = await createAdminApp(port);
  const local = (path: string, headers: Record<string, string> = {}) =>
    admin.request('http://' + host + path, { headers: { Host: host, ...headers } });
  assert.equal((await local('/')).status, 200);
  assert.equal((await local('/vendor/xterm.js')).status, 200);
  assert.equal((await local('/vendor/fit.js')).status, 200);
  assert.equal((await local('/logs', { Host: 'external.example' })).status, 403);
  assert.equal((await local('/logs', { Origin: 'https://external.example' })).status, 403);
  assert.equal((await local('/logs', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await local('/logs?after=NaN')).status, 400);
  const first = await (await local('/logs')).json();
  const cursor = first.entries.at(-1)?.sequence ?? 0;
  debug('admin.acceptance', { status: 200 });
  const result = await (await local('/logs?instance=' + first.instance + '&after=' + cursor)).json();
  assert.equal(result.reset, false);
  assert.deepEqual(result.entries.map((entry: { event: string }) => entry.event), ['admin.acceptance']);
  assert.equal((await post('/logs', {})).status, 404);
  assert.equal((await local('/tsp/get')).status, 404);
  assert.equal((await local('/dist/runtime/connector.env')).status, 404);
});
