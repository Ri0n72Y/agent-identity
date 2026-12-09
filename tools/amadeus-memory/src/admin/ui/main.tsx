import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import type { ReactNode } from 'react';
import { Context } from '@deepseek-ai/cordis';
import { useStore } from 'zustand';
import { pages, type Page, type RuntimeImports } from '../client-build.ts';
import { pageRegistry } from './page-plugin.ts';
import { clientLoader } from './client-loader.ts';
import { PageOutlet } from './page-outlet.tsx';
import { Alert, IconButton, Skeleton } from './components.tsx';
import { TaskDialog, TspDialog, DraftStorageNotice } from './detail.tsx';
import { useMemoryStore } from './store.ts';
import './styles.css';

const memoryPages = ['/', '/task', '/tsp'] as const;

/** @summary Route pages and mount exactly one reusable detail dialog in the shared workspace. */
function MemoryApp({ debugOnly, client }: { debugOnly: boolean; client: Context['amadeusClient'] }) {
  const { pathname, search } = useLocation();
  const page: Page = debugOnly ? '/debug' : Object.hasOwn(pages, pathname) ? pathname as Page : '/';
  const detail = useMemoryStore(s => s.detail);
  const refresh = useMemoryStore(s => s.refresh);
  const open = useMemoryStore(s => s.openDetail);
  const reload = useMemoryStore(s => s.refreshMemory);
  const notice=useStore(client.view,s=>s.notice);
  const outlet=(path:Page)=><PageOutlet path={path} client={client} onOpen={open} refresh={refresh}/>;
  return <MemoryView page={page} debugOnly={debugOnly} onRefresh={reload}>
    {!debugOnly && !detail && <DraftStorageNotice />}
    {notice && <Alert>{notice}</Alert>}
    <Routes>
      {debugOnly ? <>
        <Route path="/debug" element={outlet('/debug')} />
        <Route path="*" element={<Navigate replace to="/debug" />} />
      </> : <>
        <Route path="/" element={outlet('/')} />
        <Route path="/short" element={<Navigate replace to={'/' + search} />} />
        <Route path="/task" element={outlet('/task')} />
        <Route path="/tsp" element={outlet('/tsp')} />
        <Route path="/debug" element={outlet('/debug')} />
        <Route path="*" element={<Navigate replace to="/" />} />
      </>}
    </Routes>
    {!debugOnly && detail && (detail.type === 'task'
      ? <TaskDialog key={detail.id} />
      : <TspDialog key={detail.id} />)}
  </MemoryView>;
}

/** @summary Persistent sidebar and route-driven workspace layout. */
function MemoryView({ page, debugOnly, onRefresh, children }: { page: Page; debugOnly: boolean; onRefresh: () => void; children: ReactNode }) {
  return <div className="shell">
    <aside className="sidebar"><div className="brand"><span className="mark" aria-hidden="true">A</span><div><strong>Amadeus</strong><small>Memory console</small></div></div>
      <nav aria-label="Memory" className="stack">
        {!debugOnly && <><p className="eyebrow">MEMORY</p>{memoryPages.map(p => <NavLink key={p} end to={p} className="nav-link">{pages[p].title}</NavLink>)}</>}
        <p className="eyebrow">SYSTEM</p><NavLink end to="/debug" className="nav-link">DEBUG Terminal</NavLink>
      </nav><p className="private">Private · Memory maintenance</p>
    </aside>
    <main><header className="page-header"><div><p className="eyebrow">MEMORY MANAGEMENT</p><h1>{pages[page].title}</h1><p className="muted">{pages[page].description}</p></div>
      {page !== '/debug' && <IconButton icon="refresh" label="刷新记忆" onClick={onRefresh}/>}
    </header>{children}</main>
  </div>;
}

const root = document.getElementById('root');
if(!root) throw new Error('Memory console root missing.');
const renderer=createRoot(root);
renderer.render(<Skeleton/>);
const debugOnly=document.body.dataset.debugOnly==='true';
const script=document.querySelector<HTMLScriptElement>('script[type="module"][src]');
async function boot() {
  if(!script) throw new Error('Missing client shell entry.');
  const ctx=new Context();
  await ctx.plugin(pageRegistry);
  const shellCss=[...new Set([...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]')].map(link=>new URL(link.href).pathname))].sort();
  const map=document.querySelector<HTMLScriptElement>('script[type="importmap"]');
  if(!map?.textContent) throw new Error('Missing shared runtime import map.');
  const {imports}=JSON.parse(map.textContent) as {imports:RuntimeImports};
  await ctx.plugin(clientLoader,{shell:new URL(script.src).pathname,shellCss,imports,debugOnly});
  const client=ctx.get('amadeusClient');
  if(!client) throw new Error('Client loader not active.');
  renderer.render(<BrowserRouter><MemoryApp debugOnly={debugOnly} client={client}/></BrowserRouter>);
}
void boot().catch(reason=>{
  console.error(reason);
  renderer.render(<Alert>客户端启动失败，请检查构建产物后手动刷新。</Alert>);
});
