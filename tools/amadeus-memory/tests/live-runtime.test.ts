import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { Context,FiberState,type Fiber } from 'cordis';
import Fs from '@cordisjs/fs';
import NodeFs from '@cordisjs/fs-node';
import Hmr from '@cordisjs/hmr';
import { dispatch } from '../src/runtime/http.ts';
import { settleReload } from '../src/plugins/live.ts';
import { fileURLToPath } from 'node:url';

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

/** @summary Verify the actual Cordis module replacement boundary, not a mocked reload. */
test('HMR preserves host dependencies and accepted requests, aborts invalid imports and recovers failed consumers', {timeout:30000}, async()=>{
  const dir=await mkdtemp(join(tmpdir(),'amadeus-live-'));
  const file=join(dir,'admin.mjs');
  const ctx=new Context();
  const hold=Promise.withResolvers<void>(), entered=Promise.withResolvers<void>();
  const host=await ctx.use({name:'test-host',apply(ctx:Context){
    ctx.provide('amadeusLiveTestGate',{hold:hold.promise,entered:()=>entered.resolve()});
    ctx.provide('amadeusApi',{fetch:()=>new Response('unchanged API')});
  }});
  const fs=await ctx.use(Fs);
  const nodeFs=await ctx.use(NodeFs);
  const hmrFiber=await ctx.use(Hmr,{watch:{enabled:false,files:[],debounce:100}});
  const hmr=ctx.std.hmr;
  let admin:Fiber|undefined;
  let consumer:Fiber|undefined;
  let oldRequest:Promise<Response>|undefined;
  try {
    assert.ok(hmr);
    const protectedUrl=new URL('../src/runtime/http.ts',import.meta.url);
    assert.ok(hmr.hostModules.has(protectedUrl.href));
    const protectedResult=await hmr.reconcile(()=>[fileURLToPath(protectedUrl)]);
    assert.equal(protectedResult.settled.length,0);
    assert.ok(protectedResult.skipped.length>0);
    await writeFile(file,component('v1'));
    admin=await ctx.use(await import(pathToFileURL(file).href));
    assert.equal(admin.state,FiberState.ACTIVE);
    consumer=await ctx.use({name:'test-handler-consumer',inject:['amadeusLiveTestHandler'],apply(ctx:Context){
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
    await writeFile(file,component('v2'));
    const updated=await hmr.reconcile(()=>[file]);
    assert.equal(updated.aborted.length,0);
    assert.equal(updated.skipped.length,0);
    assert.ok(updated.settled.length>0);
    await consumer.await();
    assert.equal(consumer.state,FiberState.ACTIVE);
    assert.equal(admin.state,FiberState.ACTIVE);
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v2');
    assert.equal(ctx.get('amadeusApi'),api);
    assert.equal(await (await fetchApi(new Request('http://local/'))).text(),'unchanged API');
    hold.resolve();
    assert.equal(await (await oldRequest).text(),'v1');

    await writeFile(file,'export function apply( {');
    const aborted=await hmr.reconcile(()=>[file]);
    assert.ok(aborted.aborted.length>0);
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v2');
    await writeFile(file,component('v3'));
    const recovered=await hmr.reconcile(()=>[file]);
    assert.equal(recovered.aborted.length,0);
    await consumer.await();
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v3');

    await writeFile(file,component('bad'));
    await hmr.reconcile(()=>[file]);
    assert.equal(await settleReload(ctx,new Set()),false);
    assert.equal(consumer.state,FiberState.FAILED);
    assert.equal((await fetchAdmin(new Request('http://local/'))).status,503);
    await writeFile(file,component('v4'));
    const previouslyFailed=new Set([consumer]);
    await hmr.reconcile(()=>[file]);
    assert.equal(await settleReload(ctx,previouslyFailed),true);
    assert.equal(consumer.state,FiberState.ACTIVE);
    assert.equal(await (await fetchAdmin(new Request('http://local/'))).text(),'v4');
    assert.equal(ctx.get('amadeusApi'),api);
  } finally {
    hold.resolve();
    await oldRequest?.catch(()=>{});
    await consumer?.dispose();
    await admin?.dispose();
    await hmrFiber.dispose();
    await nodeFs.dispose();
    await fs.dispose();
    await host.dispose();
    await rm(dir,{recursive:true,force:true});
  }
});
