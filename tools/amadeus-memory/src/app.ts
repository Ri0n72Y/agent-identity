import { Hono } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { zValidator } from '@hono/zod-validator';
import { FileError } from './filesystem/types.ts';
import type { TspService } from './tsp/service.ts';
import { recordSchema, getSchema } from './tsp/protocol.ts';

export function createApp(tsp: TspService, token: string) {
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
    console.error('Amadeus Memory request failed:', typeof code === 'string' ? code : 'unexpected error');
    return c.json({ error: 'Service operation failed.' }, 500);
  });

  app.get('/health', c => c.json({ ok: true }));
  app.post('/tsp/write', zValidator('json', recordSchema), async c => {
    await tsp.write(c.req.valid('json'));
    return c.json({ ok: true });
  });
  app.post('/tsp/get', zValidator('json', getSchema), async c => {
    return c.json(await tsp.get(c.req.valid('json')));
  });
  return app;
}
