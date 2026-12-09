import { access, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { packageRoot } from '../runtime/paths.ts';
import { serveStatic } from '@hono/node-server/serve-static';
import { assetPath, shellBuildFile, pageBuildFile, pages, isClientShell, isClientBuild, type Page } from './client-build.ts';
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
      '/memory/tsp/list','/tsp/get','/tsp/write','/task/list','/task/get','/task/set',
      '/short-memory/get','/diary/set'].includes(c.req.path)?c.req.path:
      c.req.path.startsWith('/assets/')?'/assets/:name':'<unmatched>';
    diagnostics.debug('admin.request_failed', { method:c.req.method,path,status:500,
      reason:error.name==='ZodError'?'Stored data validation failed.':'Management operation failed.' });
    return c.json({ error: 'Management operation failed.' }, 500);
  });
  // Vite owns the HTML and content-hashed assets; Hono reads them on request.
  // The only public paths here are authenticated SPA routes and generated assets.
  const dist = new URL('dist/admin/',packageRoot);
  const index = new URL('index.html', dist);
  await access(index);
  await access(new URL('assets/', dist));
  const readJson=async(file:string):Promise<unknown>=>JSON.parse(await readFile(new URL(file,dist),'utf8'));
  const readShell=async()=>{
    const shell=await readJson(shellBuildFile);
    if(!isClientShell(shell)) throw new Error('Invalid completed shell.');
    return shell;
  };
  const readBuild=async()=>{
    const shell=await readShell();
    const entries=await Promise.all(Object.keys(pages).map(async key=>[key,await readJson(pageBuildFile(key as Page))] as const));
    const build={...shell,pages:Object.fromEntries(entries)};
    if(!isClientBuild(build)) throw new Error('Invalid completed client build.');
    return build;
  };
  await readBuild();
  app.get('/client-plugins', async c => c.json(await readBuild()));
  for (const route of memory ? ['/', '/short', '/tsp', '/task', '/debug'] : ['/', '/debug']) {
    app.get(route, async c => {
      const [html,shell]=await Promise.all([readFile(index,'utf8'),readShell()]);
      // Do not serve a document with the wrong shared module identities.
      if(!html.includes('src="'+shell.shell+'"') ||
        shell.shellCss.some(path=>!html.includes('href="'+path+'"'))) {
        return c.text('Shell build in progress; refresh after completion.',503);
      }
      const map=JSON.stringify({imports:shell.imports});
      // Authorize exactly this import map, not arbitrary inline scripts.
      const hash=createHash('sha256').update(map).digest('base64');
      c.header('Content-Security-Policy',csp.replace("script-src 'self'","script-src 'self' 'sha256-"+hash+"'"));
      const page=html.replace('<head>','<head>\n<script type="importmap">'+map+'</script>');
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
    app.post('/memory/tsp/list', zValidator('json', listTurnsSchema), async c => c.json(await memory.catalog.listTurns(c.req.valid('json'))));
    app.route('/', createTspRoutes(memory.tsp,diagnostics.debug));
    app.route('/', createMemoryRoutes(memory.tasks, { short: memory.short, catalog: memory.catalog },diagnostics.debug));
  }
  return app;
}
