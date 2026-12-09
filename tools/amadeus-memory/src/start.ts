import { Context,FiberState,type Fiber } from 'cordis';
// Static imports deliberately use Cordis HMR's native host-module boundary.
// Their complete static dependency graphs are protected, not a path allowlist.
import * as config from './plugins/config.ts';
import * as diagnostics from './plugins/diagnostics.ts';
import * as database from './plugins/database.ts';
import * as writer from './plugins/writer.ts';
import * as auth from './plugins/auth.ts';
import * as http from './plugins/http.ts';
import * as liveTrigger from './plugins/live.ts';

const ctx=new Context();
const live=process.env.MEMORY_LIVE==='1';
let listener:Fiber|undefined, trigger:Fiber|undefined;
async function active(fiber:Fiber & PromiseLike<Fiber>) {
  const ready=await fiber;
  if(ready.state!==FiberState.ACTIVE) throw new Error('Component not active: '+ready.name);
}
async function dispose() {
  // These two effects intentionally do not inject the route handlers: stop
  // new reconciles and drain requests before native root disposal.
  try {await trigger?.dispose();} finally {
    try {await listener?.dispose();} finally {await ctx.fiber.dispose();}
  }
}
try {
  await active(ctx.use(diagnostics));
  if(live) {
    await active(ctx.use((await import('@cordisjs/fs')).default));
    await active(ctx.use((await import('@cordisjs/fs-node')).default));
    await active(ctx.use((await import('@cordisjs/hmr')).default,{watch:{enabled:false,files:[],debounce:100}}));
  }
  await active(ctx.use(config));
  await active(ctx.use(database));
  await active(ctx.use(writer));
  await active(ctx.use(auth));
  await active(ctx.use(await import('./plugins/tsp.ts')));
  await active(ctx.use(await import('./plugins/task.ts')));
  await active(ctx.use(await import('./plugins/catalog.ts')));
  await active(ctx.use(await import('./plugins/short-memory.ts')));
  await active(ctx.use(await import('./plugins/api.ts')));
  await active(ctx.use(await import('./plugins/admin.ts')));
  const listening=ctx.use(http);
  listener=listening;
  await active(listening);
  if(live) {
    const reloading=ctx.use(liveTrigger);
    trigger=reloading;
    await active(reloading);
  }
} catch {
  console.error('Amadeus component startup failed.');
  await dispose();
  process.exitCode=1;
}
let stopping=false;
function stop() {
  if(stopping) return;
  stopping=true;
  void dispose().catch(()=>{process.exitCode=1;});
}
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
