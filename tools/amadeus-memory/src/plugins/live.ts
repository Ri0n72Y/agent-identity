import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/cordis-plugin-loader';
import { debugLog } from '../debug.ts';
import { readHostBuild } from '../runtime/host-build.ts';
import { reconcileEntries } from '../runtime/host-reload.ts';

export const name='amadeus-live';
export const inject=['loader'];

/** SIGHUP applies only a fully published build, never half-written source. */
export function apply(ctx:Context,config:{host:string}) {
  const log=debugLog(ctx);
  let pending:Promise<void>|undefined;
  async function reconcile() {
    const next=await readHostBuild();
    if(next.host!==config.host) {
      log('live.restart_required',{reason:'Host entry or a static dependency changed.'});
      return;
    }
    log('live.reload.begin');
    const result=await reconcileEntries(ctx,next.plugins);
    if(!result.ready) {log('live.reload_failed',{ready:false});return;}
    log(result.changed?'live.reload.complete':'live.unchanged',{reloaded:result.changed});
  }
  function onSignal() {
    if(pending) {log('live.reload_busy');return;}
    pending=reconcile().catch(()=>log('live.reload_failed',{reason:'Reload could not be completed.'})).finally(()=>{pending=undefined;});
  }
  ctx.effect(()=>{
    process.on('SIGHUP',onSignal);
    log('live.ready',{watch:false,trigger:'SIGHUP'});
    return async()=>{
      process.off('SIGHUP',onSignal);
      await pending;
    };
  });
}
