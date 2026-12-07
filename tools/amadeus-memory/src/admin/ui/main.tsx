import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import type { ReactNode } from 'react';
import { Button } from './components.tsx';
import { TspPage, TaskPage, ShortPage } from './pages.tsx';
import { TaskDialog, TspDialog } from './detail.tsx';
import { DebugTerminal } from './terminal.tsx';
import { useMemoryStore } from './store.ts';
import './styles.css';

const pages = {
  '/': { title:'Short Memory', description:'近期记忆 · 只读索引与待整理经历，按需展开原始记录。' },
  '/task': { title:'Task List', description:'任务级劳动摘要 · 查看、编辑与追溯。' },
  '/tsp': { title:'TSP List', description:'原子经历 · 筛选、分页、查看与编辑。' },
  '/debug': { title:'DEBUG Terminal', description:'Local diagnostics · Read-only · Last 500 events on server.' },
};
type Page = keyof typeof pages;
const memoryPages = ['/', '/task', '/tsp'] as const;

/** @summary Route pages and mount exactly one reusable detail dialog in the shared workspace. */
function MemoryApp({ debugOnly }: { debugOnly: boolean }) {
  const { pathname, search } = useLocation();
  const page: Page = debugOnly ? '/debug' : Object.hasOwn(pages, pathname) ? pathname as Page : '/';
  const detail = useMemoryStore(s => s.detail);
  const refresh = useMemoryStore(s => s.refresh);
  const open = useMemoryStore(s => s.openDetail);
  const close = useMemoryStore(s => s.closeDetail);
  const saved = useMemoryStore(s => s.savedDetail);
  const reload = useMemoryStore(s => s.refreshMemory);
  return <MemoryView page={page} debugOnly={debugOnly} onRefresh={reload}>
    <Routes>
      {debugOnly ? <>
        <Route path="/debug" element={<DebugTerminal />} />
        <Route path="*" element={<Navigate replace to="/debug" />} />
      </> : <>
        <Route path="/" element={<ShortPage onOpen={open} refresh={refresh} />} />
        <Route path="/short" element={<Navigate replace to={'/' + search} />} />
        <Route path="/task" element={<TaskPage onOpen={open} refresh={refresh} />} />
        <Route path="/tsp" element={<TspPage onOpen={open} refresh={refresh} />} />
        <Route path="/debug" element={<DebugTerminal />} />
        <Route path="*" element={<Navigate replace to="/" />} />
      </>}
    </Routes>
    {!debugOnly && detail && (detail.type === 'task'
      ? <TaskDialog key={detail.id} id={detail.id} onClose={close} onSaved={saved} onSourceSaved={reload} />
      : <TspDialog key={detail.id} id={detail.id} onClose={close} onSaved={saved} />)}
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
