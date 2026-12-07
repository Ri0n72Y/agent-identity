import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import type { ReactNode } from 'react';
import { Button } from './components.tsx';
import { TspPage, TaskPage, ShortPage } from './pages.tsx';
import { RecordDetail } from './detail.tsx';
import { DebugTerminal } from './terminal.tsx';
import { useMemoryStore } from './store.ts';
import './styles.css';

const pages = {
  '/': { title:'TSP List', description:'原子经历 · 按分配顺序浏览，事件时间以记录 Metadata 为准。' },
  '/short': { title:'Short Memory', description:'近期记忆索引 · 查看摘要和待整理经历，按需展开来源。' },
  '/task': { title:'Task Memory', description:'任务级劳动摘要 · 按需追溯与整理。' },
  '/debug': { title:'DEBUG Terminal', description:'Local diagnostics · Read-only · Last 500 events on server.' },
};
type Page = keyof typeof pages;
const memoryPages = ['/', '/short', '/task'] as const;

/** @summary Route the private workspace and connect cross-page selection and refresh state. */
function MemoryApp({ debugOnly }: { debugOnly: boolean }) {
  const { pathname } = useLocation();
  const page: Page = debugOnly ? '/debug' : Object.hasOwn(pages, pathname) ? pathname as Page : '/';
  const detail = useMemoryStore(s => s.detail);
  const refresh = useMemoryStore(s => s.refresh);
  const open = useMemoryStore(s => s.openDetail);
  const close = useMemoryStore(s => s.closeDetail);
  const saved = useMemoryStore(s => s.savedTask);
  const reload = useMemoryStore(s => s.refreshMemory);
  return <MemoryView page={page} debugOnly={debugOnly} onRefresh={reload}>
    <Routes>
      {debugOnly ? <>
        <Route path="/debug" element={<DebugTerminal />} />
        <Route path="*" element={<Navigate replace to="/debug" />} />
      </> : <>
        <Route path="/" element={<TspPage key={'tsp:'+refresh} onOpen={open} />} />
        <Route path="/short" element={<ShortPage key={'short:'+refresh} onOpen={open} />} />
        <Route path="/task" element={<TaskPage key={'task:'+refresh} onOpen={open} />} />
        <Route path="/debug" element={<DebugTerminal />} />
        <Route path="*" element={<Navigate replace to="/" />} />
      </>}
    </Routes>
    {detail && !debugOnly && <RecordDetail key={detail.type + ':' + detail.id} reference={detail} onOpen={open} onClose={close} onSaved={saved} />}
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
      {page !== '/debug' && <Button variant="outline" onClick={onRefresh}>刷新</Button>}
    </header>{children}</main>
  </div>;
}

const root = document.getElementById('root');
if(!root) throw new Error('Memory console root missing.');
createRoot(root).render(<BrowserRouter><MemoryApp debugOnly={document.body.dataset.debugOnly === 'true'} /></BrowserRouter>);
