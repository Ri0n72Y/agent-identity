import { debug } from './debug.ts';
import { serve } from '@hono/node-server';
import { readConfig } from './config.ts';
import { createApp } from './app.ts';
import { createFileSystem } from './filesystem/local.ts';

import { createTspService } from './tsp/service.ts';

const config = readConfig();
debug('service.starting', { host: config.host, port: config.port, root: config.root });
const fs = await createFileSystem(config.root);
const app = createApp(createTspService(fs), config.key);
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, info => {
  debug('service.listening', { host: config.host, port: info.port, root: config.root });
});
function stop(signal: string) {
  debug('service.stopping', { signal });
  server.close(() => debug('service.stopped', { signal }));
}
process.once('SIGINT', () => stop('SIGINT'));
process.once('SIGTERM', () => stop('SIGTERM'));
