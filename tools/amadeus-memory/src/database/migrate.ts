import { readdir, readFile, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ZodError } from 'zod';
import { FileError } from '../filesystem/types.ts';
import { loadSecrets, readDatabaseConfig } from '../config.ts';
import { createDatabase } from './surreal.ts';
import { initializeDatabase } from './initialize.ts';
import { importTurn, importTask } from './memory.ts';
import { normalizeIdentifiedTurn } from '../tsp/time.ts';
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
/** @summary Classify failures without exposing record bodies, credentials or raw exceptions. */
function failureReason(error: unknown): string {
  if (error instanceof ZodError) return 'Invalid canonical record schema.';
  if (error instanceof SyntaxError) return 'Invalid JSON.';
  if (error instanceof FileError) return 'Memory validation rejected the record (HTTP '+error.status+').';
  if (error instanceof Error) {
    const safe = [
      'Usage: node src/database/migrate.ts PATH_TO_FS_ROOT',
      'Expected a real directory.', 'Invalid legacy memory file.', 'Invalid import root.',
      'Unexpected Session directory.', 'Invalid Session encoding.', 'Unexpected TSP file.',
      'Duplicate or mismatched source identity.', 'Unexpected Task Summary file.',
      'Invalid Task identity or missing source.', 'Conflicting TSP in destination.',
      'Conflicting Task Summary in destination.', 'Database operation failed or result unknown.',
      'Unexpected database result.', 'Invalid persisted Turn ordering.', 'Invalid SURREAL_URL origin.',
    ];
    if (safe.includes(error.message)) return error.message;
    const code = (error as NodeJS.ErrnoException).code;
    if (code && ['ENOENT','EACCES','EPERM','ENOTDIR','EISDIR','EIO'].includes(code)) return 'Filesystem error: '+code;
  }
  return 'Unexpected migration failure; inspect local configuration and destination.';
}

async function run() {
  let stage = 'arguments', record: string | null = null;
  let importedTurns = 0, importedTasks = 0, confirmedTurns = 0, confirmedTasks = 0;
  const turns: StoredTurn[] = [];
  const tasks: TaskSummary[] = [];
  try {
    const args = process.argv.slice(2);
    if (args.length !== 1) throw new Error('Usage: node src/database/migrate.ts PATH_TO_FS_ROOT');
    const root = resolve(args[0]);
    stage = 'preflight';
    const ids = new Set<string>();
    const directory = join(root, 'tsp', 'turn-summary');
    // Read-only preflight before touching destination. Run against a stopped service's backup.
    if (!(await lstat(root)).isDirectory()) throw new Error('Invalid import root.');
    record = 'tsp/turn-summary';
    for (const session of await entries(directory)) {
      record = 'tsp/turn-summary/'+session.name;
      if (!session.isDirectory() || !/^(?:[0-9a-f]{2}){1,120}$/.test(session.name)) throw new Error('Unexpected Session directory.');
      const sessionId = Buffer.from(session.name, 'hex').toString('utf8');
      if (Buffer.from(sessionId).toString('hex') !== session.name) throw new Error('Invalid Session encoding.');
      for (const file of await entries(join(directory, session.name))) {
        record = 'tsp/turn-summary/'+session.name+'/'+file.name;
        if (!file.isFile() || !/^[1-9]\d*\.json$/.test(file.name)) throw new Error('Unexpected TSP file.');
        const r = normalizeIdentifiedTurn(await json(join(directory, session.name, file.name)));
        if (r.sessionId !== sessionId || r.turn + '.json' !== file.name || ids.has(r.turnId))
          throw new Error('Duplicate or mismatched source identity.');
        ids.add(r.turnId);
        turns.push(r);
      }
    }
    record = 'task-summary';
    for (const file of await entries(join(root, 'task-summary'), true)) {
      record = 'task-summary/'+file.name;
      if (!file.isFile()) throw new Error('Unexpected Task Summary file.');
      const r = convertLegacyTask(await json(join(root, 'task-summary', file.name)));
      if (r.taskId.toLowerCase() !== r.taskId || r.taskId + '.json' !== file.name || taskRefs(r).some(id => !ids.has(id)))
        throw new Error('Invalid Task identity or missing source.');
      tasks.push(r);
    }
    stage = 'initialize'; record = null;
    loadSecrets();
    const db = createDatabase(readDatabaseConfig());
    await initializeDatabase(db);
    stage = 'import-tsp';
    for (const r of turns) {
      record = r.turnId;
      if (await importTurn(db, r)) importedTurns++;
      confirmedTurns++;
    }
    stage = 'import-task';
    for (const r of tasks) {
      record = r.taskId;
      if (await importTask(db, r)) importedTasks++;
      confirmedTasks++;
    }
    console.log(JSON.stringify({ turns: turns.length, tasks: tasks.length, importedTurns, importedTasks, confirmedTurns, confirmedTasks }));
  } catch (error) {
    console.error(JSON.stringify({ stage, record, reason: failureReason(error), scannedTurns: turns.length, scannedTasks: tasks.length, importedTurns, importedTasks, confirmedTurns, confirmedTasks }));
    console.error('Migration stopped. Source is unchanged. An interrupted destination write may have succeeded; check before rerunning. Confirmed counts exclude any unconfirmed write.');
    process.exitCode = 1;
  }
}
await run();
