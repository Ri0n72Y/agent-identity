import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { FormEvent, ReactNode } from 'react';
import { post, useRead } from '../../../admin/ui/api.ts';
import { Alert, IconButton, Card, CardContent, Empty, Field, FieldGroup, FieldLabel, Input, Select } from '../../../admin/ui/components.tsx';
import { TurnCard } from '../../../admin/ui/records.tsx';
import type { SortOrder } from '../../../short-memory/protocol.ts';
import { readOrder, usePagination, Pagination, TimeOrder, ReadResult } from '../../../admin/ui/pages/shared.tsx';
import type { PageProps } from '../../../admin/ui/pages/shared.tsx';

type FilterOptions = { project:string[]; source:string[] };
const emptyOptions:FilterOptions = {project:[],source:[]};
type Criteria = { project: string; source: string; sessionId: string; from: string; to: string };
const emptyCriteria: Criteria = { project: '', source: '', sessionId: '', from: '', to: '' };
const filterLabels: [keyof Criteria, string][] = [['project','项目'],['source','来源'],['sessionId','Session ID'],['from','起始日期（UTC）'],['to','截止日期（UTC，不含）']];

/** @summary Derive applied TSP filters from the URL, including back/forward navigation. */
export default function TspPage(props: PageProps) {
  const [params,setParams] = useSearchParams();
  const criteria = Object.fromEntries(filterLabels.map(([key]) => [key,params.get(key) ?? ''])) as Criteria;
  const order=readOrder(params.get('order'));
  // Options belong to the page, not the applied filter or pagination key.
  const loadOptions=useCallback((signal:AbortSignal)=>post('/memory/tsp/filters',{},signal),[props.refresh]);
  const options=useRead(loadOptions);
  const key = JSON.stringify([criteria,order]);
  return <TspResults key={key} {...props} criteria={criteria} options={options.data??emptyOptions} optionsLoading={options.loading} optionsError={options.error} order={order} onOrder={next=>{const updated=new URLSearchParams(params);updated.set('order',next);setParams(updated);}} onApply={next => {
    const updated = new URLSearchParams(params);
    for (const [field] of filterLabels) {
      if (next[field]) updated.set(field,next[field]); else updated.delete(field);
    }
    setParams(updated);
  }} />;
}

/** @summary Keep form drafts and pagination local to the applied URL filter. */
function TspResults({ onOpen, refresh, criteria, options, optionsLoading, optionsError, onApply, order, onOrder }: PageProps & { criteria: Criteria; options:FilterOptions; optionsLoading:boolean; optionsError?:string; onApply: (criteria: Criteria) => void; order:SortOrder; onOrder:(order:SortOrder)=>void }) {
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
  return <TspPageView draft={draft} error={error} options={options} optionsLoading={optionsLoading} optionsError={optionsError} order={order} onOrder={onOrder} onChange={(k,v) => setDraft(d => ({...d,[k]:v}))}
    onApply={apply} onClear={() => { setDraft(emptyCriteria); setError(''); paging.reset(); onApply(emptyCriteria); }}>
    <ReadResult state={state}>{data => <>
      <p className="muted">本页 {data.records.length} 条记录 · 按有效经历时间</p>
      {data.records.length ? data.records.map(r => <TurnCard key={r.turnId} record={r} onOpen={onOpen} />) : <Empty>没有符合条件的 TSP。</Empty>}
    </>}</ReadResult>
    <Pagination page={paging.page} next={state.data?.nextBeforeTurnId ?? null} disabled={state.loading} onPrev={paging.prev} onNext={paging.next} />
  </TspPageView>;
}

type TspPageViewProps = {
  draft: Criteria; error: string; options:FilterOptions; optionsLoading:boolean; optionsError?:string; order:SortOrder; onOrder:(order:SortOrder)=>void; onChange: (field: keyof Criteria, value: string) => void;
  onApply: (event: FormEvent) => void; onClear: () => void; children: ReactNode;
};
/** @summary TSP filter controls and result layout. */
function TspPageView({ draft,error,options,optionsLoading,optionsError,order,onOrder,onChange,onApply,onClear,children }: TspPageViewProps) {
  return <div className="stack">
    <Card><CardContent><form onSubmit={onApply}>
      <FieldGroup className="filter-fields">
        {filterLabels.map(([key,label]) => <Field key={key} data-invalid={Boolean(error) && (key === 'from' || key === 'to')}>
          <FieldLabel htmlFor={'filter-' + key}>{label}</FieldLabel>
          {key==='project' || key==='source' ? <Select id={'filter-' + key} value={draft[key]} onChange={e=>onChange(key,e.target.value)}>
            <option value="">{optionsLoading?'全部（选项读取中…）':'全部'}</option>
            {/* Preserve an existing URL selection even when the label no longer exists. */}
            {draft[key] && !options[key].includes(draft[key]) && <option value={draft[key]}>{draft[key]}</option>}
            {options[key].map(value=><option key={value} value={value}>{value}</option>)}
          </Select> : <Input id={'filter-' + key} type={key === 'from' || key === 'to' ? 'date' : 'text'} value={draft[key]}
            aria-invalid={Boolean(error) && (key === 'from' || key === 'to')} onChange={e => onChange(key,e.target.value)} />}
        </Field>)}
        <div className="actions filter-actions"><IconButton icon="filter" label="应用筛选" variant="default" type="submit"/><IconButton icon="cancel" label="清除筛选" onClick={onClear}/></div>
      </FieldGroup>
      {error && <Alert>{error}</Alert>}
      {optionsError && <Alert>筛选选项读取失败：{optionsError}。可使用页面刷新按钮重试。</Alert>}
    </form></CardContent></Card>
    <div className="list-toolbar"><span className="muted">经历时间</span><TimeOrder order={order} onChange={onOrder}/></div>
    {children}
  </div>;
}

