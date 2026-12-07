import { readdir, readFile, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { loadSecrets, readDatabaseConfig } from '../config.ts';
import { createDatabase, initializeDatabase } from './surreal.ts';
import { importTurn, importTask } from './memory.ts';
import { storedRecordSchema } from '../tsp/protocol.ts';
import { convertLegacyTask, taskRefs } from '../task-summary/protocol.ts';
import type { StoredTurn } from '../tsp/protocol.ts';
import type { TaskSummary } from '../task-summary/protocol.ts';

async function entries(path: string, optional = false) {
  try {
    if (!(await lstat(path)).isDirectory()) throw new Error('Expected a real directory.');
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}
async function json(path: string): Promise<unknown> {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('Invalid legacy memory file.');
  return JSON.parse(await readFile(path, 'utf8'));
}
async function run() {
  const args = process.argv.slice(2);
  if (args.length !== 1) throw new Error('Usage: node src/database/migrate.ts PATH_TO_FS_ROOT');
  const root = resolve(args[0]);
  const turns: StoredTurn[] = [];
  const tasks: TaskSummary[] = [];
  const ids = new Set<string>();
  const directory = join(root, 'tsp', 'turn-summary');
  // Read-only preflight before touching destination. Run against a stopped service's backup.
  if (!(await lstat(root)).isDirectory()) throw new Error('Invalid import root.');
  for (const session of await entries(directory)) {
    if (!session.isDirectory() || !/^(?:[0-9a-f]{2}){1,120}$/.test(session.name)) throw new Error('Unexpected Session directory.');
    const sessionId = Buffer.from(session.name, 'hex').toString('utf8');
    if (Buffer.from(sessionId).toString('hex') !== session.name) throw new Error('Invalid Session encoding.');
    for (const file of await entries(join(directory, session.name))) {
      if (!file.isFile() || !/^[1-9]\d*\.json$/.test(file.name)) throw new Error('Unexpected TSP file.');
      const r = storedRecordSchema.parse(await json(join(directory, session.name, file.name)));
      if (r.sessionId !== sessionId || r.turn + '.json' !== file.name || ids.has(r.turnId))
        throw new Error('Duplicate or mismatched source identity.');
      ids.add(r.turnId);
      turns.push(r);
    }
  }
  for (const file of await entries(join(root, 'task-summary'), true)) {
    if (!file.isFile()) throw new Error('Unexpected Task Summary file.');
    const r = convertLegacyTask(await json(join(root, 'task-summary', file.name)));
    if (r.taskId.toLowerCase() !== r.taskId || r.taskId + '.json' !== file.name || taskRefs(r).some(id => !ids.has(id)))
      throw new Error('Invalid Task identity or missing source.');
    tasks.push(r);
  }
  loadSecrets();
  const db = createDatabase(readDatabaseConfig());
  await initializeDatabase(db);
  let importedTurns = 0, importedTasks = 0;
  for (const r of turns) if (await importTurn(db, r)) importedTurns++;
  for (const r of tasks) if (await importTask(db, r)) importedTasks++;
  console.log(JSON.stringify({ turns: turns.length, tasks: tasks.length, importedTurns, importedTasks }));
}
try { await run(); } catch {
  console.error('Migration stopped. Source is unchanged; destination may contain a partial import. Check source schema and destination conflicts before rerunning.');
  process.exitCode = 1;
}
