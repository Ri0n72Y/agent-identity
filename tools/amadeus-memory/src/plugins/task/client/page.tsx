import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { post, useRead } from '../../../admin/ui/api.ts';
import { Empty } from '../../../admin/ui/components.tsx';
import { TaskCard } from '../../../admin/ui/records.tsx';
import type { SortOrder } from '../../../short-memory/protocol.ts';
import { readOrder, usePagination, Pagination, TimeOrder, ReadResult } from '../../../admin/ui/pages/shared.tsx';
import type { PageProps } from '../../../admin/ui/pages/shared.tsx';

/** @summary Browse tasks by cursor without expanding their original records. */
export default function TaskPage(props:PageProps) {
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

