import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { FormEvent, ReactNode } from 'react';
import { post, useRead } from './api.ts';
import type { ReadState } from './api.ts';
import { Alert, Badge, IconButton, Card, CardContent, CardHeader, CardTitle, Empty, Field, FieldGroup, FieldLabel, Input, Select, Skeleton } from './components.tsx';
import { TaskCard, TurnCard } from './records.tsx';
import type { OpenRecord } from './records.tsx';
import type { SortOrder } from '../../short-memory/protocol.ts';

type PageProps = { onOpen: OpenRecord; refresh: number };
type Cursor = string | null;
type Criteria = { project: string; source: string; sessionId: string; from: string; to: string };
const readOrder=(value:string|null):SortOrder=>value==='asc'?'asc':'desc';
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
  return <nav className="pagination" aria-label="分页"><IconButton icon="previous" label="上一页" disabled={disabled || page === 1} onClick={onPrev}/>
    <span className="muted">第 {page} 页</span>
    <IconButton icon="next" label="下一页" disabled={disabled || !next} onClick={() => { if (next) onNext(next); }}/></nav>;
}
/** @summary Explicit time-order selection; the caller owns the applied URL and pagination. */
function TimeOrder({order,onChange}:{order:SortOrder;onChange:(order:SortOrder)=>void}) {
  return <Select aria-label="时间排序" className="time-order" value={order} onChange={e=>onChange(readOrder(e.target.value))}><option value="desc">时间倒序</option><option value="asc">时间正序</option></Select>;
}
function ReadResult<T>({ state, children }: { state: ReadState<T>; children: (data: T) => ReactNode }) {
  if (state.loading) return <Skeleton />;
  if (state.error) return <Alert>{state.error}</Alert>;
  return state.data === undefined ? <Empty>没有记录</Empty> : children(state.data);
}

/** @summary Derive applied TSP filters from the URL, including back/forward navigation. */
export function TspPage(props: PageProps) {
  const [params,setParams] = useSearchParams();
  const criteria = Object.fromEntries(filterLabels.map(([key]) => [key,params.get(key) ?? ''])) as Criteria;
  const order=readOrder(params.get('order'));
  const key = JSON.stringify([criteria,order]);
  return <TspResults key={key} {...props} criteria={criteria} order={order} onOrder={next=>{const updated=new URLSearchParams(params);updated.set('order',next);setParams(updated);}} onApply={next => {
    const updated = new URLSearchParams(params);
    for (const [field] of filterLabels) {
      if (next[field]) updated.set(field,next[field]); else updated.delete(field);
    }
    setParams(updated);
  }} />;
}

/** @summary Keep form drafts and pagination local to the applied URL filter. */
function TspResults({ onOpen, refresh, criteria, onApply, order, onOrder }: PageProps & { criteria: Criteria; onApply: (criteria: Criteria) => void; order:SortOrder; onOrder:(order:SortOrder)=>void }) {
  const [draft,setDraft] = useState(criteria);
  const [error,setError] = useState('');
  const paging = usePagination();
  const {project,source,sessionId,from,to} = criteria;
  const load = useCallback((signal: AbortSignal) => post('/memory/tsp/list', {
    ...Object.fromEntries(Object.entries({project,source,sessionId,from,to}).filter(([,v]) => v).map(([k,v]) => [k,k === 'from' || k === 'to' ? v + 'T00:00:00Z' : v])),
    order, limit:10, ...(paging.cursor ? { beforeTurnId:paging.cursor } : {}),
  },signal), [project,source,sessionId,from,to,order,paging.cursor,refresh]);
  const state = useRead(load);
  function apply(event: FormEvent) {
    event.preventDefault();
    const cleaned = Object.fromEntries(Object.entries(draft).map(([k,v]) => [k,v.trim()])) as Criteria;
    if(cleaned.from && cleaned.to && cleaned.from >= cleaned.to) { setError('起始日期必须早于截止日期。'); return; }
    setError(''); paging.reset(); setDraft(cleaned); onApply(cleaned);
  }
  return <TspPageView draft={draft} error={error} order={order} onOrder={onOrder} onChange={(k,v) => setDraft(d => ({...d,[k]:v}))}
    onApply={apply} onClear={() => { setDraft(emptyCriteria); setError(''); paging.reset(); onApply(emptyCriteria); }}>
    <ReadResult state={state}>{data => <>
      <p className="muted">本页 {data.records.length} 条记录 · 按有效经历时间</p>
      {data.records.length ? data.records.map(r => <TurnCard key={r.turnId} record={r} onOpen={onOpen} />) : <Empty>没有符合条件的 TSP。</Empty>}
    </>}</ReadResult>
    <Pagination page={paging.page} next={state.data?.nextBeforeTurnId ?? null} disabled={state.loading} onPrev={paging.prev} onNext={paging.next} />
  </TspPageView>;
}

type TspPageViewProps = {
  draft: Criteria; error: string; order:SortOrder; onOrder:(order:SortOrder)=>void; onChange: (field: keyof Criteria, value: string) => void;
  onApply: (event: FormEvent) => void; onClear: () => void; children: ReactNode;
};
/** @summary TSP filter controls and result layout. */
function TspPageView({ draft,error,order,onOrder,onChange,onApply,onClear,children }: TspPageViewProps) {
  return <div className="stack">
    <Card><CardContent><form onSubmit={onApply}>
      <FieldGroup className="filter-fields">
        {filterLabels.map(([key,label]) => <Field key={key} data-invalid={Boolean(error) && (key === 'from' || key === 'to')}>
          <FieldLabel htmlFor={'filter-' + key}>{label}</FieldLabel>
          <Input id={'filter-' + key} type={key === 'from' || key === 'to' ? 'date' : 'text'} value={draft[key]}
            aria-invalid={Boolean(error) && (key === 'from' || key === 'to')} onChange={e => onChange(key,e.target.value)} />
        </Field>)}
        <div className="actions filter-actions"><IconButton icon="filter" label="应用筛选" variant="default" type="submit"/><IconButton icon="cancel" label="清除筛选" onClick={onClear}/></div>
      </FieldGroup>
      {error && <Alert>{error}</Alert>}
    </form></CardContent></Card>
    <div className="list-toolbar"><span className="muted">经历时间</span><TimeOrder order={order} onChange={onOrder}/></div>
    {children}
  </div>;
}

/** @summary Browse tasks by cursor without expanding their original records. */
export function TaskPage(props:PageProps) {
  const [params,setParams]=useSearchParams();
  const order=readOrder(params.get('order'));
  return <TaskResults key={order} {...props} order={order} onOrder={next=>{const updated=new URLSearchParams(params);updated.set('order',next);setParams(updated);}}/>;
}

/** @summary Reset the cursor stack when the applied chronology changes. */
function TaskResults({onOpen,refresh,order,onOrder}:PageProps & {order:SortOrder;onOrder:(order:SortOrder)=>void}) {
  const paging = usePagination();
  const load = useCallback((signal: AbortSignal) => post('/task/list', { order,limit: 10, ...(paging.cursor ? { afterTaskId: paging.cursor } : {}) }, signal), [order,paging.cursor,refresh]);
  const state = useRead(load);
  return <div className="stack">
    <div className="list-toolbar"><span className="muted">最近劳动时间</span><TimeOrder order={order} onChange={onOrder}/></div>
    <ReadResult state={state}>{data => <>
      <p className="muted">本页 {data.records.length} 个任务</p>
      {data.records.length ? data.records.map(r => <TaskCard key={r.taskId} record={r} onOpen={onOpen} />) : <Empty>尚无 Task。</Empty>}
    </>}</ReadResult>
    <Pagination page={paging.page} next={state.data?.nextAfterTaskId ?? null} disabled={state.loading} onPrev={paging.prev} onNext={paging.next} />
  </div>;
}

/** @summary Read daily memory; date, range and raw mode are URL filters. */
export function ShortPage({ onOpen,refresh }: PageProps) {
  const [params,setParams] = useSearchParams();
  const date = params.get('date') ?? '', end = params.get('end') ?? '';
  const view = params.get('view') === 'time' ? 'time' : 'project';
  const raw = params.get('raw') === 'true';
  const order=readOrder(params.get('order'));
  const load = useCallback((signal: AbortSignal) => post('/short-memory/get',
    { ...(date ? end ? {from:date,to:end} : {date} : {}), view, raw,format:'json' },signal), [date,end,view,raw,refresh]);
  const state = useRead(load);
  function filter(key:string, value:string) {
    const next = new URLSearchParams(params);
    if(value) next.set(key,value); else next.delete(key);
    if(key==='date' && !value) next.delete('end');
    setParams(next);
  }
  return <ShortPageView date={date} end={end} view={view} raw={raw} order={order} state={state} onFilter={filter} onOpen={onOpen}/>;
}

/** @summary Show daily diary/raw views and stable links to their sources. */
function ShortPageView({date,end,view,raw,order,state,onFilter,onOpen}: {
  date:string;end:string;view:'project'|'time';raw:boolean;order:SortOrder;
  state:ReadState<Extract<Awaited<ReturnType<import('../../short-memory/service.ts').ShortMemoryService['get']>>,{format:'json'}>>;
  onFilter:(key:string,value:string)=>void;onOpen:OpenRecord;
}) {
  return <div className="stack">
    <Card><CardContent><FieldGroup className="filter-fields">
      <Field><FieldLabel htmlFor="short-date">日期（留空：昨天和今天）</FieldLabel>
        <Input id="short-date" type="date" value={date} onChange={e=>onFilter('date',e.target.value)}/></Field>
      <Field><FieldLabel htmlFor="short-end">截止日期（可选，包含）</FieldLabel>
        <Input id="short-end" type="date" min={date||undefined} disabled={!date} value={end} onChange={e=>onFilter('end',e.target.value)}/></Field>
      <Field><FieldLabel htmlFor="short-view">显示方式</FieldLabel>
        <Select id="short-view" value={view} onChange={e=>onFilter('view',e.target.value)}><option value="project">按项目</option><option value="time">按时间</option></Select></Field>
      <Field><FieldLabel htmlFor="short-raw">记忆来源</FieldLabel>
        <Select id="short-raw" value={raw ? 'true' : ''} onChange={e=>onFilter('raw',e.target.value)}><option value="">日记优先</option><option value="true">原始 TSP</option></Select></Field>
    </FieldGroup></CardContent></Card>
    <ReadResult state={state}>{data => <>
      <div className="list-toolbar"><span className="muted">记忆日期时区：{data.timezone}</span><TimeOrder order={order} onChange={value=>onFilter('order',value)}/></div>
      {(order==='desc'?[...data.days].reverse():data.days).map(day=>{
        const records=order==='desc'?[...day.records].reverse():day.records;
        const tasks=[...day.tasks].sort((a,b)=>(order==='asc'?1:-1)*((a.timeRange.end??'').localeCompare(b.timeRange.end??'')||a.taskId.localeCompare(b.taskId)));
        return <section key={day.date} className="stack daily-section">
        <h2>{day.date} <Badge>{day.kind==='diary'?'日记':'原始经历'}</Badge></h2>
        {day.needsDiary && <p className="muted">待生成日记</p>}
        {day.kind==='diary' ? <Card><CardContent><pre>{day.summary}</pre></CardContent></Card> :
          records.length ? (view==='time' ? records.map(record=><TurnCard key={record.turnId} record={record} onOpen={onOpen}/>) :
            [...records.reduce((groups,record)=>{const group=groups.get(record.project)??[];group.push(record);groups.set(record.project,group);return groups;},new Map<string|null,typeof day.records>())].map(([project,records])=><div key={JSON.stringify(project)} className="stack"><h3>{project??'未知项目'}</h3>{records.map(record=><TurnCard key={record.turnId} record={record} onOpen={onOpen}/>)}</div>)) :
          <Empty>当天没有经历。</Empty>}
        {tasks.length>0 && <div className="related-tasks"><h3>关联 Task</h3>{tasks.map(task=><div className="reference-row" key={task.taskId}><span className="record-id">{task.taskId}</span><IconButton variant="ghost" icon="open" label={'查看 Task '+task.taskId} onClick={()=>onOpen({type:'task',id:task.taskId})}/></div>)}</div>}
      </section>})}
    </>}</ReadResult>
  </div>;
}
