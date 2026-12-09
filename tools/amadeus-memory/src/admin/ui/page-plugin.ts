import type { Context } from '@deepseek-ai/cordis';
import type { ComponentType } from 'react';
import { createStore } from 'zustand/vanilla';
import type { Page } from '../client-build.ts';
import type { PageProps } from './pages/shared.tsx';

type PageEntry = { component: ComponentType<PageProps>; incarnation: number };
type View = {
  entries: Partial<Record<Page,PageEntry>>;
  errors: Partial<Record<Page,string>>;
  notice: string;
};
export const pageView = createStore<View>(() => ({ entries:{}, errors:{}, notice:'' }));

type Pages = { register(path: Page, component: ComponentType<PageProps>): () => void };
declare module '@deepseek-ai/cordis' {
  interface Context { amadeusPages: Pages }
}

/** UI adapter only: native Cordis effects own registration and removal. */
export const pageRegistry = {
  name:'amadeus-pages',
  apply(ctx: Context) {
    let incarnation=0;
    ctx.provide('amadeusPages', {
      register(path,component) {
        if(pageView.getState().entries[path]) throw new Error('Page already registered: '+path);
        const entry={component,incarnation:++incarnation};
        pageView.setState(s=>({entries:{...s.entries,[path]:entry}}));
        return () => pageView.setState(s=>{
          if(s.entries[path]!==entry) return s;
          const entries={...s.entries}; delete entries[path];
          return {entries};
        });
      },
    });
  },
};

/** A feature entry has no root Context or renderer ownership. */
export function definePage(path: Page, component: ComponentType<PageProps>, css?: string) {
  return {
    name:'amadeus-page:'+path,
    inject:['amadeusPages'],
    apply(ctx: Context) {
      ctx.effect(() => {
        const unregister=ctx.amadeusPages.register(path,component);
        const style=css ? document.createElement('style') : undefined;
        if(style) {style.textContent=css!;document.head.append(style);}
        return () => {style?.remove();unregister();};
      });
    },
  };
}
