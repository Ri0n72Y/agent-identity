import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { defaultRoot, envFile, runtime } from './config.ts';

await mkdir(defaultRoot, { recursive: true });
await mkdir(runtime, { recursive: true });
try {
  await writeFile(envFile, 'LOCAL_API_KEY=' + randomBytes(32).toString('hex') + '\n', {
    flag: 'wx', mode: 0o600,
  });
  console.log('Created private credentials file: ' + envFile);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  console.log('Existing credentials preserved: ' + envFile);
  console.log('If upgrading the old probe, rename MCPO_API_KEY to LOCAL_API_KEY in that file.');
}
console.log('Default test directory: ' + defaultRoot);
console.log('Do not paste credentials into chat or commit them.');
