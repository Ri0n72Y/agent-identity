import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { post, useRead } from '../../../admin/ui/api.ts';
import type { ReadState } from '../../../admin/ui/api.ts';
import { Badge, IconButton, Card, CardContent, Empty, Field, FieldGroup, FieldLabel, Input, Select } from '../../../admin/ui/components.tsx';
import { TurnCard } from '../../../admin/ui/records.tsx';
import { displaySpan } from '../../../admin/ui/time.ts';
import type { OpenRecord } from '../../../admin/ui/records.tsx';
import type { SortOrder } from '../../../short-memory/protocol.ts';
import { readOrder, TimeOrder, ReadResult } from '../../../admin/ui/pages/shared.tsx';
import type { PageProps } from '../../../admin/ui/pages/shared.tsx';

/** @summary Read daily memory; date, range and raw mode are URL filters. */
export default function ShortPage({ onOpen,refresh }: PageProps) {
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
  state:ReadState<Extract<Awaited<ReturnType<import('../../../short-memory/service.ts').ShortMemoryService['get']>>,{format:'json'}>>;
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
          records.length ? (view==='time' ? records.map(record=><TurnCard key={record.turnId} record={record} onOpen={onOpen} timeZone={data.timezone}/>) :
            [...records.reduce((groups,record)=>{const group=groups.get(record.project)??[];group.push(record);groups.set(record.project,group);return groups;},new Map<string|null,typeof day.records>())].map(([project,records])=><div key={JSON.stringify(project)} className="stack"><h3>{project??'未知项目'}</h3>{records.map(record=><TurnCard key={record.turnId} record={record} onOpen={onOpen} timeZone={data.timezone}/>)}</div>)) :
          <Empty>当天没有经历。</Empty>}
        {tasks.length>0 && <div className="related-tasks"><h3>关联 Task</h3>{tasks.map((task,index)=><div className="reference-row" key={task.taskId}><span>任务 {index+1} · {displaySpan(task.timeRange,data.timezone)}</span><IconButton variant="ghost" icon="open" label={'查看任务 '+(index+1)} onClick={()=>onOpen({type:'task',id:task.taskId})}/></div>)}</div>}
      </section>})}
    </>}</ReadResult>
  </div>;
}
