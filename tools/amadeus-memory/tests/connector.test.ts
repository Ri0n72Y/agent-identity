import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, link, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileSystem } from '../src/filesystem/local.ts';
import { createApp } from '../src/app.ts';

const key = 'test-key-'.repeat(4);

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'connector-'));
  const root = join(dir, 'workspace');
  await mkdir(root);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fs = await createFileSystem(root);
  const app = createApp(fs, key);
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

test('HTTP operations change real files; search and edit use actual content', async t => {
  const { root, post, call } = await fixture(t);
  const path = 'nested/notes.md';
  await call('/directories/create', { path: 'nested' });
  await call('/files/write', { path, content: '你好\nhello' });
  await call('/files/append', { path, content: '\nworld' });
  const edits = [{ oldText: 'hello', newText: 'updated' }];
  const dry = await call('/files/edit', { path, edits, dryRun: true });
  assert.equal(dry.applied, false);
  assert.equal(await readFile(join(root, path), 'utf8'), '你好\nhello\nworld');
  await call('/files/edit', { path, edits });
  assert.equal((await call('/files/read', { path })).content, '你好\nupdated\nworld');
  assert.deepEqual((await call('/files/list', { path: 'nested' })).entries, [{ name: 'notes.md', type: 'file' }]);
  assert.deepEqual((await call('/files/search', { path: '.', query: 'updated' })).matches, [{ path, kind: 'content', line: 2 }]);
  await writeFile(join(root, path), 'changed locally', 'utf8');
  assert.equal((await call('/files/read', { path })).content, 'changed locally');
  assert.equal((await post('/files/edit', { path, edits })).status, 409);
  assert.equal(await readFile(join(root, path), 'utf8'), 'changed locally');
});

test('auth, traversal, Windows aliases, links, metadata and size limits', async t => {
  const { dir, root, post, call } = await fixture(t);
  const outside = join(dir, 'outside.txt');
  await writeFile(outside, 'outside');
  await mkdir(join(root, '.git'));
  await writeFile(join(root, '.git', 'config'), 'private');
  await mkdir(join(dir, 'other'));
  await writeFile(join(dir, 'other', 'note.md'), 'outside');
  await symlink(join(dir, 'other'), join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await link(outside, join(root, 'hardlink'));
  assert.equal((await post('/files/write', { path: 'unauth.md', content: 'no' }, false)).status, 401);
  for (const path of ['../outside.txt', outside, 'C:/Windows/test', 'CON.txt', 'note.md:stream', 'x\\..\\a', '.git/config', 'linked/note.md', 'hardlink']) {
    assert.equal((await post('/files/read', { path })).status, 403, path);
    assert.equal((await post('/files/write', { path, content: 'no' })).status, 403, path);
  }
  assert.equal(await readFile(outside, 'utf8'), 'outside');
  assert.equal(await readFile(join(dir, 'other', 'note.md'), 'utf8'), 'outside');
  assert.deepEqual((await call('/files/list', { path: '.' })).entries, []);
  assert.equal((await post('/files/write', { path: 'large.txt', content: '字'.repeat(400000) })).status, 413);
  assert.equal((await post('/files/read', { path: '' })).status, 400);
});

test('concurrent append calls preserve each update and ambiguous edit is rejected', async t => {
  const { fs, root } = await fixture(t);
  await fs.write('note.md', '');
  await Promise.all(['a\n', 'b\n', 'c\n'].map(content => fs.append('note.md', content)));
  assert.equal(await readFile(join(root, 'note.md'), 'utf8'), 'a\nb\nc\n');
  await fs.write('note.md', 'same same');
  await assert.rejects(fs.edit('note.md', [{ oldText: 'same', newText: 'other' }]));
  assert.equal(await fs.read('note.md'), 'same same');
});
