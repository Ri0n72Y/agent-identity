import { create } from 'zustand';
import type { MemoryRef } from '../../short-memory/protocol.ts';

type MemoryState = {
  detail: MemoryRef | null;
  refresh: number;
  openDetail: (ref: MemoryRef) => void;
  closeDetail: () => void;
  refreshMemory: () => void;
  savedDetail: () => void;
};

/** @summary Own the single active dialog and refresh signal; route queries own filters. */
export const useMemoryStore = create<MemoryState>(set => ({
  detail: null,
  refresh: 0,
  openDetail: detail => set({ detail }),
  closeDetail: () => set({ detail: null }),
  refreshMemory: () => set(s => ({ refresh: s.refresh + 1 })),
  savedDetail: () => set(s => ({ detail: null, refresh: s.refresh + 1 })),
}));
