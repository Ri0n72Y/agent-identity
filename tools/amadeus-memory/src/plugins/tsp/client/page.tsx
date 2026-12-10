import { useCallback, useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { FormEvent, ReactNode } from 'react';
import { post, useRead, type ReadState } from '../../../admin/ui/api.ts';
import { Alert, IconButton, Card, CardContent, Empty, Field, FieldGroup, FieldLabel, Input, Button, Checkbox } from '../../../admin/ui/components.tsx';
import { ActionIcon } from '../../../admin/ui/icons/actions.tsx';
import { TurnCard } from '../../../admin/ui/records.tsx';
import type { SortOrder } from '../../../short-memory/protocol.ts';
import { readOrder, usePagination, Pagination, TimeOrder, ReadResult } from '../../../admin/ui/pages/shared.tsx';
import type { PageProps } from '../../../admin/ui/pages/shared.tsx';

type FilterOptions = { project:string[]; source:string[] };
const emptyOptions:FilterOptions = {project:[],source:[]};
type Criteria = FilterOptions & { sessionId: string; from: string; to: string };
const emptyCriteria: Criteria = {...emptyOptions,sessionId:'',from:'',to:''};
const choiceLabels = [['project','项目'],['source','来源']] as const;
const textLabels = [['sessionId','Session ID'],['from','起始日期（UTC）'],['to','截止日期（UTC，不含）']] as const;
type TextField = typeof textLabels[number][0];
type ChoiceField = typeof choiceLabels[number][0];

/** @summary Derive applied TSP filters from the URL, including back/forward navigation. */
export default function TspPage(props: PageProps) {
  const [params,setParams] = useSearchParams();
  const criteria:Criteria = {
    project:[...new Set(params.getAll('project').filter(Boolean))],
    source:[...new Set(params.getAll('source').filter(Boolean))],
    sessionId:params.get('sessionId')??'', from:params.get('from')??'', to:params.get('to')??'',
  };
  const order=readOrder(params.get('order'));
  // Options belong to the page, not the applied filter or pagination key.
  const loadOptions=useCallback((signal:AbortSignal)=>post('/memory/tsp/filters',{},signal),[props.refresh]);
  const options=useRead(loadOptions);
  const key = JSON.stringify([criteria,order]);
  return <TspResults key={key} {...props} criteria={criteria} options={options} order={order} onOrder={next=>{const updated=new URLSearchParams(params);updated.set('order',next);setParams(updated);}} onApply={next => {
    const updated = new URLSearchParams(params);
    for (const [field] of choiceLabels) {
      updated.delete(field);
      for(const value of next[field]) updated.append(field,value);
    }
    for (const [field] of textLabels) {
      if (next[field]) updated.set(field,next[field]); else updated.delete(field);
    }
    setParams(updated);
  }} />;
}

/** @summary Keep form drafts and pagination local to the applied URL filter. */
function TspResults({ onOpen, refresh, criteria, options, onApply, order, onOrder }: PageProps & { criteria: Criteria; options:ReadState<FilterOptions>; onApply: (criteria: Criteria) => void; order:SortOrder; onOrder:(order:SortOrder)=>void }) {
  const [draft,setDraft] = useState(criteria);
  const [error,setError] = useState('');
  const paging = usePagination();
  const {project,source,sessionId,from,to} = criteria;
  const load = useCallback((signal: AbortSignal) => post('/memory/tsp/list', {
    project,source,...(sessionId?{sessionId}:{}),
    ...(from?{from:from+'T00:00:00Z'}:{}),...(to?{to:to+'T00:00:00Z'}:{}),
    order, limit:10, ...(paging.cursor ? { beforeTurnId:paging.cursor } : {}),
  },signal), [JSON.stringify(project),JSON.stringify(source),sessionId,from,to,order,paging.cursor,refresh]);
  const state = useRead(load);
  function apply(event: FormEvent) {
    event.preventDefault();
    const cleaned:Criteria = {...draft,sessionId:draft.sessionId.trim(),from:draft.from.trim(),to:draft.to.trim()};
    if(cleaned.from && cleaned.to && cleaned.from >= cleaned.to) { setError('起始日期必须早于截止日期。'); return; }
    setError(''); paging.reset(); setDraft(cleaned); onApply(cleaned);
  }
  return <TspPageView draft={draft} error={error} options={options} order={order} onOrder={onOrder} onTextChange={(k,v) => setDraft(d => ({...d,[k]:v}))} onChoiceChange={(k,v)=>setDraft(d=>({...d,[k]:v}))}
    onApply={apply} onClear={() => { setDraft(emptyCriteria); setError(''); paging.reset(); onApply(emptyCriteria); }}>
    <ReadResult state={state}>{data => <>
      <p className="muted">本页 {data.records.length} 条记录 · 按有效经历时间</p>
      {data.records.length ? data.records.map(r => <TurnCard key={r.turnId} record={r} onOpen={onOpen} />) : <Empty>没有符合条件的 TSP。</Empty>}
    </>}</ReadResult>
    <Pagination page={paging.page} next={state.data?.nextBeforeTurnId ?? null} disabled={state.loading} onPrev={paging.prev} onNext={paging.next} />
  </TspPageView>;
}

type TspPageViewProps = {
  draft: Criteria; error: string; options:ReadState<FilterOptions>; order:SortOrder; onOrder:(order:SortOrder)=>void; onTextChange: (field: TextField, value: string) => void; onChoiceChange:(field:ChoiceField,value:string[])=>void;
  onApply: (event: FormEvent) => void; onClear: () => void; children: ReactNode;
};
/** @summary TSP filter controls and result layout. */
function TspPageView({ draft,error,options,order,onOrder,onTextChange,onChoiceChange,onApply,onClear,children }: TspPageViewProps) {
  const values=options.data??emptyOptions;
  return <div className="stack">
    <Card><CardContent><form onSubmit={onApply}>
      <FieldGroup className="filter-fields">
        {choiceLabels.map(([key,label])=><MultiSelect key={key} label={label} values={values[key]} selected={draft[key]}
          loading={options.loading} onChange={next=>onChoiceChange(key,next)}/>)}
        {textLabels.map(([key,label]) => <Field key={key} data-invalid={Boolean(error) && (key === 'from' || key === 'to')}>
          <FieldLabel htmlFor={'filter-' + key}>{label}</FieldLabel>
          <Input id={'filter-' + key} type={key === 'from' || key === 'to' ? 'date' : 'text'} value={draft[key]}
            aria-invalid={Boolean(error) && (key === 'from' || key === 'to')} onChange={e => onTextChange(key,e.target.value)} />
        </Field>)}
        <div className="actions filter-actions"><IconButton icon="filter" label="应用筛选" variant="default" type="submit"/><IconButton icon="cancel" label="清除筛选" onClick={onClear}/></div>
      </FieldGroup>
      {error && <Alert>{error}</Alert>}
      {options.error && <Alert>筛选选项读取失败：{options.error}。可使用页面刷新按钮重试。</Alert>}
    </form></CardContent></Card>
    <div className="list-toolbar"><span className="muted">经历时间</span><TimeOrder order={order} onChange={onOrder}/></div>
    {children}
  </div>;
}

/** Native popover owns dismissal and focus; the draft owns selection. */
function MultiSelect({label,values,selected,loading,onChange}:{label:string;values:string[];selected:string[];loading:boolean;onChange:(next:string[])=>void}) {
  const id=useId();
  const choices=[...new Set([...values,...selected])];
  const caption=selected.length===0?'全部':selected.length===1?selected[0]:'已选 '+selected.length+' 项';
  return <Field>
    <FieldLabel id={id+'-label'} htmlFor={id+'-trigger'}>{label}</FieldLabel>
    <Button id={id+'-trigger'} variant="outline" className="tsp-choice-trigger" popoverTarget={id}
      aria-labelledby={id+'-label '+id+'-value'} title={selected.join('、')||'全部'}>
      <span id={id+'-value'}>{caption}</span><ActionIcon name="expand"/>
    </Button>
    <div id={id} popover="auto" className="tsp-choice-popover" role="group" aria-labelledby={id+'-label'}>
      <Button variant="ghost" size="sm" onClick={()=>onChange([])} disabled={!selected.length}>清除选择（全部）</Button>
      <div className="tsp-choice-list">
        {choices.map(value=><label key={value} className="tsp-choice-option">
          <Checkbox checked={selected.includes(value)} onChange={e=>onChange(e.target.checked?[...selected,value]:selected.filter(item=>item!==value))}/>
          <span>{value}</span>
        </label>)}
        {!choices.length && <p className="muted">{loading?'读取中…':'没有可选项'}</p>}
      </div>
      <Button variant="outline" size="sm" popoverTarget={id} popoverTargetAction="hide">完成</Button>
    </div>
  </Field>;
}
