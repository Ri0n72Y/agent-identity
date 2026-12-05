import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { envFile, runtime, prepareWorkspace } from './config.ts';

await prepareWorkspace();
await mkdir(runtime, { recursive: true });
try {
  await writeFile(envFile, 'MCPO_API_KEY=' + randomBytes(32).toString('hex') + '\n', {
    flag: 'wx', mode: 0o600,
  });
  console.log('Created local credentials file: ' + envFile);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  console.log('Existing credentials file preserved: ' + envFile);
}
console.log('Keep this file private. Do not commit or paste its contents into a chat.');
