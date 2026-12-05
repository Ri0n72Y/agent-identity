import { Hono } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { FileError } from './filesystem/types.ts';
import type { FileSystemService } from './filesystem/types.ts';

const path = z.string().min(1).max(1024);
const content = z.string().max(1024 * 1024);
const target = z.object({ path }).strict();
const payload = z.object({ path, content }).strict();
const edit = z.object({ path, edits: z.array(z.object({ oldText: content.min(1), newText: content }).strict()).min(1).max(16), dryRun: z.boolean().optional() }).strict();

export function createApp(fs: FileSystemService, token: string) {
  if (token.length < 32) throw new Error('Invalid API key.');
  const app = new Hono();
  app.use('*', bearerAuth({ token }));
  app.use('*', bodyLimit({ maxSize: 2 * 1024 * 1024, onError: c => c.json({ error: 'Request exceeds 2 MiB.' }, 413) }));
  app.onError((error, c) => {
    if (error instanceof FileError) return c.json({ error: error.message }, error.status);
    if (error instanceof HTTPException) return c.json({ error: 'Request rejected.' }, error.status);
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return c.json({ error: 'Path does not exist.' }, 404);
    if (code === 'EACCES' || code === 'EPERM') return c.json({ error: 'Filesystem access denied.' }, 403);
    if (code === 'EEXIST' || code === 'ENOTDIR' || code === 'EISDIR' || code === 'EBUSY') {
      return c.json({ error: 'Filesystem conflict.' }, 409);
    }
    // Never return absolute paths, credentials, or raw filesystem exception messages.
    console.error('Local Connector request failed:', typeof code === 'string' ? code : 'unexpected error');
    return c.json({ error: 'Filesystem operation failed.' }, 500);
  });

  app.get('/health', c => c.json({ ok: true }));
  app.post('/files/list', zValidator('json', target), async c => c.json(await fs.list(c.req.valid('json').path)));
  app.post('/files/read', zValidator('json', target), async c => c.json({ content: await fs.read(c.req.valid('json').path) }));
  app.post('/files/write', zValidator('json', payload), async c => {
    const { path, content } = c.req.valid('json');
    await fs.write(path, content);
    return c.json({ ok: true });
  });
  app.post('/files/append', zValidator('json', payload), async c => {
    const { path, content } = c.req.valid('json');
    await fs.append(path, content);
    return c.json({ ok: true });
  });
  app.post('/files/edit', zValidator('json', edit), async c => {
    const { path, edits, dryRun } = c.req.valid('json');
    return c.json(await fs.edit(path, edits, dryRun));
  });
  app.post('/files/search', zValidator('json', z.object({ path, query: z.string().min(1).max(256) }).strict()), async c => {
    const { path, query } = c.req.valid('json');
    return c.json(await fs.search(path, query));
  });
  app.post('/files/info', zValidator('json', target), async c => c.json(await fs.info(c.req.valid('json').path)));
  app.post('/directories/create', zValidator('json', target), async c => {
    await fs.mkdir(c.req.valid('json').path);
    return c.json({ ok: true });
  });
  return app;
}
