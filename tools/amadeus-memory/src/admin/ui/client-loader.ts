import type { Context, Fiber, Plugin } from '@deepseek-ai/cordis';
import { isClientBuild, runtimeEntries, type RuntimeImports, type ClientBuild, type Page } from '../client-build.ts';
import type {} from './page-plugin.ts';

type Client = { view:Context['amadeusPages']['view']; ensure(path: Page, retry?: boolean): Promise<void> };
declare module '@deepseek-ai/cordis' {
  interface Context { amadeusClient: Client }
}
type Config = { shell: string; shellCss: string[]; imports: RuntimeImports; debugOnly: boolean };
type Loaded = { url: string; fiber: Fiber };

/** Browser-native ESM resolves code. Cordis alone owns plugin lifetimes. */
export const clientLoader = {
  name:'amadeus-client-loader',
  inject:['amadeusPages'],
  apply(ctx: Context, config: Config) {
    const pageView=ctx.amadeusPages.view;
    const abort=new AbortController();
    const loaded=new Map<Page,Loaded>();
    const requested=new Set<Page>();
    const failed=new Map<Page,string>();
    let build: ClientBuild | undefined;
    let queue=Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | undefined;

    function error(path:Page,message:string) {
      pageView.setState(s=>(s.errors[path]??'')===message?s:({errors:{...s.errors,[path]:message}}));
    }
    function serial(work:()=>Promise<void>) {
      const next=queue.then(async()=>{if(!abort.signal.aborted) await work();});
      queue=next.catch(reason=>{if(!abort.signal.aborted) ctx.logger.error(reason);});
      return queue;
    }

    async function replace(path:Page) {
      const url=build?.pages[path];
      const old=loaded.get(path);
      if(!url) return;
      if(old?.url===url) {failed.delete(path);error(path,'');return;}
      if(failed.get(path)===url) return;
      // Fetch/link/evaluate before touching the working fiber, as in DSH.
      let plugin: Plugin;
      try {
        const mod=await import(/* @vite-ignore */ url);
        if(typeof mod.default?.apply!=='function') throw new Error('Invalid page plugin.');
        plugin=mod.default;
      } catch {
        failed.set(path,url);
        error(path,'页面插件加载失败；已运行的版本保持不变。若重试仍失败，请等待新版本，或保存草稿后手动刷新页面。');
        return;
      }
      if(abort.signal.aborted) return;
      let fiber: Fiber | undefined;
      try {
        if(old) {
          await old.fiber.dispose();
          loaded.delete(path);
        }
        if(abort.signal.aborted) return;
        // Alpha Cordis no longer has registry.replace(). Use native disposal
        // and ctx.plugin; its service injection owns dependency cascades.
        fiber=ctx.plugin(plugin,{});
        await fiber.await();
        if(!pageView.getState().entries[path]) throw new Error('Page plugin did not register.');
        loaded.set(path,{url,fiber});
        failed.delete(path);
        error(path,'');
      } catch(reason) {
        if(fiber) await fiber.dispose();
        loaded.delete(path);
        failed.set(path,url);
        error(path,'页面插件激活失败；其他页面不受影响。可重试或等待下一版本。');
        if(!abort.signal.aborted) ctx.logger.error(reason);
      }
    }

    async function reconcile() {
      try {
        const response=await fetch('/client-plugins',{cache:'no-store',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(5000)])});
        if(!response.ok) throw new Error('Client build unavailable');
        const next:unknown=await response.json();
        if(!isClientBuild(next)) throw new Error('Invalid client build');
        if(abort.signal.aborted) return;
        // Shell entry hash includes its static import closure. Do not mix
        // incompatible React/Cordis/Store generations in the same document.
        if(next.shell!==config.shell || [...next.shellCss].sort().join('\n')!==config.shellCss.join('\n') ||
          Object.keys(runtimeEntries).some(key=>next.imports[key as keyof RuntimeImports]!==config.imports[key as keyof RuntimeImports])) {
          pageView.setState({notice:'应用基础模块已更新。当前界面继续使用原版本；保存草稿后可手动刷新。'});
        } else {
          build=next;
          pageView.setState({notice:''});
        }
      } catch {
        if(!abort.signal.aborted) pageView.setState({notice:'暂时无法获取插件更新；已加载页面继续运行。'});
      }
      // Keep the previous compatible graph, including not-yet-visited pages.
      for(const path of requested) {
        if(abort.signal.aborted) return;
        await replace(path);
      }
    }

    const ensure:Client['ensure']=(path,retry=false)=>{
      if(config.debugOnly && path!=='/debug') return Promise.resolve();
      requested.add(path);
      return serial(async()=>{
        if(retry) failed.delete(path);
        if(!build || retry) await reconcile();
        else await replace(path);
      });
    };
    ctx.provide('amadeusClient',{view:pageView,ensure});
    ctx.effect(()=>{
      async function poll() {
        await serial(reconcile);
        if(!abort.signal.aborted) timer=setTimeout(poll,2000);
      }
      void poll();
      return ()=>{abort.abort();clearTimeout(timer);};
    });
  },
};
