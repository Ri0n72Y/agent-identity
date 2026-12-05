import { spawn } from 'node:child_process';
import { readFile, access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  assert, createMcpoConfig, filesystemVersion, loadSecrets, mcpoVersion,
  port, prepareWorkspace, runtime, secret,
} from './config.ts';

loadSecrets();
const key = secret('MCPO_API_KEY');
const root = await prepareWorkspace();
const pkg = join(import.meta.dirname, '..', 'node_modules', '@modelcontextprotocol', 'server-filesystem');
const manifest = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'));
assert(manifest.version === filesystemVersion, 'Unexpected Filesystem version; run pnpm install.');
const entry = join(pkg, 'dist', 'index.js');
await access(entry);
const tmp = await mkdtemp(join(runtime, 'mcpo-'));
const configPath = join(tmp, 'config.json');

try {
  await writeFile(configPath, JSON.stringify(createMcpoConfig(root, entry)), 'utf8');
  console.log('Probe directory: ' + root);
  console.log('Local schema: http://127.0.0.1:' + port + '/filesystem/openapi.json');
  // No shell interpolation or secrets on the command line. uvx runs upstream mcpo.
  const child = spawn('uvx', [
    'mcpo==' + mcpoVersion, '--host', '127.0.0.1', '--port', String(port),
    '--strict-auth', '--config', configPath,
  ], { stdio: 'inherit', env: { ...process.env, MCPO_API_KEY: key }, shell: false });
  const stop = () => { child.kill(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => {
        if (code === 0 || signal === 'SIGINT' || signal === 'SIGTERM') resolve();
        else reject(new Error('mcpo exited: ' + String(code ?? signal)));
      });
    });
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
} finally {
  await rm(tmp, { recursive: true, force: true });
}
