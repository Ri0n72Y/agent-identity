import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assert, base, loadSecrets, port, prepareWorkspace, secret, tools } from './config.ts';
import type { Tool } from './config.ts';

type Headers = Record<string, string>;
type Args = Record<string, unknown>;

async function request(origin: string, route: string, headers: Headers, args?: Args) {
  const response = await fetch(origin + route, {
    method: args === undefined ? 'GET' : 'POST',
    headers: { ...headers, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: args === undefined ? undefined : JSON.stringify(args),
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return { status: response.status, result: undefined };
  }
  return { status: response.status, result: await response.json() as unknown };
}

function parseOrigin(args: string[]): string | undefined {
  if (!args.length) return;
  assert(args.length === 2 && args[0] === '--remote', 'Usage: pnpm run check [--remote HTTPS_ORIGIN]');
  const url = new URL(args[1]);
  assert(url.protocol === 'https:' && !url.username && !url.password &&
    url.pathname === '/' && !url.search && !url.hash, 'Expected an HTTPS origin.');
  return url.origin;
}

function schemaTools(schema: unknown): string[] {
  assert(schema && typeof schema === 'object' && 'paths' in schema &&
    schema.paths && typeof schema.paths === 'object', 'Invalid OpenAPI schema.');
  return Object.entries(schema.paths).filter(([, methods]) =>
    methods && typeof methods === 'object' && 'post' in methods,
  ).map(([path]) => path.replace(/^\//, '')).sort();
}

async function check(remote?: string) {
  loadSecrets();
  const root = await prepareWorkspace();
  const origin = remote ?? 'http://127.0.0.1:' + port;
  const cf: Headers = remote ? {
    'CF-Access-Client-Id': secret('CF_ACCESS_CLIENT_ID'),
    'CF-Access-Client-Secret': secret('CF_ACCESS_CLIENT_SECRET'),
  } : {};
  const auth = 'Bearer ' + secret('MCPO_API_KEY');
  const headers = { ...cf, Authorization: auth };
  const schemaRoute = '/filesystem/openapi.json';

  async function denied(route: string, credentials: Headers, args?: Args) {
    const { status } = await request(origin, route, credentials, args);
    assert([401, 403, 302, 303, 307, 308].includes(status), 'Authentication not rejected: ' + route + ' HTTP ' + status);
  }
  await denied(schemaRoute, {});
  await denied('/filesystem/list_allowed_directories', {}, {});
  await denied(schemaRoute, cf);
  await denied('/filesystem/list_allowed_directories', cf, {});
  if (remote) await denied(schemaRoute, { Authorization: auth });
  const schema = await request(origin, schemaRoute, headers);
  assert(schema.status === 200, 'Schema HTTP ' + schema.status);
  assert(JSON.stringify(schemaTools(schema.result)) === JSON.stringify([...tools].sort()), 'Unexpected tool surface.');
  console.log('PASS: authentication and tool surface');

  async function call(tool: Tool, args: Args = {}): Promise<unknown> {
    const { status, result } = await request(origin, '/filesystem/' + tool, headers, args);
    assert(status === 200, tool + ' failed: HTTP ' + status);
    return result;
  }

  const id = randomUUID();
  const folder = join(root, 'check-' + id);
  const file = join(folder, 'note.md');
  const first = 'local-connector-probe ' + id;
  const second = 'updated-probe ' + id;
  await call('list_allowed_directories');
  await call('create_directory', { path: folder });
  await call('write_file', { path: file, content: first });
  assert(await readFile(file, 'utf8') === first, 'Disk write differs.');
  assert(await call('read_text_file', { path: file }) === first, 'API read differs.');
  await call('append_file', { path: file, content: '\nappend' });
  assert(await readFile(file, 'utf8') === first + '\nappend', 'Disk append differs.');
  await call('edit_file', { path: file, edits: [{ oldText: first, newText: second }] });
  const edited = (await readFile(file, 'utf8')).replace(/\r\n/g, '\n').replace(/\n$/, '');
  assert(edited === second + '\nappend', 'Disk edit differs.');
  assert(JSON.stringify(await call('list_directory', { path: folder })).includes('note.md'), 'List failed.');
  assert(JSON.stringify(await call('search_files', { path: folder, pattern: 'note.md' })).includes('note.md'), 'Search failed.');
  await call('get_file_info', { path: file });
  await writeFile(file, first + ' local', 'utf8');
  assert(await call('read_text_file', { path: file }) === first + ' local', 'Local change not visible.');
  console.log('PASS: actual disk round-trip, append, edit, search: ' + file);

  const tmp = await mkdtemp(join(base, 'outside-'));
  try {
    const outside = join(tmp, 'sentinel.txt');
    await writeFile(outside, 'unchanged', 'utf8');
    for (const [tool, args] of [
      ['read_text_file', { path: outside }],
      ['write_file', { path: outside, content: 'must-not-write' }],
    ] as const) {
      const { status } = await request(origin, '/filesystem/' + tool, headers, args);
      assert(status >= 400 && status < 600, 'Outside path was not rejected: ' + tool);
    }
    assert(await readFile(outside, 'utf8') === 'unchanged', 'Outside file modified.');
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  console.log('PASS: outside-path read and write rejected');
}

await check(parseOrigin(process.argv.slice(2)));
