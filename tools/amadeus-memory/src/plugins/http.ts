import { Context } from '@deepseek-ai/cordis';
import type {} from '../runtime/contracts.ts';
import { serve } from '@hono/node-server';
import { dispatch } from '../runtime/http.ts';
import { debugLog } from '../debug.ts';

export const name='amadeus-http';
// Deliberately NOT injecting API/admin: a route replacement must not rebind sockets.
export const inject=['amadeusConfig','amadeusAuth'];

/** @summary Bind a listener as a Cordis effect; its disposer waits for accepted requests. */
async function bind(ctx:Context,options:Parameters<typeof serve>[0],onListening:(port:number)=>void) {
  await ctx.effect(async()=>{
    const ready=Promise.withResolvers<number>();
    const server=serve(options,info=>ready.resolve(info.port));
    const onError=(error:Error)=>ready.reject(error);
    server.once('error',onError);
    const close=()=>new Promise<void>((resolve,reject)=>{
      server.close(error=>error && (error as NodeJS.ErrnoException).code!=='ERR_SERVER_NOT_RUNNING'?reject(error):resolve());
    });
    try {
      const port=await ready.promise;
      server.off('error',onError);
      onListening(port);
      return close;
    } catch(error) {
      await close();
      throw error;
    }
  });
}

/** @summary Own both HTTP listeners; resolve current handlers without subscribing to their lifecycles. */
export async function apply(ctx:Context) {
  const {host,port,adminPort}=ctx.amadeusConfig;
  const auth=ctx.amadeusAuth, debug=debugLog(ctx);
  const root=ctx[Context.root];
  await bind(ctx,{fetch:dispatch(root,'amadeusApi'),hostname:host,port},port=>{
    debug('service.listening',{host,port});
  });
  await bind(ctx,{fetch:dispatch(root,'amadeusAdmin'),hostname:host,port:adminPort},port=>{
    const origin='http://127.0.0.1:'+port;
    debug('admin.listening',{url:origin});
    console.log('Dashboard authorization: '+origin+'/?token='+auth.token);
    if(auth.publicOrigin) console.log('Dashboard authorization: '+auth.publicOrigin+'/?token='+auth.token);
    if(auth.lanOrigin) console.log('Dashboard authorization: '+auth.lanOrigin+'/?token='+auth.lanToken);
  });
}
