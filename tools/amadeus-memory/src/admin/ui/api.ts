import { useEffect, useState } from 'react';
import type { Catalog } from '../../database/catalog.ts';
import type { ShortMemoryService } from '../../short-memory/service.ts';
import type { StoredTurn, TurnSummaryRecord } from '../../tsp/protocol.ts';
import type { GetTaskSummary, TaskRead, SetTaskSummary } from '../../task-summary/protocol.ts';
import type { GetShortMemory, ListTurns, ListTasks } from '../../short-memory/protocol.ts';

type Result<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;
type Routes = {
  '/memory/tsp/list': [Partial<ListTurns>, Result<Catalog['listTurns']>];
  '/tsp/get': [{ turnId: string }, { records: StoredTurn[] }];
  '/tsp/write': [TurnSummaryRecord, { ok: true; turnId: string }];
  '/task/list': [Partial<ListTasks>, Result<Catalog['listTasks']>];
  '/task/get': [GetTaskSummary, TaskRead];
  '/task/set': [SetTaskSummary, { ok: true; taskId: string }];
  '/short-memory/get': [GetShortMemory, Result<ShortMemoryService['get']>];
};

/** @summary Call the existing authenticated same-origin memory operations. */
export async function post<K extends keyof Routes>(path: K, input: Routes[K][0], signal?: AbortSignal): Promise<Routes[K][1]> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

export type ReadState<T> = { data?: T; error?: string; loading: boolean };

/** @summary Load a read-only resource; discard superseded or unmounted requests. */
export function useRead<T>(load: (signal: AbortSignal) => Promise<T>): ReadState<T> {
  const [state, setState] = useState<{ load: typeof load; result: ReadState<T> }>({ load, result: { loading: true } });
  useEffect(() => {
    const controller = new AbortController();
    setState({ load, result: { loading: true } });
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ load, result: { data, loading: false } });
    }, error => {
      if (!controller.signal.aborted) setState({ load, result: { error: error instanceof Error ? error.message : '读取失败', loading: false } });
    });
    return () => controller.abort();
  }, [load]);
  return state.load === load ? state.result : { loading: true };
}
