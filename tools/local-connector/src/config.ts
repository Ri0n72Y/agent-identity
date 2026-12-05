import { lstat, mkdir, readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const base = resolve(process.env.LOCALAPPDATA ?? join(homedir(), '.local', 'share'), 'Amadeus', 'LocalConnector');
export const workspace = join(base, 'probe');
export const runtime = join(base, 'runtime');
export const envFile = join(runtime, 'connector.env');
export const port = 8000;
export const mcpoVersion = '0.0.22';
export const filesystemVersion = '2.4.2';
export const tools = [
  'list_allowed_directories', 'list_directory', 'read_text_file', 'write_file',
  'append_file', 'edit_file', 'create_directory', 'search_files', 'get_file_info',
] as const;
export type Tool = typeof tools[number];

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function loadSecrets(): void {
  process.loadEnvFile(envFile);
}

export function secret(name: string): string {
  const value = process.env[name];
  assert(value && value === value.trim(), 'Missing or invalid secret: ' + name);
  if (name === 'MCPO_API_KEY') assert(value.length >= 32, 'Use a random API key of at least 32 characters.');
  return value;
}

async function inspect(path: string): Promise<void> {
  const info = await lstat(path);
  assert(!info.isSymbolicLink(), 'Linked path is forbidden: ' + path);
  if (info.isDirectory()) {
    for (const name of await readdir(path)) {
      assert(name.toLowerCase() !== '.git', 'Git metadata is not allowed in the probe.');
      await inspect(join(path, name));
    }
  } else {
    assert(info.isFile() && info.nlink === 1, 'Non-regular or hard-linked file: ' + path);
  }
}

export async function prepareWorkspace(): Promise<string> {
  await mkdir(workspace, { recursive: true });
  // Preflight only, not an OS sandbox or race-free isolation.
  for (let path = workspace;; path = dirname(path)) {
    assert(!(await lstat(path)).isSymbolicLink(), 'Linked probe ancestor: ' + path);
    if (dirname(path) === path) break;
  }
  await inspect(workspace);
  return realpath(workspace);
}

export function createMcpoConfig(root: string, entry: string) {
  return {
    mcpServers: {
      filesystem: {
        command: process.execPath,
        args: [entry, '--confine-roots', root],
        cwd: root,
        disabledTools: [
          'read_file', 'read_media_file', 'read_multiple_files', 'list_directory_with_sizes',
          'directory_tree', 'move_file', 'copy_file',
        ],
      },
    },
  };
}
