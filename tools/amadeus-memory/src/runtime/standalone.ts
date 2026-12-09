import { Context,FiberState,type Fiber } from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';
import * as config from '../plugins/config.ts';
import * as diagnostics from '../plugins/diagnostics/index.ts';
import * as database from '../plugins/database.ts';
import * as writer from '../plugins/writer.ts';
import * as auth from '../plugins/auth.ts';
import * as http from '../plugins/http.ts';
import * as liveTrigger from '../plugins/live.ts';
import { hostDir,type HostBuild } from './host-build.ts';
import { reconcileEntries } from './host-reload.ts';

/** Single composition root; no domain state or listener ownership here. */
export async function start(build:HostBuild) {
  const ctx=new Context();
  // Loader services trace ctx to their caller. Set the base on the root so
  // direct imports and imports from any descendant share the same anchor.
  ctx.baseUrl=hostDir.href;
  const live=process.env.MEMORY_LIVE==='1';
  let listener:Fiber|undefined,trigger:Fiber|undefined;
  async function active(fiber:Fiber & PromiseLike<Fiber>) {
    const ready=await fiber;
    if(ready.state!==FiberState.ACTIVE) throw new Error('Component not active: '+ready.name);
  }
  async function dispose() {
    // Stop reloads and drain accepted requests before tearing down providers.
    try {await trigger?.dispose();} finally {
      try {await listener?.dispose();} finally {await ctx.fiber.dispose();}
    }
  }
  try {
    await active(ctx.plugin(diagnostics));
    await active(ctx.plugin(Loader));
    await active(ctx.plugin(config));
    await active(ctx.plugin(database));
    await active(ctx.plugin(writer));
    await active(ctx.plugin(auth));
    const initial=await reconcileEntries(ctx,build.plugins);
    if(!initial.ready) throw new Error('Host plugins failed to activate.');
    listener=ctx.plugin(http);
    await active(listener as Fiber & PromiseLike<Fiber>);
    if(live) {
      const reloading=ctx.plugin(liveTrigger,{host:build.host});
      trigger=reloading;
      await active(reloading);
    }
  } catch {
    await dispose();
    throw new Error('Amadeus component startup failed.');
  }
  let stopping=false;
  function stop() {
    if(stopping) return;
    stopping=true;
    void dispose().catch(()=>{process.exitCode=1;});
  }
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
}
