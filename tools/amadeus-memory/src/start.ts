import { debug } from './debug.ts';
import { serve } from '@hono/node-server';
import { readConfig } from './config.ts';
import { createApp } from './app.ts';
import { createAdminApp } from './admin/app.ts';
import { createFileSystem } from './filesystem/local.ts';

import { createTspService } from './tsp/service.ts';
import { createTaskSummaryService } from './task-summary/service.ts';

const config = readConfig();
debug('service.starting', { host: config.host, port: config.port, root: config.root });
const fs = await createFileSystem(config.root);
const tsp = await createTspService(fs);
const app = createApp(tsp, createTaskSummaryService(fs, tsp), config.key);
const admin = await createAdminApp(config.adminPort);
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, info => {
  debug('service.listening', { host: config.host, port: info.port, root: config.root });
});
const adminServer = serve({ fetch: admin.fetch, hostname: config.host, port: config.adminPort }, info => {
  debug('admin.listening', { url: 'http://' + config.host + ':' + info.port });
});
function stop(signal: string) {
  debug('service.stopping', { signal });
  adminServer.close();
  server.close(() => debug('service.stopped', { signal }));
}
process.once('SIGINT', () => stop('SIGINT'));
process.once('SIGTERM', () => stop('SIGTERM'));
