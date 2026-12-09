import { randomUUID } from 'node:crypto';

type DebugFields = Record<string, string | number | boolean | null | undefined>;
export type DebugLog = (event: string, fields?: DebugFields) => void;
type DebugEntry = {
  sequence: number;
  timestamp: string;
  level: 'debug';
  event: string;
  fields: DebugFields;
};

/** @summary Own one bounded diagnostics stream; the live diagnostics plugin creates it. */
export function createDiagnostics() {
  const instance = randomUUID();
  const capacity = 500;
  const entries: DebugEntry[] = [];
  let sequence = 0;

  // Runtime diagnostics only: callers pass explicit metadata, never request bodies,
  // credentials, summary text or raw Error objects. The browser buffer is ephemeral.
  const debug: DebugLog = (event, fields = {}) => {
    const timestamp = new Date().toISOString();
    entries.push({ sequence: ++sequence, timestamp, level: 'debug', event, fields: { ...fields } });
    if (entries.length > capacity) entries.shift();
    console.debug(JSON.stringify({ timestamp, level: 'debug', event, ...fields }));
  };

  function getDebugLogs(previousInstance: string | undefined, after: number) {
    const reset = previousInstance !== instance || after > sequence;
    const cursor = reset ? 0 : after;
    return {
      instance,
      reset,
      gap: !reset && entries.length > 0 && cursor < entries[0].sequence - 1,
      entries: entries.filter(entry => entry.sequence > cursor),
    };
  }
  return {debug,getDebugLogs};
}
export type Diagnostics=ReturnType<typeof createDiagnostics>;

// Standalone legacy tools and direct factory tests retain their original API.
// The production composition supplies its own instance explicitly.
let standalone:Diagnostics|undefined;
const fallback=()=>standalone??=createDiagnostics();
export const debug:DebugLog=(event,fields)=>fallback().debug(event,fields);
export function getDebugLogs(previousInstance:string|undefined,after:number) {
  return fallback().getDebugLogs(previousInstance,after);
}
