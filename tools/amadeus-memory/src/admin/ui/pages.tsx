import { useCallback, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { GetShortMemory } from '../../short-memory/protocol.ts';
import { post, useRead } from './api.ts';
import type { ReadState } from './api.ts';
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Field, FieldGroup, FieldLabel, Input, Select, Skeleton } from './components.tsx';
import { TaskCard, TurnCard } from './records.tsx';
import type { OpenRecord } from './records.tsx';

type PageProps = { onOpen: OpenRecord };
type Cursor = string | null;
type Criteria = { project: string; source: string; sessionId: string; from: string; to: string };
const emptyCriteria: Criteria = { project: '', source: '', sessionId: '', from: '', to: '' };
const filterLabels: [keyof Criteria, string][] = [['project','项目'],['source','来源'],['sessionId','Session ID'],['from','起始日期（UTC）'],['to','截止日期（UTC，不含）']];

/** @summary Shared cursor stack for the two paginated record lists. */
function usePagination() {
  const [stack, setStack] = useState<Cursor[]>([null]);
  return { cursor: stack.at(-1) ?? null, page: stack.length,
    reset: () => setStack([null]),
    prev: () => setStack(s => s.length > 1 ? s.slice(0,-1) : s),
    next: (cursor: string) => setStack(s => [...s, cursor]) };
}
function Pagination({ page, next, disabled, onPrev, onNext }: { page: number; next: Cursor; disabled: boolean; onPrev: () => void; onNext: (id: string) => void }) {
  return <nav className="pagination" aria-label="分页"><Button variant="outline" disabled={disabled || page === 1} onClick={onPrev}>上一页</Button>
    <span className="muted">第 {page} 页</span>
    <Button variant="outline" disabled={disabled || !next} onClick={() => { if (next) onNext(next); }}>下一页</Button></nav>;
}
function ReadResult<T>({ state, children }: { state: ReadState<T>; children: (data: T) => ReactNode }) {
  if (state.loading) return <Skeleton />;
  if (state.error) return <Alert>{state.error}</Alert>;
  return state.data === undefined ? <Empty>没有记录</Empty> : children(state.data);
}

/** @summary Apply TSP metadata filters and read pages through the catalog endpoint. */
export function TspPage({ onOpen }: PageProps) {
  const [criteria, setCriteria] = useState(emptyCriteria);
  const [draft, setDraft] = useState(emptyCriteria);
  const [error, setError] = useState('');
  const paging = usePagination();
  const load = useCallback((signal: AbortSignal) => post('/memory/tsp/list', {
    ...Object.fromEntries(Object.entries(criteria).filter(([,v]) => v).map(([k,v]) => [k, k === 'from' || k === 'to' ? v + 'T00:00:00Z' : v])),
    limit: 10, ...(paging.cursor ? { beforeTurnId: paging.cursor } : {}),
  }, signal), [criteria, paging.cursor]);
  const state = useRead(load);
  function apply(event: FormEvent) {
    event.preventDefault();
    const cleaned = Object.fromEntries(Object.entries(draft).map(([k,v]) => [k,v.trim()])) as Criteria;
    if (cleaned.from && cleaned.to && cleaned.from >= cleaned.to) { setError('起始日期必须早于截止日期。'); return; }
    setError(''); paging.reset(); setCriteria(cleaned);
  }
  return <TspPageView draft={draft} error={error} onChange={(k,v) => setDraft(d => ({ ...d, [k]: v }))}
    onApply={apply} onClear={() => { setDraft(emptyCriteria); setCriteria(emptyCriteria); setError(''); paging.reset(); }}>
    <ReadResult state={state}>{data => <>
      <p className="muted">本页 {data.records.length} 条记录</p>
      {data.records.length ? data.records.map(r => <TurnCard key={r.turnId} record={r} onOpen={onOpen} />) : <Empty>没有符合条件的 TSP。</Empty>}
    </>}</ReadResult>
    <Pagination page={paging.page} next={state.data?.nextBeforeTurnId ?? null} disabled={state.loading} onPrev={paging.prev} onNext={paging.next} />
  </TspPageView>;
}

type TspPageViewProps = {
  draft: Criteria; error: string; onChange: (field: keyof Criteria, value: string) => void;
  onApply: (event: FormEvent) => void; onClear: () => void; children: ReactNode;
};
/** @summary TSP filter controls and result layout. */
function TspPageView({ draft, error, onChange, onApply, onClear, children }: TspPageViewProps) {
  return <div className="stack">
    <Card><CardContent><form onSubmit={onApply}>
      <FieldGroup className="filter-fields">
        {filterLabels.map(([key,label]) => <Field key={key} data-invalid={Boolean(error) && (key === 'from' || key === 'to')}>
          <FieldLabel htmlFor={'filter-' + key}>{label}</FieldLabel>
          <Input id={'filter-' + key} type={key === 'from' || key === 'to' ? 'date' : 'text'} value={draft[key]}
            aria-invalid={Boolean(error) && (key === 'from' || key === 'to')} onChange={e => onChange(key,e.target.value)} />
        </Field>)}
        <div className="actions"><Button type="submit">筛选</Button><Button variant="outline" onClick={onClear}>清除</Button></div>
      </FieldGroup>
      {error && <Alert>{error}</Alert>}
    </form></CardContent></Card>
    {children}
  </div>;
}

/** @summary Browse tasks by cursor without expanding their original records. */
export function TaskPage({ onOpen }: PageProps) {
  const paging = usePagination();
  const load = useCallback((signal: AbortSignal) => post('/task/list', { limit: 10, ...(paging.cursor ? { afterTaskId: paging.cursor } : {}) }, signal), [paging.cursor]);
  const state = useRead(load);
  return <div className="stack">
    <ReadResult state={state}>{data => <>
      <p className="muted">本页 {data.records.length} 个任务 · UUID 顺序</p>
      {data.records.length ? data.records.map(r => <TaskCard key={r.taskId} record={r} onOpen={onOpen} />) : <Empty>尚无 Task。</Empty>}
    </>}</ReadResult>
    <Pagination page={paging.page} next={state.data?.nextAfterTaskId ?? null} disabled={state.loading} onPrev={paging.prev} onNext={paging.next} />
  </div>;
}

/** @summary Read the same Short Memory view used by agents and open individual references. */
export function ShortPage({ onOpen }: PageProps) {
  const [view, setView] = useState<GetShortMemory['view']>('project');
  const load = useCallback((signal: AbortSignal) => post('/short-memory/get', { view, pendingLimit: 20 }, signal), [view]);
  const state = useRead(load);
  return <div className="stack">
    <Field className="short-filter"><FieldLabel htmlFor="short-view">显示方式</FieldLabel>
      <Select id="short-view" value={view} onChange={e => setView(e.target.value as GetShortMemory['view'])}>
        <option value="project">按项目</option><option value="time">按时间</option><option value="index">原始索引</option>
      </Select>
    </Field>
    <ReadResult state={state}>{data => <>
      <Card><CardHeader><CardTitle>当前索引</CardTitle><p className="muted">Revision {data.revision} · 已处理至 {data.throughTurnId ?? '尚未整理'}</p></CardHeader>
        <CardContent><pre>{'document' in data ? data.document : JSON.stringify({ revision: data.revision, throughTurnId: data.throughTurnId, entries: data.entries },null,2)}</pre></CardContent></Card>
      {data.entries.length > 0 && <Card><CardHeader><CardTitle>展开来源 <Badge>{data.entries.length}</Badge></CardTitle></CardHeader>
        <CardContent className="reference-list">{data.entries.map(ref => <Button key={ref.type + ref.id} variant="outline" onClick={() => onOpen(ref)}>{ref.type} · {ref.id}</Button>)}</CardContent></Card>}
      <h2>待整理经历 <Badge>{data.pending.more ? '还有更多' : '当前批次'}</Badge></h2>
      {data.pending.records.length ? data.pending.records.map(r => <TurnCard key={r.turnId} record={r} onOpen={onOpen} />) : <Empty>当前没有待整理的新增 TSP。</Empty>}
    </>}</ReadResult>
  </div>;
}
