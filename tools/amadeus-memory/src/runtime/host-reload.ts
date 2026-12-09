import { FiberState,type Context,type Fiber } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/cordis-plugin-loader';

/** Wait for native dependency cascades, retry only previously failed fibers. */
export async function settleReload(ctx:Context,previouslyFailed:ReadonlySet<Fiber>) {
  const fibers=()=>[...ctx.registry.values()].flatMap(runtime=>[...runtime.fibers]);
  await ctx.loader.await();
  await Promise.allSettled(fibers().map(fiber=>fiber.await()));
  await Promise.allSettled(fibers().filter(fiber=>previouslyFailed.has(fiber)&&fiber.state===FiberState.FAILED)
    .map(async fiber=>fiber.update(fiber.rawConfig,true)));
  await ctx.loader.await();
  await Promise.allSettled(fibers().map(fiber=>fiber.await()));
  return fibers().every(fiber=>fiber.state===FiberState.ACTIVE);
}

/**
 * Reconcile the completed build's entry URLs via native Loader.
 * Native ESM supplies module identity and the build graph supplies versions.
 * The application maintains neither a module cache nor a dependency graph.
 */
export async function reconcileEntries(ctx:Context,desired:Readonly<Record<string,string>>) {
  const loader=ctx.loader;
  const existing=new Map([...loader.entries()].map(entry=>[entry.id,entry]));
  const changed=Object.entries(desired).filter(([id,name])=>{
    const entry=existing.get(id);
    return !entry?.fiber||entry.options.name!==name||entry.fiber.uid===null;
  });
  const failed=new Set([...ctx.registry.values()].flatMap(runtime=>[...runtime.fibers])
    .filter(fiber=>fiber.state===FiberState.FAILED));
  // Resolve and evaluate every replacement before removing any working entry.
  // Imports do not own application resources; apply()/effects do.
  for(const [,name] of changed) {
    const plugin=loader.unwrapExports(await loader.import(name));
    if(!ctx.registry.resolve(plugin)) throw new Error('Invalid Host plugin: '+name);
  }
  const removed:Fiber[]=[];
  for(const [id] of changed) {
    const entry=existing.get(id);
    if(!entry) continue;
    if(entry.fiber) removed.push(entry.fiber);
    loader.remove(id);
  }
  // Loader.remove initiates native disposal. Wait for all removed fibers,
  // including native dependent cleanup, before provisioning replacements.
  await Promise.allSettled(removed.map(fiber=>fiber.await()));
  if(removed.some(fiber=>fiber.state!==FiberState.DISPOSED))
    throw new Error('Host plugin disposal did not settle.');
  for(const [id,name] of changed) {
    const options={id,name};
    await loader.create(options);
  }
  const ready=await settleReload(ctx,failed);
  const entries=new Map([...loader.entries()].map(entry=>[entry.id,entry]));
  return {changed:changed.length,ready:ready&&Object.entries(desired).every(([id,name])=>{
    const entry=entries.get(id);
    return entry?.options.name===name&&entry.fiber?.state===FiberState.ACTIVE;
  })};
}
