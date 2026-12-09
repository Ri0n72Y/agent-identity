import { debug } from './debug.ts';
import { serve } from '@hono/node-server';
import { readRuntimeConfig, readDatabaseConfig, readAdminConfig } from './config.ts';
import { createApp } from './app.ts';
import { createAdminApp } from './admin/app.ts';
import { createDatabase, initializeDatabase } from './database/surreal.ts';
import { createDatabaseMemory } from './database/memory.ts';

import { createCatalog } from './database/catalog.ts';
import { createShortMemory } from './short-memory/service.ts';

const config = readRuntimeConfig();
const adminAuth = readAdminConfig();
const db = createDatabase(readDatabaseConfig());
await initializeDatabase(db);
const { tsp, tasks, serialize } = await createDatabaseMemory(db);
const catalog = createCatalog(db);
const short = createShortMemory(db, catalog, serialize);
const app = createApp(tsp, tasks, config.key, debug, async () => { await db.query('RETURN 1;'); }, { short, catalog });
const admin = await createAdminApp(config.adminPort, adminAuth, { tsp, tasks, short, catalog });
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, info => {
  debug('service.listening', { host: config.host, port: info.port });
});
const adminServer = serve({ fetch: admin.fetch, hostname: config.host, port: config.adminPort }, info => {
  debug('admin.listening', { url: 'http://127.0.0.1:' + info.port });
});
function stop(signal: string) {
  debug('service.stopping', { signal });
  adminServer.close();
  server.close(() => debug('service.stopped', { signal }));
}
process.once('SIGINT', () => stop('SIGINT'));
process.once('SIGTERM', () => stop('SIGTERM'));
