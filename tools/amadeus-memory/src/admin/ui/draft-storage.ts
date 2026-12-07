import { create } from 'zustand';
import type { StateStorage } from 'zustand/middleware';

// Separate from the persisted store: reporting a storage failure must not trigger another write.
export const useDraftStorageFailed = create<boolean>(() => false);

/** @summary Isolate optional browser storage failures from authoritative memory actions. */
export const draftStorage: StateStorage = {
  getItem(name) {
    if (useDraftStorageFailed.getState()) return null;
    try { return sessionStorage.getItem(name); }
    catch {
      useDraftStorageFailed.setState(true, true);
      return null;
    }
  },
  setItem(name, value) {
    if (useDraftStorageFailed.getState()) return;
    try { sessionStorage.setItem(name, value); }
    catch { useDraftStorageFailed.setState(true, true); }
  },
  removeItem(name) {
    if (useDraftStorageFailed.getState()) return;
    try { sessionStorage.removeItem(name); }
    catch { useDraftStorageFailed.setState(true, true); }
  },
};
