import axios from 'axios';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { readRuntimeConfig, secret } from './config.ts';
import { createClient } from './client.ts';
import { packageRoot } from './runtime/paths.ts';

function remoteOrigin(args: string[]): string | undefined {
  if (!args.length) return;
  assert(args.length === 2 && args[0] === '--remote', 'Usage: pnpm run check [--remote HTTPS_ORIGIN]');
  const url = new URL(args[1]);
  assert(url.protocol === 'https:' && !url.username && !url.password &&
    url.pathname === '/' && !url.search && !url.hash, 'Expected an HTTPS origin.');
  return url.origin;
}

async function check(remote?: string) {
  const config = readRuntimeConfig();
  const origin = remote ?? 'http://' + '127.0.0.1' + ':' + config.port;
  const useAccess = !!remote && (process.env.CF_ACCESS_CLIENT_ID !== undefined || process.env.CF_ACCESS_CLIENT_SECRET !== undefined);
  const cloudflare: Record<string, string> = useAccess ? {
    'CF-Access-Client-Id': secret('CF_ACCESS_CLIENT_ID'),
    'CF-Access-Client-Secret': secret('CF_ACCESS_CLIENT_SECRET'),
  } : {};
  const auth = { Authorization: 'Bearer ' + config.key };
  const denied = (status: number) => assert([401, 403, 302, 303, 307, 308].includes(status), 'Expected auth rejection; got ' + status);
  denied((await createClient(origin).get('/health')).status);
  if (useAccess) {
    denied((await createClient(origin, cloudflare).get('/health')).status);
    denied((await createClient(origin, auth).get('/health')).status);
  }
  const client = createClient(origin, { ...cloudflare, ...auth });
  const health = await client.get('/health');
  assert(health.status === 200 && health.data.ok === true, 'Authenticated health check failed.');
  console.log('PASS: authentication');

  async function call(endpoint: string, args: object) {
    const response = await client.post(endpoint, args);
    assert.equal(response.status, 200, endpoint + ' HTTP ' + response.status);
    return response.data;
  }
  const sessionId = 'check-' + randomUUID();
  const metadata = { source: 'acceptance', project: sessionId, timestamp: '2026-12-07T07:49:00.000Z' };
  const record = { sessionId, turn: 7, summary: '我验证了 TSP 读写。', ...metadata };
  const turnId = (await call('/tsp/write', record)).turnId;
  const stored = (await call('/tsp/get', { turnId })).records[0];
  assert.deepEqual(stored,{...record,turnId,createdAt:stored.createdAt,updatedAt:stored.createdAt});
  assert.ok(Number.isFinite(Date.parse(stored.createdAt)));
  assert.deepEqual((await call('/tsp/get', { sessionId, turn: 7 })).records, [stored]);
  assert.deepEqual((await call('/tsp/get', { turnId })).records, [stored]);
  const next = { ...record, turn: 10, summary: '我记录了下一轮。' };
  const nextId = (await call('/tsp/write', next)).turnId;
  const nextStored = (await call('/tsp/get', {turnId:nextId})).records[0];
  assert.deepEqual(nextStored,{...next,turnId:nextId,createdAt:nextStored.createdAt,updatedAt:nextStored.createdAt});
  const revised = { sessionId, turn: 7, summary: '我修订了第七轮。' };
  assert.equal((await call('/tsp/write', revised)).turnId, turnId);
  const revisedStored = (await call('/tsp/get',{turnId})).records[0];
  assert.deepEqual(revisedStored,{...revised,...metadata,turnId,createdAt:stored.createdAt,updatedAt:revisedStored.updatedAt});
  assert.ok(revisedStored.updatedAt >= stored.updatedAt);
  assert.deepEqual(await call('/tsp/get', { sessionId }), { records: [revisedStored, nextStored], nextBeforeTurn: null });
  assert.deepEqual(await call('/tsp/get', { sessionId, limit: 1 }), { records: [nextStored], nextBeforeTurn: 10 });
  assert.equal((await client.post('/tsp/get', { sessionId, turn: 8 })).status, 404);
  assert.equal((await client.post('/tsp/write', { ...record, source: 'conflicting-source' })).status, 409);
  assert.equal((await client.post('/files/read', { path: '.' })).status, 404);
  const filtered = await call('/tsp/get', { project: sessionId, source: 'acceptance', from: metadata.timestamp, limit: 1 });
  assert.deepEqual(filtered, { records: [nextStored], nextBeforeTurn: null, nextBeforeTurnId: nextStored.turnId });
  assert.deepEqual((await call('/tsp/get', { project: sessionId, beforeTurnId: filtered.nextBeforeTurnId })).records, [revisedStored]);
  console.log('PASS: TSP API round-trip, stable IDs, metadata preservation and filtered pagination: ' + sessionId);
  const prompt = await call('/prompt/get', { name: 'task_summary' });
  assert.deepEqual(prompt, {
    name: 'task_summary',
    prompt: await readFile(new URL('prompts/task_summary.md', packageRoot), 'utf8'),
  });
  denied((await createClient(origin, cloudflare).post('/prompt/get', { name: 'task_summary' })).status);
  console.log('PASS: standard Task Summary prompt');
  const input = { summary: '我验证了 Task Summary。', summarized: [turnId, nextStored.turnId], new: [] };
  const { taskId } = await call('/task/set', input);
  const task = { ...input, taskId };
  assert.deepEqual(await call('/task/get', { taskId, includeTSP: false }), task);
  let missing = 4194304n;
  while ((await client.post('/tsp/get', { turnId: missing.toString() })).status === 200) missing += 4194304n;
  assert.equal((await client.post('/tsp/get', { turnId: missing.toString() })).status, 404);
  assert.equal((await client.post('/task/set', { summary: 'invalid source', summarized: [missing.toString()], new: [] })).status, 422);
  const revisedTask = { ...task, summary: '我修订了任务摘要。' };
  assert.equal((await call('/task/set', revisedTask)).taskId, taskId);
  assert.deepEqual(await call('/task/get', { taskId, includeTSP: false }), revisedTask);
  assert.deepEqual((await call('/tsp/get', { turnId })).records, [revisedStored]);
  denied((await createClient(origin, cloudflare).post('/task/get', { taskId })).status);
  console.log('PASS: Task Summary API round-trip and independent replacement: ' + taskId);
}

try {
  await check(remoteOrigin(process.argv.slice(2)));
} catch (error) {
  // Axios errors contain request headers; never dump the error object.
  if (axios.isAxiosError(error)) console.error('HTTP request failed:', error.code ?? 'network error');
  else console.error(error instanceof Error ? error.message : 'Acceptance check failed.');
  process.exitCode = 1;
}
