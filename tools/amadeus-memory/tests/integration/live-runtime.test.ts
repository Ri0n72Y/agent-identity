import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { Context,FiberState,type Fiber } from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';
import { dispatch } from '../../src/runtime/http.ts';
import { reconcileEntries } from '../../src/runtime/host-reload.ts';
import { readHostBuild,hostDir } from '../../src/runtime/host-build.ts';

function component(version:string) {
  return `export const name='test-admin';
export const inject=['amadeusLiveTestGate'];
export function apply(ctx) {
  const gate=ctx.amadeusLiveTestGate;
  ctx.provide('amadeusLiveTestHandler',{version:'${version}',fetch:async request=>{
    if(new URL(request.url).pathname==='/hold') {gate.entered();await gate.hold;}
    return new Response('${version}');
  }});
}`;
}

/** The actual build's native ESM entries import without starting a database or HTTP listener. */
test('completed Host build exposes the standalone entry and native Loader plugin faces',async()=>{
  const build=await readHostBuild();
  const ctx=new Context();
  const main=await import(new URL(build.host,hostDir).href);
  assert.equal(typeof main.start,'function');
  for(const name of Object.values(build.plugins)) {
    const plugin=await import(new URL(name,hostDir).href);
    assert.ok(ctx.registry.resolve(plugin.default??plugin),name);
  }
});

/** Real Loader and Fiber lifecycle, no private Node cache manipulation or mock HMR. */
test('Host replacement preserves accepted requests and stable providers, aborts invalid imports and recovers failed consumers',{timeout:30000},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'amadeus-live-'));
  const ctx=new Context();
  ctx.baseUrl=pathToFileURL(dir+'/').href;
  const hold=Promise.withResolvers<void>(),entered=Promise.withResolvers<void>();
  let oldRequest:Promise<Response>|undefined;
  let consumer:Fiber|undefined;
  async function publish(version:string,source=component(version)) {
    const file='admin-'+version+'.mjs';
    await writeFile(join(dir,file),source);
    return {admin:'./'+file};
  }
  try {
    await ctx.plugin(Loader);
    const host=await ctx.plugin({name:'test-host',apply(ctx:Context){
      ctx.provide('amadeusLiveTestGate',{hold:hold.promise,entered:()=>entered.resolve()});
      ctx.provide('amadeusApi',{fetch:()=>new Response('unchanged API')});
    }});
    assert.equal(host.state,FiberState.ACTIVE);
    assert.deepEqual(await reconcileEntries(ctx,await publish('v1')),{changed:1,ready:true});
    const initial=ctx.loader.resolve('admin').fiber!;
    assert.equal(initial.state,FiberState.ACTIVE);
    consumer=await ctx.plugin({name:'test-handler-consumer',inject:['amadeusLiveTestHandler'],apply(ctx:Context){
      const handler=ctx.get('amadeusLiveTestHandler');
      if(handler.version==='bad') throw new Error('Consumer initialization failed');
      ctx.provide('amadeusAdmin',handler);
    }});
    assert.equal(consumer.state,FiberState.ACTIVE);
    const fetchAdmin=dispatch(ctx,'amadeusAdmin'),fetchApi=dispatch(ctx,'amadeusApi');
    const api=ctx.get('amadeusApi');
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v1');
    oldRequest=Promise.resolve(fetchAdmin(new Request('http://local/hold')));
    await entered.promise;
    const v2=await publish('v2');
    assert.deepEqual(await reconcileEntries(ctx,v2),{changed:1,ready:true});
    assert.equal(initial.state,FiberState.DISPOSED);
    const next=ctx.loader.resolve('admin').fiber!;
    assert.notEqual(next,initial);
    assert.equal(next.state,FiberState.ACTIVE);
    assert.equal(consumer.state,FiberState.ACTIVE);
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v2');
    assert.equal(ctx.get('amadeusApi'),api);
    assert.equal(await (await fetchApi(new Request('http://local/'))).text(),'unchanged API');
    assert.deepEqual(await reconcileEntries(ctx,v2),{changed:0,ready:true});
    assert.equal(ctx.loader.resolve('admin').fiber,next);
    hold.resolve();
    assert.equal(await (await oldRequest).text(),'v1');

    const broken=await publish('broken','export function apply( {');
    await assert.rejects(()=>reconcileEntries(ctx,broken));
    assert.equal(ctx.loader.resolve('admin').fiber,next);
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v2');
    assert.deepEqual(await reconcileEntries(ctx,await publish('v3')),{changed:1,ready:true});
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v3');

    assert.deepEqual(await reconcileEntries(ctx,await publish('bad')),{changed:1,ready:false});
    assert.equal(consumer.state,FiberState.FAILED);
    assert.equal((await fetchAdmin(new Request('http://local/'))).status,503);
    assert.deepEqual(await reconcileEntries(ctx,await publish('v4')),{changed:1,ready:true});
    assert.equal(consumer.state,FiberState.ACTIVE);
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v4');
    assert.equal(ctx.get('amadeusApi'),api);
  } finally {
    hold.resolve();
    await oldRequest?.catch(()=>{});
    await consumer?.dispose();
    await ctx.fiber.dispose();
    await rm(dir,{recursive:true,force:true});
  }
});
