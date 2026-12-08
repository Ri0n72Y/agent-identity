import { lstat, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import type { Stats } from 'node:fs';
import { FileError } from './types.ts';

const blocked = new Set(['.git', '.env', '.ssh', '.npmrc', '.gitconfig', '.git-credentials']);

export function safeName(name: string): boolean {
  const lower = name.toLowerCase();
  return !!name && name !== '.' && name !== '..' &&
    !/[\x00-\x1f<>:"/\\|?*]/u.test(name) && !/[. ]$/u.test(name) &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(?:\.|$)/iu.test(name) &&
    !blocked.has(lower) && !lower.startsWith('.env.') && !lower.startsWith('.connector-tmp-');
}

export function pathParts(path: string): string[] {
  if (path === '.') return [];
  const parts = path.split('/');
  if (path.length > 1024 || parts.length > 64 || !parts.every(safeName)) {
    throw new FileError(403, 'Path is not allowed. Use relative paths separated by /.');
  }
  return parts;
}

export async function statIfPresent(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
}

export function allowedStat(stat: Stats): boolean {
  return !stat.isSymbolicLink() && (stat.isDirectory() || (stat.isFile() && stat.nlink === 1));
}

export function sameObject(a: Stats, b: Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

export async function createPathGuard(configuredRoot: string) {
  if (!isAbsolute(configuredRoot)) throw new Error('FS_ROOT must be absolute.');
  const root = resolve(configuredRoot);
  if (root === parse(root).root) throw new Error('Refusing to serve a filesystem volume root.');
  // Reject existing links/junctions in the root and its ancestors at startup.
  for (let current = root;; current = dirname(current)) {
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('FS_ROOT has a linked or non-directory ancestor.');
    if (dirname(current) === current) break;
  }
  const canonical = await realpath(root);
  const rootStat = await lstat(canonical);

  async function locate(path: string, missingLeaf = false) {
    const parts = pathParts(path);
    const currentRoot = await lstat(canonical);
    if (!currentRoot.isDirectory() || currentRoot.isSymbolicLink() || !sameObject(currentRoot, rootStat)) {
      throw new FileError(403, 'Workspace root changed.');
    }
    let current = canonical;
    let stat: Stats | undefined = currentRoot;
    for (let i = 0; i < parts.length; i++) {
      current = join(current, parts[i]);
      stat = await statIfPresent(current);
      if (!stat) {
        if (missingLeaf && i === parts.length - 1) break;
        throw new FileError(404, 'Path does not exist.');
      }
      if (!allowedStat(stat)) throw new FileError(403, 'Links and special files are not allowed.');
      if (i < parts.length - 1 && !stat.isDirectory()) throw new FileError(409, 'Parent is not a directory.');
    }
    // Canonical containment is a second check, not a race-free OS sandbox.
    const resolved = await realpath(stat ? current : dirname(current));
    const rel = relative(canonical, resolved);
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) ||
        (rel && !rel.split(sep).every(safeName))) {
      throw new FileError(403, 'Path is outside the workspace or restricted.');
    }
    return { absolute: current, stat };
  }
  return { locate };
}
