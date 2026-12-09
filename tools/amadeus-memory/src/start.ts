import { Context, FiberState } from 'cordis';
import { debug } from './debug.ts';
import { serve } from '@hono/node-server';
import { readRuntimeConfig, readDatabaseConfig } from './config.ts';
import { createAdminCredentials } from './admin/auth.ts';
import { createDatabase } from './database/surreal.ts';
import { createWriteState } from './database/write-state.ts';
import { dispatch } from './runtime/http.ts';
import { installLiveReload } from './runtime/live.ts';
import type { Runtime } from './runtime/contracts.ts';

const config=readRuntimeConfig();
const auth={...createAdminCredentials(),publicOrigin:config.adminPublicOrigin,lanOrigin:config.adminLanOrigin};
const db=createDatabase(readDatabaseConfig());
// Initialization is a startup-only operation, not a reloadable migration.
const {initializeDatabase}=await import('./database/initialize.ts');
await initializeDatabase(db);
const writer=await createWriteState(db);
const runtime:Runtime={config,auth,db,writer};
const ctx=new Context();
const host=await ctx.use({name:'amadeus-host',apply(ctx:Context){ctx.provide('amadeusRuntime',runtime);}});
if(host.state!==FiberState.ACTIVE) throw new Error('Memory host initialization failed.');

const live=process.env.MEMORY_LIVE==='1';
const reload=live?await installLiveReload(ctx):undefined;
// Dynamic component entry imports are intentional: static imports from the
// main module would turn their dependency graph into non-reloadable host code.
const memory=await ctx.use(await import('./plugins/memory.ts'));
const api=await ctx.use(await import('./plugins/api.ts'));
const admin=await ctx.use(await import('./plugins/admin.ts'));
if([memory,api,admin].some(fiber=>fiber.state!==FiberState.ACTIVE) ||
    !ctx.get('amadeusApi') || !ctx.get('amadeusAdmin'))
  throw new Error('Memory components failed to initialize.');

reload?.start();
const server=serve({fetch:dispatch(ctx,'amadeusApi'),hostname:config.host,port:config.port},info=>{
  debug('service.listening',{host:config.host,port:info.port});
});
const adminServer=serve({fetch:dispatch(ctx,'amadeusAdmin'),hostname:config.host,port:config.adminPort},info=>{
  const localOrigin='http://127.0.0.1:'+info.port;
  debug('admin.listening',{url:localOrigin});
  // Credentials are printed only once per process, never via debug().
  console.log('Dashboard authorization: '+localOrigin+'/?token='+auth.token);
  if(auth.publicOrigin) console.log('Dashboard authorization: '+auth.publicOrigin+'/?token='+auth.token);
  if(auth.lanOrigin) console.log('Dashboard authorization: '+auth.lanOrigin+'/?token='+auth.lanToken);
});
let stopping=false;
async function stop(signal:string) {
  if(stopping) return;
  stopping=true;
  debug('service.stopping',{signal});
  // Stop accepting requests, then wait for accepted HTTP requests and any
  // outstanding reconcile before disposing components and the host provider.
  const drained=Promise.all([server,adminServer].map(listener=>new Promise<void>((resolve,reject)=>listener.close(error=>error?reject(error):resolve()))));
  try {
    await Promise.all([drained,reload?.stop()]);
    await Promise.all([api.dispose(),admin.dispose()]);
    await memory.dispose();
    await host.dispose();
    debug('service.stopped');
  } catch {debug('service.stop_failed');process.exitCode=1;}
}
process.once('SIGINT',()=>void stop('SIGINT'));
process.once('SIGTERM',()=>void stop('SIGTERM'));
