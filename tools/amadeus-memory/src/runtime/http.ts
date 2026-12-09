import type { Context } from '@deepseek-ai/cordis';
import type {} from './contracts.ts';

/** @summary Resolve the current active handler once per request; fail closed while it is unavailable. */
export function dispatch(ctx:Context,service:'amadeusApi'|'amadeusAdmin') {
  return (request:Request):Response|Promise<Response>=>{
    const handler=ctx.get(service);
    if(!handler) return new Response('Service temporarily unavailable',{status:503,headers:{'Cache-Control':'no-store','Retry-After':'1'}});
    // The old Hono instance owns already dispatched requests. It captures
    // plain functions and host resources, not a context read after an await.
    return handler.fetch(request);
  };
}
