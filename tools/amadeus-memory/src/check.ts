import axios from 'axios';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { readConfig, secret } from './config.ts';
import { createClient } from './client.ts';

function remoteOrigin(args: string[]): string | undefined {
  if (!args.length) return;
  assert(args.length === 2 && args[0] === '--remote', 'Usage: pnpm run check [--remote HTTPS_ORIGIN]');
  const url = new URL(args[1]);
  assert(url.protocol === 'https:' && !url.username && !url.password &&
    url.pathname === '/' && !url.search && !url.hash, 'Expected an HTTPS origin.');
  return url.origin;
}

async function check(remote?: string) {
  const config = readConfig();
  const origin = remote ?? 'http://' + config.host + ':' + config.port;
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
  const folder = 'check-' + randomUUID();
  const path = folder + '/note.md';
  const absolute = join(config.root, folder, 'note.md');
  const first = 'probe-' + randomUUID();
  await call('/directories/create', { path: folder });
  await call('/files/write', { path, content: first });
  assert.equal(await readFile(absolute, 'utf8'), first);
  assert.equal((await call('/files/read', { path })).content, first);
  await call('/files/append', { path, content: '\nappend' });
  assert.equal(await readFile(absolute, 'utf8'), first + '\nappend');
  await call('/files/edit', { path, edits: [{ oldText: first, newText: 'updated' }] });
  assert.equal(await readFile(absolute, 'utf8'), 'updated\nappend');
  assert((await call('/files/list', { path: folder })).entries.some((entry: {name: string}) => entry.name === 'note.md'));
  assert((await call('/files/search', { path: folder, query: 'updated' })).matches.some((match: {path: string}) => match.path === path));
  assert.equal((await call('/files/info', { path })).type, 'file');
  await writeFile(absolute, first + ' local', 'utf8');
  assert.equal((await call('/files/read', { path })).content, first + ' local');
  console.log('PASS: actual disk round-trip, append, edit, search and local change: ' + path);
  for (const invalid of ['../outside-probe.txt', absolute, '.git/config', 'note.md:stream']) {
    assert.equal((await client.post('/files/read', { path: invalid })).status, 403);
    assert.equal((await client.post('/files/write', { path: invalid, content: 'must-not-write' })).status, 403);
  }
  console.log('PASS: restricted path rejection');
}

try {
  await check(remoteOrigin(process.argv.slice(2)));
} catch (error) {
  // Axios errors contain request headers; never dump the error object.
  if (axios.isAxiosError(error)) console.error('HTTP request failed:', error.code ?? 'network error');
  else console.error(error instanceof Error ? error.message : 'Acceptance check failed.');
  process.exitCode = 1;
}
