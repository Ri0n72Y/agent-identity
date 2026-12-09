import { readFile } from 'node:fs/promises';
import { Hono } from 'hono';
import { createAdminAuth } from './auth.ts';
import type { AdminAuth } from './auth.ts';
import { HTTPException } from 'hono/http-exception';
import { bodyLimit } from 'hono/body-limit';
import { zValidator } from '@hono/zod-validator';
import { FileError } from '../filesystem/types.ts';
import { debug, getDebugLogs } from '../debug.ts';
import type { Diagnostics } from '../debug.ts';
import { listTurnsSchema } from '../short-memory/protocol.ts';
import { createMemoryRoutes, createTspRoutes } from '../memory-routes.ts';
import type { TspService } from '../tsp/service.ts';
import type { TaskSummaryService } from '../task-summary/service.ts';
import type { ShortMemoryService } from '../short-memory/service.ts';
import type { Catalog } from '../database/catalog.ts';

type MemoryPanel = { tsp: TspService; tasks: TaskSummaryService; short: ShortMemoryService; catalog: Catalog };

// The admin app has its own listener, never mounted in the MCP API app.
export async function createAdminApp(port: number, auth: AdminAuth, memory?: MemoryPanel, diagnostics:Diagnostics={debug,getDebugLogs}) {
  const app = new Hono();
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    await next();
  });

  app.use('*', createAdminAuth(port, auth));
  app.use('*', bodyLimit({ maxSize: 2 * 1024 * 1024, onError: c => c.json({ error: 'Request too large.' }, 413) }));
  app.onError((error, c) => {
    if (error instanceof FileError) return c.json({ error: error.message }, error.status);
    if (error instanceof HTTPException) return error.getResponse();
    diagnostics.debug('admin.request_failed', { reason: 'Management operation failed.' });
    return c.json({ error: 'Management operation failed.' }, 500);
  });
  // Fixed local assets and explicit SPA routes only; never expose filesystem directories.
  const html = await readFile(new URL('./memory.html', import.meta.url), 'utf8');
  const page = memory ? html : html.replace('<body>', '<body data-debug-only="true">');
  for (const route of memory ? ['/', '/short', '/tsp', '/task', '/debug'] : ['/', '/debug']) {
    app.get(route, c => c.html(page));
  }
  for (const [route, file, contentType] of [
    ['/memory.js', '../../dist/admin/memory.js', 'text/javascript; charset=utf-8'],
    ['/memory.css', '../../dist/admin/memory.css', 'text/css; charset=utf-8'],
  ] as const) {
    const content = await readFile(new URL(file, import.meta.url), 'utf8');
    app.get(route, c => c.body(content, 200, { 'Content-Type': contentType }));
  }
  app.get('/logs', c => {
    const raw = c.req.query('after') ?? '0';
    const after = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(after) || after < 0) {
      return c.json({ error: 'Invalid log cursor.' }, 400);
    }
    return c.json(diagnostics.getDebugLogs(c.req.query('instance'), after));
  });
  if (memory) {
    app.post('/memory/tsp/list', zValidator('json', listTurnsSchema), async c => c.json(await memory.catalog.listTurns(c.req.valid('json'))));
    app.route('/', createTspRoutes(memory.tsp,diagnostics.debug));
    app.route('/', createMemoryRoutes(memory.tasks, { short: memory.short, catalog: memory.catalog },diagnostics.debug));
  }
  return app;
}
