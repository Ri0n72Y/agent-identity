import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FiberState, type Context } from 'cordis';
import type {} from '@cordisjs/hmr';
import { debugLog } from '../debug.ts';

const source=resolve(import.meta.dirname,'..');
const assets=resolve(source,'../dist/admin');
const adminEntry=join(source,'plugins/admin.ts');
const adminAssets=[join(assets,'memory.js'),join(assets,'memory.css'),join(source,'admin/memory.html')];

/** @summary Discover changed files for an explicit operator transaction, not module dependencies. */
async function snapshot() {
  const files=new Map<string,string>();
  async function add(path:string) {
    files.set(path,createHash('sha256').update(await readFile(path)).digest('hex'));
  }
  async function walk(dir:string) {
    for(const entry of await readdir(dir,{withFileTypes:true})) {
      const path=join(dir,entry.name);
      if(path===join(source,'admin/ui')) continue;
      if(entry.isSymbolicLink()) throw new Error('Symlinked source is not supported in live mode.');
      if(entry.isDirectory()) await walk(path);
      else if(entry.isFile() && (entry.name.endsWith('.ts')||entry.name.endsWith('.html'))) await add(path);
    }
  }
  await walk(source);
  for(const path of adminAssets.slice(0,2)) await add(path);
  return files;
}
export const name='amadeus-live';
export const inject=['std:hmr'];

/** @summary Await actual registered fibers; only explicitly retry failures left by a previous operation. */
export async function settleReload(ctx:Context,previouslyFailed:ReadonlySet<import('cordis').Fiber>) {
  const fibers=()=>[...ctx.registry.values()].flatMap(runtime=>[...runtime.fibers]);
  await Promise.allSettled(fibers().map(fiber=>fiber.await()));
  // Native update clears FAILED. Cordis resolves dependency order/reactivation.
  await Promise.allSettled(fibers().filter(fiber=>previouslyFailed.has(fiber)&&fiber.state===FiberState.FAILED)
    .map(async fiber=>fiber.update(fiber.config,true)));
  await Promise.allSettled(fibers().map(fiber=>fiber.await()));
  return fibers().every(fiber=>fiber.state===FiberState.ACTIVE);
}

/** @summary Explicit local trigger for the official HMR transaction. */
export async function apply(ctx:Context) {
  const hmr=ctx.std.hmr, log=debugLog(ctx);
  let baseline=await snapshot();
  let pending:Promise<void>|undefined;
  // Keep roots if a transaction partly commits or aborts. A subsequent revert
  // to the baseline must still invalidate the actually applied generation.
  const retry=new Set<string>();
  async function reconcile() {
    const next=await snapshot();
    const changed=[...new Set([...baseline.keys(),...next.keys()])].filter(path=>baseline.get(path)!==next.get(path));
    // Use Cordis' real static dependency closure, not an application-maintained list.
    const protectedChanges=changed.filter(path=>hmr.hostModules.has(pathToFileURL(path).href));
    if(protectedChanges.length) {
      log('live.restart_required',{files:protectedChanges.map(path=>path.slice(source.length+1)).join(',')});
      return;
    }
    const roots=new Set(retry);
    for(const path of changed) roots.add(adminAssets.includes(path)?adminEntry:path);
    const previouslyFailed=new Set([...ctx.registry.values()].flatMap(runtime=>[...runtime.fibers])
      .filter(fiber=>fiber.state===FiberState.FAILED));
    if(!roots.size&&!previouslyFailed.size) {log('live.unchanged');return;}
    log('live.reload.begin',{files:roots.size});
    for(const path of roots) retry.add(path);
    const result=await hmr.reconcile(()=>roots);
    if(result.skipped.length) {
      log('live.restart_required',{skipped:result.skipped.length});
      return;
    }
    const ready=await settleReload(ctx,previouslyFailed);
    if(result.aborted.length||!ready) {
      log('live.reload_failed',{aborted:result.aborted.length,ready});
      return;
    }
    retry.clear();
    baseline=next;
    log('live.reload.complete',{reloaded:result.settled.length});
  }
  function onSignal() {
    // This guard is for one explicit snapshot/acknowledgement operation and
    // graceful shutdown; Cordis itself serializes HMR transactions.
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
