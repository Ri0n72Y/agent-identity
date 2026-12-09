import { Context,FiberState,type Fiber } from 'cordis';

// Composition only: every application resource belongs to a Cordis component.
const ctx=new Context();
const fibers:Fiber[]=[];
const live=process.env.MEMORY_LIVE==='1';
async function mount(load:()=>Promise<Fiber>) {
  const fiber=await load();
  fibers.push(fiber);
  if(fiber.state!==FiberState.ACTIVE) throw new Error('Component did not become active: '+fiber.name);
}
async function dispose() {
  // Sequential reverse order: stop the reload trigger, drain HTTP, then
  // dispose consumers and providers. Cordis owns each component's cleanup.
  let failed=false;
  for(const fiber of fibers.splice(0).reverse()) {
    try {await fiber.dispose();} catch {failed=true;}
  }
  await ctx.fiber.dispose();
  if(failed) process.exitCode=1;
}
try {
  if(live) {
    await mount(async()=>ctx.use((await import('@cordisjs/fs')).default));
    await mount(async()=>ctx.use((await import('@cordisjs/fs-node')).default));
    await mount(async()=>ctx.use((await import('@cordisjs/hmr')).default,{watch:{enabled:false,files:[],debounce:100}}));
  }
  await mount(async()=>ctx.use(await import('./plugins/config.ts')));
  await mount(async()=>ctx.use(await import('./plugins/diagnostics.ts')));
  await mount(async()=>ctx.use(await import('./plugins/database.ts')));
  await mount(async()=>ctx.use(await import('./plugins/writer.ts')));
  await mount(async()=>ctx.use(await import('./plugins/auth.ts')));
  await mount(async()=>ctx.use(await import('./plugins/tsp.ts')));
  await mount(async()=>ctx.use(await import('./plugins/task.ts')));
  await mount(async()=>ctx.use(await import('./plugins/catalog.ts')));
  await mount(async()=>ctx.use(await import('./plugins/short-memory.ts')));
  await mount(async()=>ctx.use(await import('./plugins/api.ts')));
  await mount(async()=>ctx.use(await import('./plugins/admin.ts')));
  await mount(async()=>ctx.use(await import('./plugins/http.ts')));
  if(live) await mount(async()=>ctx.use(await import('./plugins/live.ts')));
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
