import { readFile } from 'node:fs/promises';
import { Hono } from 'hono';
import { getDebugLogs } from '../debug.ts';

// This app has its own loopback listener. Never mount it in the tunneled API app.
export async function createAdminApp(port: number) {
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

  // Fixed local assets only; never expose the workspace or node_modules as a directory.
  const assets = [
    ['/', './index.html', 'text/html; charset=utf-8'],
    ['/admin.js', './admin.js', 'text/javascript; charset=utf-8'],
    ['/admin.css', './admin.css', 'text/css; charset=utf-8'],
    ['/vendor/xterm.js', '../../node_modules/@xterm/xterm/lib/xterm.js', 'text/javascript; charset=utf-8'],
    ['/vendor/xterm.css', '../../node_modules/@xterm/xterm/css/xterm.css', 'text/css; charset=utf-8'],
    ['/vendor/fit.js', '../../node_modules/@xterm/addon-fit/lib/addon-fit.js', 'text/javascript; charset=utf-8'],
  ] as const;
  for (const [route, file, contentType] of assets) {
    const content = await readFile(new URL(file, import.meta.url), 'utf8');
    app.get(route, c => c.body(content, 200, { 'Content-Type': contentType }));
  }
  app.get('/logs', c => {
    const raw = c.req.query('after') ?? '0';
    const after = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(after) || after < 0) {
      return c.json({ error: 'Invalid log cursor.' }, 400);
    }
    return c.json(getDebugLogs(c.req.query('instance'), after));
  });
  return app;
}
