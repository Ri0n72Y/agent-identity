import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { FiberState, type Context } from 'cordis';
import type {} from '@cordisjs/hmr';
import type {} from '../runtime/contracts.ts';

const source=resolve(import.meta.dirname,'..');
const assets=resolve(source,'../dist/admin');
const adminEntry=join(source,'plugins/admin.ts');
// These providers are plugins, but changing their process-lifetime resources requires a planned restart.
const restartFiles=new Set(['start.ts','config.ts','debug.ts','database/surreal.ts',
  'database/initialize.ts','database/write-state.ts','tsp/identity.ts','admin/auth.ts',
  ...['config','diagnostics','database','writer','auth','http','live'].map(name=>'plugins/'+name+'.ts')]);

function sourcePath(path:string) {
  return relative(source,path).split(sep).join('/');
}
function restartRequired(path:string) {
  const name=sourcePath(path);
  return restartFiles.has(name) || name.startsWith('runtime/');
}

/** @summary Hash the source and built assets, without evaluating changed modules. */
async function snapshot() {
  const files=new Map<string,string>();
  async function add(path:string) {
    files.set(path,createHash('sha256').update(await readFile(path)).digest('hex'));
  }
  async function walk(dir:string) {
    for(const entry of await readdir(dir,{withFileTypes:true})) {
      const path=join(dir,entry.name);
      // Frontend source is applied only through its completed build.
      if(path===join(source,'admin/ui')) continue;
      if(entry.isSymbolicLink()) throw new Error('Symlinked source is not supported in live mode.');
      if(entry.isDirectory()) await walk(path);
      else if(entry.isFile() && (entry.name.endsWith('.ts')||entry.name.endsWith('.html'))) await add(path);
    }
  }
  await walk(source);
  for(const file of ['memory.js','memory.css']) await add(join(assets,file));
  return files;
}

export const name='amadeus-live';
export const inject=['std:hmr','amadeusDiagnostics'];

/** @summary Own the local reload trigger as an effect; the upstream HMR component owns module replacement. */
export async function apply(ctx:Context) {
  const hmr=ctx.std.hmr;
  const {debug}=ctx.amadeusDiagnostics;
  let baseline=await snapshot();
  let pending:Promise<void>|undefined;
  // A failed apply may leave a fiber inactive even when disk content is later
  // reverted to its original hash. Retain attempted roots until a clean apply.
  const retry=new Set<string>();
  async function reconcile() {
    const next=await snapshot();
    const changed=[...new Set([...baseline.keys(),...next.keys()])].filter(path=>baseline.get(path)!==next.get(path));
    if(changed.some(restartRequired)) {
      debug('live.restart_required',{reason:'Process-lifetime component or database initialization changed.',files:changed.filter(restartRequired).map(sourcePath).join(',')});
      return;
    }
    const roots=new Set(retry);
    for(const path of changed) {
      if(path===join(assets,'memory.js')||path===join(assets,'memory.css')||path===join(source,'admin/memory.html')) roots.add(adminEntry);
      else roots.add(path);
    }
    if(!roots.size) {debug('live.unchanged');return;}
    debug('live.reload.begin',{files:roots.size});
    for(const path of roots) retry.add(path);
    const result=await hmr!.reconcile(()=>roots);
    const failed=result.settled.filter(f=>f.state!==FiberState.ACTIVE).length;
    // Reconciliation settles replaced modules. A service consumer may also
    // be reactivating because its injection changed, without its own module
    // being replaced. Await those existing Cordis fibers before reporting ready.
    const consumers=[...ctx.registry.values()].flatMap(runtime=>[...runtime.fibers])
      .filter(fiber=>['amadeus-tsp','amadeus-task','amadeus-catalog','amadeus-short-memory','amadeus-api','amadeus-admin'].includes(fiber.name));
    await Promise.allSettled(consumers.map(fiber=>fiber.await()));
    const ready=consumers.every(fiber=>fiber.state===FiberState.ACTIVE) &&
      Boolean(ctx.get('amadeusTsp')&&ctx.get('amadeusTasks')&&ctx.get('amadeusCatalog')&&ctx.get('amadeusShort')&&ctx.get('amadeusApi')&&ctx.get('amadeusAdmin'));
    if(result.aborted.length||result.skipped.length||failed||!ready) {
      // Never log raw HMR errors, source lines, module exports or configuration.
      debug('live.reload_failed',{aborted:result.aborted.length,skipped:result.skipped.length,failed,ready});
      return;
    }
    retry.clear();
    baseline=next;
    debug('live.reload.complete',{reloaded:result.settled.length});
  }
  function onSignal() {
    if(pending) {debug('live.reload_busy');return;}
    pending=reconcile().catch(()=>debug('live.reload_failed',{reason:'Reload could not be completed.'})).finally(()=>{pending=undefined;});
  }
  ctx.effect(()=>{
    process.on('SIGHUP',onSignal);
    debug('live.ready',{watch:false,trigger:'SIGHUP'});
    return async()=>{
      process.off('SIGHUP',onSignal);
      await pending;
    };
  });
}
