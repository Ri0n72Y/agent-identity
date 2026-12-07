import { create } from 'zustand';
import type { MemoryRef } from '../../short-memory/protocol.ts';

type TspSelection = { id: string; readOnly: boolean };
type MemoryState = {
  taskId: string | null;
  tsp: TspSelection | null;
  refresh: number;
  openDetail: (ref: MemoryRef, readOnly?: boolean) => void;
  closeTask: () => void;
  closeTsp: () => void;
  refreshMemory: () => void;
  savedTask: () => void;
  savedTsp: () => void;
};

/** @summary Shared dialogs and data refresh; route queries own filters, forms own drafts. */
export const useMemoryStore = create<MemoryState>(set => ({
  taskId: null,
  tsp: null,
  refresh: 0,
  openDetail: (ref, readOnly = false) => ref.type === 'task'
    ? set({ taskId: ref.id, tsp: null })
    : set({ tsp: { id: ref.id, readOnly } }),
  closeTask: () => set({ taskId: null, tsp: null }),
  closeTsp: () => set({ tsp: null }),
  refreshMemory: () => set(s => ({ refresh: s.refresh + 1 })),
  savedTask: () => set(s => ({ taskId: null, tsp: null, refresh: s.refresh + 1 })),
  savedTsp: () => set(s => ({ tsp: null, refresh: s.refresh + 1 })),
}));
