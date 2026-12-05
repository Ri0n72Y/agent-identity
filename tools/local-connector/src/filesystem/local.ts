import { constants } from 'node:fs';
import type { Stats } from 'node:fs';
import { mkdir, open, opendir, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { allowedStat, createPathGuard, pathParts, safeName, sameObject, statIfPresent } from './path.ts';
import { FileError } from './types.ts';
import type { Edit, FileEntry, FileSystemService, SearchMatch } from './types.ts';

const MAX_TEXT = 1024 * 1024;
const MAX_ENTRIES = 1000;
const MAX_SCAN = 2000;
const MAX_SEARCH_BYTES = 8 * MAX_TEXT;

function requireFile(stat: Stats | undefined): Stats {
  if (!stat) throw new FileError(404, 'File does not exist.');
  if (!stat.isFile()) throw new FileError(409, 'Path is not a file.');
  return stat;
}

function checkSize(content: string): void {
  if (Buffer.byteLength(content, 'utf8') > MAX_TEXT) throw new FileError(413, 'Text exceeds 1 MiB.');
}

function unchanged(a: Stats | undefined, b: Stats | undefined): boolean {
  return !a && !b || !!a && !!b && sameObject(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

// Pure text transformation; reject ambiguous or absent replacements.
export function applyEdits(content: string, edits: Edit[]): string {
  let next = content;
  for (const { oldText, newText } of edits) {
    const index = oldText ? next.indexOf(oldText) : -1;
    if (index < 0 || next.indexOf(oldText, index + 1) >= 0) {
      throw new FileError(409, 'Each oldText must match exactly once.');
    }
    next = next.slice(0, index) + newText + next.slice(index + oldText.length);
    checkSize(next);
  }
  return next;
}

async function readBounded(absolute: string, expected: Stats): Promise<string> {
  if (expected.size > MAX_TEXT) throw new FileError(413, 'File exceeds 1 MiB.');
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0));
  const handle = await open(absolute, flags);
  try {
    const actual = await handle.stat();
    if (!actual.isFile() || actual.nlink !== 1 || !sameObject(expected, actual)) {
      throw new FileError(403, 'File changed or is not a regular unlinked file.');
    }
    const buffer = Buffer.alloc(MAX_TEXT + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > MAX_TEXT) throw new FileError(413, 'File exceeds 1 MiB.');
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, offset));
    } catch {
      throw new FileError(422, 'File is not valid UTF-8 text.');
    }
  } finally {
    await handle.close();
  }
}

export async function createFileSystem(root: string): Promise<FileSystemService> {
  const { locate } = await createPathGuard(root);
  // Serialize in-process mutations; does not lock other local editors/processes.
  let pending = Promise.resolve();
  function mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation);
    pending = result.then(() => undefined, () => undefined);
    return result;
  }

  async function read(path: string): Promise<string> {
    const entry = await locate(path);
    return readBounded(entry.absolute, requireFile(entry.stat));
  }

  async function replace(path: string, content: string, entry: Awaited<ReturnType<typeof locate>>): Promise<void> {
    checkSize(content);
    if (entry.stat) requireFile(entry.stat);
    const temp = join(dirname(entry.absolute), '.connector-tmp-' + randomUUID());
    let created = false;
    try {
      // Same-directory replacement avoids partially visible writes.
      const handle = await open(temp, 'wx', entry.stat ? entry.stat.mode & 0o777 : 0o600);
      created = true;
      try {
        await handle.writeFile(content, 'utf8');
      } finally {
        await handle.close();
      }
      const current = await locate(path, true);
      if (!unchanged(entry.stat, current.stat)) throw new FileError(409, 'File changed during write.');
      await rename(temp, entry.absolute);
      created = false;
    } finally {
      if (created) await rm(temp, { force: true });
    }
  }

  async function list(path: string): Promise<{ entries: FileEntry[]; truncated: boolean }> {
    const entry = await locate(path);
    if (!entry.stat?.isDirectory()) throw new FileError(409, 'Path is not a directory.');
    const entries: FileEntry[] = [];
    let scanned = 0;
    let truncated = false;
    for await (const child of await opendir(entry.absolute)) {
      if (++scanned > MAX_ENTRIES) { truncated = true; break; }
      if (!safeName(child.name)) continue;
      const stat = await statIfPresent(join(entry.absolute, child.name));
      if (!stat || !allowedStat(stat)) continue;
      entries.push({ name: child.name, type: stat.isDirectory() ? 'directory' : 'file' });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    return { entries, truncated };
  }

  async function search(path: string, query: string) {
    if (!query || query.length > 256) throw new FileError(400, 'Invalid search query.');
    const needle = query.toLowerCase();
    const queue = [path];
    const matches: SearchMatch[] = [];
    let scanned = 0;
    let bytes = 0;
    let truncated = false;
    while (queue.length) {
      const dir = queue.pop()!;
      const result = await list(dir);
      truncated ||= result.truncated;
      for (const child of result.entries) {
        if (++scanned > MAX_SCAN || matches.length >= 100) return { matches, truncated: true };
        const file = dir === '.' ? child.name : dir + '/' + child.name;
        if (child.type === 'directory') {
          queue.push(file);
          continue;
        }
        if (child.name.toLowerCase().includes(needle)) {
          matches.push({ path: file, kind: 'name' });
          continue;
        }
        const entry = await locate(file);
        const stat = requireFile(entry.stat);
        if (stat.size > MAX_TEXT || bytes + stat.size > MAX_SEARCH_BYTES) {
          truncated = true;
          continue;
        }
        // Limit content scanning; files may still change during an individual read.
        try {
          const content = await readBounded(entry.absolute, stat);
          bytes += Buffer.byteLength(content, 'utf8');
          const line = content.split('\n').findIndex(text => text.toLowerCase().includes(needle));
          if (line >= 0) matches.push({ path: file, kind: 'content', line: line + 1 });
        } catch (error) {
          bytes += stat.size;
          if (error instanceof FileError && (error.status === 413 || error.status === 422)) {
            truncated = true;
            continue;
          }
          throw error;
        }
      }
    }
    return { matches, truncated };
  }

  return {
    read,
    write: (path, content) => mutate(async () => replace(path, content, await locate(path, true))),
    append: (path, content) => mutate(async () => {
      const entry = await locate(path, true);
      const original = entry.stat ? await readBounded(entry.absolute, requireFile(entry.stat)) : '';
      await replace(path, original + content, entry);
    }),
    edit: (path, edits, dryRun = false) => mutate(async () => {
      const entry = await locate(path);
      const content = applyEdits(await readBounded(entry.absolute, requireFile(entry.stat)), edits);
      if (!dryRun) await replace(path, content, entry);
      return { applied: !dryRun, content };
    }),
    list,
    search,
    mkdir: path => mutate(async () => {
      await locate('.');
      let partial = '';
      for (const part of pathParts(path)) {
        partial = partial ? partial + '/' + part : part;
        const entry = await locate(partial, true);
        if (!entry.stat) await mkdir(entry.absolute);
        if (!(await locate(partial)).stat?.isDirectory()) throw new FileError(409, 'Path is not a directory.');
      }
    }),
    info: async path => {
      const { stat } = await locate(path);
      if (!stat) throw new FileError(404, 'Path does not exist.');
      return { type: stat.isDirectory() ? 'directory' : 'file', size: stat.size, modifiedAt: stat.mtime.toISOString() };
    },
  };
}
