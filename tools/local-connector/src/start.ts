import { serve } from '@hono/node-server';
import { readConfig } from './config.ts';
import { createApp } from './app.ts';
import { createFileSystem } from './filesystem/local.ts';

const config = readConfig();
const fs = await createFileSystem(config.root);
const app = createApp(fs, config.key);
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, info => {
  console.log('Local Connector: http://' + config.host + ':' + info.port);
  console.log('Workspace: ' + config.root);
});
process.once('SIGINT', () => server.close());
process.once('SIGTERM', () => server.close());
