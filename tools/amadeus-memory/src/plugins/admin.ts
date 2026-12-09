import type { Context } from '@deepseek-ai/cordis';
import type {} from '../runtime/contracts.ts';
import { createAdminApp } from '../admin/app.ts';
import { createDiagnostics } from '../debug.ts';

export const name='amadeus-admin';
export const inject=["amadeusConfig","amadeusAuth","amadeusTsp","amadeusTasks","amadeusShort","amadeusCatalog"];

/** @summary Publish the independently authenticated Dashboard handler. */
export async function apply(ctx:Context) {
  const app=await createAdminApp(ctx.amadeusConfig.adminPort,ctx.amadeusAuth,{
    tsp:ctx.amadeusTsp,tasks:ctx.amadeusTasks,short:ctx.amadeusShort,catalog:ctx.amadeusCatalog,
  },createDiagnostics(ctx));
  ctx.provide('amadeusAdmin',{fetch:(request:Request)=>app.fetch(request)});
}
