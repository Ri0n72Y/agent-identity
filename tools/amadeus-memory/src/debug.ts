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

const instance = randomUUID();
const capacity = 500;
const entries: DebugEntry[] = [];
let sequence = 0;

// Runtime diagnostics only: callers pass explicit metadata, never request bodies,
// credentials, summary text or raw Error objects. The browser buffer is ephemeral.
export const debug: DebugLog = (event, fields = {}) => {
  const timestamp = new Date().toISOString();
  entries.push({ sequence: ++sequence, timestamp, level: 'debug', event, fields: { ...fields } });
  if (entries.length > capacity) entries.shift();
  console.debug(JSON.stringify({ timestamp, level: 'debug', event, ...fields }));
};

export function getDebugLogs(previousInstance: string | undefined, after: number) {
  const reset = previousInstance !== instance || after > sequence;
  const cursor = reset ? 0 : after;
  return {
    instance,
    reset,
    gap: !reset && entries.length > 0 && cursor < entries[0].sequence - 1,
    entries: entries.filter(entry => entry.sequence > cursor),
  };
}
