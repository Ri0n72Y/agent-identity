import { Hono } from 'hono';
import type { Context } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { debug } from './debug.ts';
import type { DebugLog } from './debug.ts';
import type { TspService } from './tsp/service.ts';
import { recordSchema, getSchema } from './tsp/protocol.ts';
import type { TaskSummaryService } from './task-summary/service.ts';
import { getTaskSummarySchema, setTaskSummarySchema } from './task-summary/protocol.ts';
import type { ShortMemoryService } from './short-memory/service.ts';
import type { Catalog } from './database/catalog.ts';
import { getShortMemorySchema, shortIndexSchema, listTasksSchema } from './short-memory/protocol.ts';

export type MemoryViews = { short: ShortMemoryService; catalog: Catalog };

/** @summary TSP read and write operations shared by the two authenticated listeners. */
export function createTspRoutes(tsp: TspService, log: DebugLog = debug) {
  const app = new Hono<{ Variables: { requestId: string } }>();
  const trace = (requestId?: string): DebugLog => (event, fields) =>
    log(event, requestId ? { ...fields, requestId } : fields);
  type TspEnv = { Variables: { requestId: string } };
  function logValidationFailure(result: { success: boolean }, c: Context<TspEnv>): void {
    if (!result.success) trace(c.get('requestId'))('http.validation_failed', { status: 400 });
  }
  app.post('/tsp/write', zValidator<typeof recordSchema, 'json', TspEnv, string, typeof logValidationFailure>('json', recordSchema, logValidationFailure), async c => {
    const turnId = await tsp.write(c.req.valid('json'), trace(c.get('requestId')));
    return c.json({ ok: true, turnId });
  });
  app.post('/tsp/get', zValidator<typeof getSchema, 'json', TspEnv, string, typeof logValidationFailure>('json', getSchema, logValidationFailure), async c =>
    c.json(await tsp.get(c.req.valid('json'), trace(c.get('requestId')))));
  return app;
}

// Both listeners mount these identical domain operations behind their own auth.
export function createMemoryRoutes(tasks: TaskSummaryService, views?: MemoryViews, log: DebugLog = debug) {
  const app = new Hono<{ Variables: { requestId: string } }>();
  const trace = (requestId?: string): DebugLog => (event, fields) =>
    log(event, requestId ? { ...fields, requestId } : fields);
  app.post('/task/set', zValidator('json', setTaskSummarySchema), async c => {
    const taskId = await tasks.set(c.req.valid('json'), trace(c.get('requestId')));
    return c.json({ ok: true, taskId });
  });
  app.post('/task/get', zValidator('json', getTaskSummarySchema), async c =>
    c.json(await tasks.get(c.req.valid('json'), trace(c.get('requestId')))));
  if (views) {
    app.post('/task/list', zValidator('json', listTasksSchema), async c => c.json(await views.catalog.listTasks(c.req.valid('json'))));
    app.post('/short-memory/get', zValidator('json', getShortMemorySchema), async c => c.json(await views.short.get(c.req.valid('json'))));
    app.post('/short-memory/set', zValidator('json', shortIndexSchema), async c => c.json(await views.short.set(c.req.valid('json'))));
  }
  return app;
}
