import type { Context } from 'cordis';
import type {} from '../runtime/contracts.ts';
import { createApp } from '../app.ts';
import { debug } from '../debug.ts';

export const name='amadeus-api';
export const inject=['amadeusRuntime','amadeusMemory'];

/** @summary Build a complete authenticated Hono API and publish its request handler. */
export function apply(ctx:Context) {
  const {config,db}=ctx.amadeusRuntime;
  const {tsp,tasks,short,catalog}=ctx.amadeusMemory;
  const app=createApp(tsp,tasks,config.key,debug,async()=>{await db.query('RETURN 1;');},{short,catalog});
  ctx.provide('amadeusApi',{fetch:(request:Request)=>app.fetch(request)});
}
