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

function component(version:string) {
  return `export const name='test-admin';
export const inject=['amadeusLiveTestGate'];
export function apply(ctx) {
  const gate=ctx.amadeusLiveTestGate;
  ctx.provide('amadeusLiveTestHandler',{fetch:async request=>{
    if(new URL(request.url).pathname==='/hold') {gate.entered();await gate.hold;}
    return new Response('${version}');
  }});
}`;
}

/** @summary Verify the actual Cordis module replacement boundary, not a mocked reload. */
test('HMR replaces a handler without replacing its caller or accepted request, and aborts invalid imports', {timeout:30000}, async()=>{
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
  const hmr=ctx.get('std:hmr');
  let admin:Fiber|undefined;
  let consumer:Fiber|undefined;
  let oldRequest:Promise<Response>|undefined;
  try {
    assert.ok(hmr);
    await writeFile(file,component('v1'));
    admin=await ctx.use(await import(pathToFileURL(file).href));
    assert.equal(admin.state,FiberState.ACTIVE);
    consumer=await ctx.use({name:'test-handler-consumer',inject:['amadeusLiveTestHandler'],apply(ctx:Context){
      ctx.provide('amadeusAdmin',ctx.get('amadeusLiveTestHandler'));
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
