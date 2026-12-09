import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ReadState } from '../api.ts';
import { Alert, IconButton, Empty, Select, Skeleton } from '../components.tsx';
import type { OpenRecord } from '../records.tsx';
import type { SortOrder } from '../../../short-memory/protocol.ts';

export type PageProps = { onOpen: OpenRecord; refresh: number };
type Cursor = string | null;
export const readOrder=(value:string|null):SortOrder=>value==='asc'?'asc':'desc';

/** @summary Shared cursor stack for the two paginated record lists. */
export function usePagination() {
  const [stack, setStack] = useState<Cursor[]>([null]);
  return { cursor: stack.at(-1) ?? null, page: stack.length,
    reset: () => setStack([null]),
    prev: () => setStack(s => s.length > 1 ? s.slice(0,-1) : s),
    next: (cursor: string) => setStack(s => [...s, cursor]) };
}
export function Pagination({ page, next, disabled, onPrev, onNext }: { page: number; next: Cursor; disabled: boolean; onPrev: () => void; onNext: (id: string) => void }) {
  return <nav className="pagination" aria-label="分页"><IconButton icon="previous" label="上一页" disabled={disabled || page === 1} onClick={onPrev}/>
    <span className="muted">第 {page} 页</span>
    <IconButton icon="next" label="下一页" disabled={disabled || !next} onClick={() => { if (next) onNext(next); }}/></nav>;
}
/** @summary Explicit time-order selection; the caller owns the applied URL and pagination. */
export function TimeOrder({order,onChange}:{order:SortOrder;onChange:(order:SortOrder)=>void}) {
  return <Select aria-label="时间排序" className="time-order" value={order} onChange={e=>onChange(readOrder(e.target.value))}><option value="desc">时间倒序</option><option value="asc">时间正序</option></Select>;
}
export function ReadResult<T>({ state, children }: { state: ReadState<T>; children: (data: T) => ReactNode }) {
  if (state.loading) return <Skeleton />;
  if (state.error) return <Alert>{state.error}</Alert>;
  return state.data === undefined ? <Empty>没有记录</Empty> : children(state.data);
}

