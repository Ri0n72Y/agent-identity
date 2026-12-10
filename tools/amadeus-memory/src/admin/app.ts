import { access, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { packageRoot } from '../runtime/paths.ts';
import { serveStatic } from '@hono/node-server/serve-static';
import { assetPath, clientReleaseFile, isClientRelease } from './client-build.ts';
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

const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

type MemoryPanel = { tsp: TspService; tasks: TaskSummaryService; short: ShortMemoryService; catalog: Catalog };

// The admin app has its own listener, never mounted in the MCP API app.
export async function createAdminApp(port: number, auth: AdminAuth, memory?: MemoryPanel, diagnostics:Diagnostics={debug,getDebugLogs}) {
  const app = new Hono();
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('Content-Security-Policy', csp);
    await next();
  });

  app.use('*', createAdminAuth(port, auth));
  app.use('*', bodyLimit({ maxSize: 2 * 1024 * 1024, onError: c => c.json({ error: 'Request too large.' }, 413) }));
  app.onError((error, c) => {
    if (error instanceof FileError) return c.json({ error: error.message }, error.status);
    if (error instanceof HTTPException) return error.getResponse();
    // Keep diagnostics useful without logging request bodies, credentials or raw exceptions.
    const path=['/','/short','/task','/tsp','/debug','/client-plugins','/logs',
      '/memory/tsp/list','/memory/tsp/filters','/tsp/get','/tsp/write','/task/list','/task/get','/task/set',
      '/short-memory/get','/diary/set'].includes(c.req.path)?c.req.path:
      c.req.path.startsWith('/assets/')?'/assets/:name':'<unmatched>';
    diagnostics.debug('admin.request_failed', { method:c.req.method,path,status:500,
      reason:error.name==='ZodError'?'Stored data validation failed.':'Management operation failed.' });
    return c.json({ error: 'Management operation failed.' }, 500);
  });
  // Vite owns the HTML and content-hashed assets; Hono reads them on request.
  // The only public paths here are authenticated SPA routes and generated assets.
  const dist = new URL('dist/admin/',packageRoot);
  await access(new URL('assets/',dist));
  const readRelease=async()=>{
    const release:unknown=JSON.parse(await readFile(new URL(clientReleaseFile,dist),'utf8'));
    if(!isClientRelease(release)) throw new Error('Invalid completed Client release.');
    return release;
  };
  await readRelease();
  app.get('/client-plugins',async c=>c.json((await readRelease()).build));
  for (const route of memory ? ['/', '/short', '/tsp', '/task', '/debug'] : ['/', '/debug']) {
    app.get(route, async c => {
      // HTML, import map and initial page graph come from one immutable snapshot.
      const {html,build}=await readRelease();
      const map=JSON.stringify({imports:build.imports});
      // Authorize exactly this import map, not arbitrary inline scripts.
      const hash=createHash('sha256').update(map).digest('base64');
      c.header('Content-Security-Policy',csp.replace("script-src 'self'","script-src 'self' 'sha256-"+hash+"'"));
      const initial=encodeURIComponent(JSON.stringify(build));
      const page=html.replace('<head>','<head>\n<script type="importmap">'+map+'</script>')
        .replace('<div id="root"></div>','<div id="root" data-client-build="'+initial+'"></div>');
      return c.html(memory ? page : page.replace('<body>', '<body data-debug-only="true">'));
    });
  }
  app.get('/assets/:name', async (c, next) => {
    // Only hashed build products, never sourcemaps, nested paths or arbitrary files.
    if (!assetPath.test(c.req.path)) return c.notFound();
    await next();
    if (c.res.ok) c.header('Cache-Control', 'private, max-age=31536000, immutable');
  }, serveStatic({ root: fileURLToPath(dist) }));
  app.get('/logs', c => {
    const raw = c.req.query('after') ?? '0';
    const after = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(after) || after < 0) {
      return c.json({ error: 'Invalid log cursor.' }, 400);
    }
    return c.json(diagnostics.getDebugLogs(c.req.query('instance'), after));
  });
  if (memory) {
    app.post('/memory/tsp/filters', async c => c.json(await memory.catalog.turnFilters()));
    app.post('/memory/tsp/list', zValidator('json', listTurnsSchema), async c => c.json(await memory.catalog.listTurns(c.req.valid('json'))));
    app.route('/', createTspRoutes(memory.tsp,diagnostics.debug));
    app.route('/', createMemoryRoutes(memory.tasks, { short: memory.short, catalog: memory.catalog },diagnostics.debug));
  }
  return app;
}
