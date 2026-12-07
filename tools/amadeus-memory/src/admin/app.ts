import { readFile } from 'node:fs/promises';
import { Hono } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import { bodyLimit } from 'hono/body-limit';
import { zValidator } from '@hono/zod-validator';
import { FileError } from '../filesystem/types.ts';
import { debug } from '../debug.ts';
import { getSchema } from '../tsp/protocol.ts';
import { getTaskSummarySchema } from '../task-summary/protocol.ts';
import { listTurnsSchema, listTasksSchema, getShortMemorySchema } from '../short-memory/protocol.ts';
import type { TspService } from '../tsp/service.ts';
import type { TaskSummaryService } from '../task-summary/service.ts';
import type { ShortMemoryService } from '../short-memory/service.ts';
import type { Catalog } from '../database/catalog.ts';

type MemoryPanel = { tsp: TspService; tasks: TaskSummaryService; short: ShortMemoryService; catalog: Catalog; password: string };
import { getDebugLogs } from '../debug.ts';

// This app has its own loopback listener. Never mount it in the tunneled API app.
export async function createAdminApp(port: number, memory?: MemoryPanel) {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  const app = new Hono();
  app.use('*', async (c, next) => {
    const fetchSite = c.req.header('Sec-Fetch-Site');
    const requestOrigin = c.req.header('Origin');
    // Reject DNS rebinding, reverse proxies with external Host, and cross-origin browser reads.
    if (c.req.header('Host') !== host ||
        (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') ||
        (requestOrigin && requestOrigin !== origin)) {
      return c.text('Local admin only.', 403);
    }
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    await next();
  });

  if (memory) {
    if (memory.password.length < 16) throw new Error('ADMIN_PASSWORD must be at least 16 characters.');
    app.use('*', basicAuth({ username: 'admin', password: memory.password }));
  }
  app.use('*', bodyLimit({ maxSize: 2 * 1024 * 1024, onError: c => c.json({ error: 'Request too large.' }, 413) }));
  app.onError((error, c) => {
    if (error instanceof FileError) return c.json({ error: error.message }, error.status);
    // Basic auth throws an HTTPException; preserve the browser challenge.
    if ('getResponse' in error && typeof error.getResponse === 'function') return error.getResponse();
    debug('admin.request_failed', { reason: 'Management operation failed.' });
    return c.json({ error: 'Management operation failed.' }, 500);
  });
  // Fixed local assets only; never expose the workspace or node_modules as a directory.
  const assets = [
    [memory ? '/debug' : '/', './index.html', 'text/html; charset=utf-8'],
    ...(memory ? [
      ['/', './memory.html', 'text/html; charset=utf-8'],
      ['/memory.js', './memory.js', 'text/javascript; charset=utf-8'],
      ['/memory.css', './memory.css', 'text/css; charset=utf-8'],
    ] as const : []),
    ['/admin.js', './admin.js', 'text/javascript; charset=utf-8'],
    ['/admin.css', './admin.css', 'text/css; charset=utf-8'],
    ['/vendor/xterm.js', '../../node_modules/@xterm/xterm/lib/xterm.js', 'text/javascript; charset=utf-8'],
    ['/vendor/xterm.css', '../../node_modules/@xterm/xterm/css/xterm.css', 'text/css; charset=utf-8'],
    ['/vendor/fit.js', '../../node_modules/@xterm/addon-fit/lib/addon-fit.js', 'text/javascript; charset=utf-8'],
  ] as const;
  for (const [route, file, contentType] of assets) {
    const content = await readFile(new URL(file, import.meta.url), 'utf8');
    const page = memory && route === '/debug' ? content.replace('<!-- MEMORY_LINK -->', '<a href="/">Memory</a>') : content;
    app.get(route, c => c.body(page, 200, { 'Content-Type': contentType }));
  }
  app.get('/logs', c => {
    const raw = c.req.query('after') ?? '0';
    const after = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(after) || after < 0) {
      return c.json({ error: 'Invalid log cursor.' }, 400);
    }
    return c.json(getDebugLogs(c.req.query('instance'), after));
  });
  if (memory) {
    app.post('/memory/tsp/list', zValidator('json', listTurnsSchema), async c => c.json(await memory.catalog.listTurns(c.req.valid('json'))));
    app.post('/memory/tsp/get', zValidator('json', getSchema), async c => c.json(await memory.tsp.get(c.req.valid('json'))));
    app.post('/memory/task/list', zValidator('json', listTasksSchema), async c => c.json(await memory.catalog.listTasks(c.req.valid('json'))));
    app.post('/memory/task/get', zValidator('json', getTaskSummarySchema), async c => c.json(await memory.tasks.get(c.req.valid('json'))));
    app.post('/memory/short/get', zValidator('json', getShortMemorySchema), async c => c.json(await memory.short.get(c.req.valid('json'))));
  }
  return app;
}
