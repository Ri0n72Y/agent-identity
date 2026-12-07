import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { MemoryRef } from '../../short-memory/protocol.ts';
import { Button } from './components.tsx';
import { TspPage, TaskPage, ShortPage } from './pages.tsx';
import { RecordDetail } from './detail.tsx';
import './styles.css';

const pages = {
  tsp: { title:'TSP List', description:'原子经历 · 按分配顺序浏览，事件时间以记录 Metadata 为准。', component:TspPage },
  short: { title:'Short Memory', description:'近期记忆索引 · 查看摘要和待整理经历，按需展开来源。', component:ShortPage },
  task: { title:'Task Memory', description:'任务级劳动摘要 · 按需追溯与整理。', component:TaskPage },
};
type Page = keyof typeof pages;

/** @summary Own page navigation, refresh and the single active detail. */
function MemoryApp() {
  const [page,setPage] = useState<Page>('tsp');
  const [refresh,setRefresh] = useState(0);
  const [detail,setDetail] = useState<MemoryRef|null>(null);
  const PageComponent = pages[page].component;
  return <MemoryView page={page} onNavigate={setPage} onRefresh={() => setRefresh(n => n+1)}>
    <PageComponent key={page + ':' + refresh} onOpen={setDetail} />
    {detail && <RecordDetail key={detail.type + ':' + detail.id} reference={detail} onOpen={setDetail}
      onClose={() => setDetail(null)} onSaved={() => { setDetail(null); setRefresh(n => n+1); }} />}
  </MemoryView>;
}

type MemoryViewProps = { page: Page; onNavigate: (page: Page) => void; onRefresh: () => void; children: import('react').ReactNode };
/** @summary Persistent sidebar and responsive workspace layout. */
function MemoryView({ page, onNavigate, onRefresh, children }: MemoryViewProps) {
  return <div className="shell">
    <aside className="sidebar"><div className="brand"><span className="mark" aria-hidden="true">A</span><div><strong>Amadeus</strong><small>Memory console</small></div></div>
      <nav aria-label="Memory" className="stack"><p className="eyebrow">MEMORY</p>
        {(Object.keys(pages) as Page[]).map(p => <Button key={p} variant={p === page ? 'outline' : 'ghost'} aria-current={p === page ? 'page' : undefined} onClick={() => onNavigate(p)}>{pages[p].title}</Button>)}
        <p className="eyebrow">SYSTEM</p><a className="nav-link" href="/debug">DEBUG Terminal ↗</a>
      </nav><p className="private">Private · Memory maintenance</p>
    </aside>
    <main><header className="page-header"><div><p className="eyebrow">MEMORY MANAGEMENT</p><h1>{pages[page].title}</h1><p className="muted">{pages[page].description}</p></div><Button variant="outline" onClick={onRefresh}>刷新</Button></header>
      {children}
    </main>
  </div>;
}

const root = document.getElementById('root');
if(!root) throw new Error('Memory console root missing.');
createRoot(root).render(<MemoryApp />);
