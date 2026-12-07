import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { zValidator } from '@hono/zod-validator';
import { FileError } from './filesystem/types.ts';
import { debug } from './debug.ts';
import type { DebugLog } from './debug.ts';
import type { TspService } from './tsp/service.ts';
import { recordSchema, getSchema } from './tsp/protocol.ts';

import { getTaskSummarySchema, setTaskSummarySchema } from './task-summary/protocol.ts';
import type { TaskSummaryService } from './task-summary/service.ts';
import { getPrompt, getPromptSchema } from './prompts/service.ts';

import type { ShortMemoryService } from './short-memory/service.ts';
import type { Catalog } from './database/catalog.ts';
import { getShortMemorySchema, shortIndexSchema, listTasksSchema } from './short-memory/protocol.ts';

export type MemoryViews = { short: ShortMemoryService; catalog: Catalog };
type AppEnv = { Variables: { requestId: string } };

export function createApp(tsp: TspService, tasks: TaskSummaryService, token: string, log: DebugLog = debug, checkHealth: () => Promise<void> = async () => {}, views?: MemoryViews) {
  if (token.length < 32) throw new Error('Invalid API key.');
  const app = new Hono<AppEnv>();
  const trace = (requestId: string): DebugLog =>
    (event, fields) => log(event, { ...fields, requestId });
  // Before authentication so rejected requests are visible too.
  app.use('*', async (c, next) => {
    const requestId = randomUUID();
    c.set('requestId', requestId);
    c.header('X-Request-Id', requestId);
    const started = performance.now();
    const path = ['/health', '/tsp/write', '/tsp/get', '/task-summary/set', '/task-summary/get', '/prompt/get', '/short-memory/get', '/short-memory/set', '/task-summary/list'].includes(c.req.path) ? c.req.path : '<unmatched>';
    const fields = { requestId, method: c.req.method, path };
    log('http.request', fields);
    try {
      await next();
    } finally {
      log('http.response', { ...fields, status: c.res.status, durationMs: Math.round(performance.now() - started) });
    }
  });
  app.use('*', bearerAuth({ token }));
  app.use('*', bodyLimit({ maxSize: 2 * 1024 * 1024, onError: c => c.json({ error: 'Request exceeds 2 MiB.' }, 413) }));
  app.onError((error, c) => {
    const report = (status: number, reason: string) => {
      trace(c.get('requestId'))('http.error', { status, reason });
    };
    if (error instanceof FileError) {
      report(error.status, error.message);
      return c.json({ error: error.message }, error.status);
    }
    if (error instanceof HTTPException) {
      report(error.status, error.status === 401 ? 'Authentication rejected.' : 'Request rejected.');
      return c.json({ error: 'Request rejected.' }, error.status);
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      report(404, code);
      return c.json({ error: 'Path does not exist.' }, 404);
    }
    if (code === 'EACCES' || code === 'EPERM') {
      report(403, code);
      return c.json({ error: 'Filesystem access denied.' }, 403);
    }
    if (code === 'EEXIST' || code === 'ENOTDIR' || code === 'EISDIR' || code === 'EBUSY') {
      report(409, code);
      return c.json({ error: 'Filesystem conflict.' }, 409);
    }
    // Do not log raw exceptions, request content, headers or URLs.
    report(500, typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,31}$/.test(code) ? code : 'Unexpected service error.');
    return c.json({ error: 'Service operation failed.' }, 500);
  });

  function logValidationFailure(result: { success: boolean }, c: Context<AppEnv>): void {
    if (!result.success) trace(c.get('requestId'))('http.validation_failed', { status: 400 });
  }

  app.get('/health', async c => { await checkHealth(); return c.json({ ok: true }); });
  app.post('/tsp/write', zValidator<typeof recordSchema, 'json', AppEnv, string, typeof logValidationFailure>('json', recordSchema, logValidationFailure), async c => {
    const turnId = await tsp.write(c.req.valid('json'), trace(c.get('requestId')));
    return c.json({ ok: true, turnId });
  });
  app.post('/tsp/get', zValidator<typeof getSchema, 'json', AppEnv, string, typeof logValidationFailure>('json', getSchema, logValidationFailure), async c => {
    return c.json(await tsp.get(c.req.valid('json'), trace(c.get('requestId'))));
  });
  app.post('/task-summary/set', zValidator<typeof setTaskSummarySchema, 'json', AppEnv, string, typeof logValidationFailure>('json', setTaskSummarySchema, logValidationFailure), async c => {
    const taskId = await tasks.set(c.req.valid('json'), trace(c.get('requestId')));
    return c.json({ ok: true, taskId });
  });
  app.post('/task-summary/get', zValidator<typeof getTaskSummarySchema, 'json', AppEnv, string, typeof logValidationFailure>('json', getTaskSummarySchema, logValidationFailure), async c => {
    return c.json(await tasks.get(c.req.valid('json'), trace(c.get('requestId'))));
  });
  app.post('/prompt/get', zValidator<typeof getPromptSchema, 'json', AppEnv, string, typeof logValidationFailure>('json', getPromptSchema, logValidationFailure), async c => {
    return c.json(await getPrompt(c.req.valid('json'), trace(c.get('requestId'))));
  });
  if (views) {
    app.post('/short-memory/get', zValidator('json', getShortMemorySchema), async c => c.json(await views.short.get(c.req.valid('json'))));
    app.post('/short-memory/set', zValidator('json', shortIndexSchema), async c => c.json(await views.short.set(c.req.valid('json'))));
    app.post('/task-summary/list', zValidator('json', listTasksSchema), async c => c.json(await views.catalog.listTasks(c.req.valid('json'))));
  }
  return app;
}
