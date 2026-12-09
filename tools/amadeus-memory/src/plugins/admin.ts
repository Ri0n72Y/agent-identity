import type { Context } from 'cordis';
import type {} from '../runtime/contracts.ts';
import { createAdminApp } from '../admin/app.ts';

export const name='amadeus-admin';
export const inject=['amadeusRuntime','amadeusMemory'];

/** @summary Build authenticated Dashboard routes and read one generation of local assets. */
export async function apply(ctx:Context) {
  const {config,auth}=ctx.amadeusRuntime;
  const {tsp,tasks,short,catalog}=ctx.amadeusMemory;
  const app=await createAdminApp(config.adminPort,auth,{tsp,tasks,short,catalog});
  ctx.provide('amadeusAdmin',{fetch:(request:Request)=>app.fetch(request)});
}
