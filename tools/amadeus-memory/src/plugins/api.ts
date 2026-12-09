import type { Context } from '@deepseek-ai/cordis';
import type {} from '../runtime/contracts.ts';
import { debugLog } from '../debug.ts';
import { createApp } from '../app.ts';

export const name='amadeus-api';
export const inject=["amadeusConfig","amadeusDatabase","amadeusTsp","amadeusTasks","amadeusShort","amadeusCatalog"];

/** @summary Publish the authenticated Hono API handler. */
export function apply(ctx:Context) {
  const db=ctx.amadeusDatabase;
  const app=createApp(ctx.amadeusTsp,ctx.amadeusTasks,ctx.amadeusConfig.key,debugLog(ctx),
    async()=>{await db.query('RETURN 1;');},{short:ctx.amadeusShort,catalog:ctx.amadeusCatalog});
  ctx.provide('amadeusApi',{fetch:(request:Request)=>app.fetch(request)});
}
