type DebugFields = Record<string, string | number | boolean | null | undefined>;
export type DebugLog = (event: string, fields?: DebugFields) => void;

// Runtime diagnostics only: callers pass explicit metadata, never request bodies,
// credentials, summary text or raw Error objects.
export const debug: DebugLog = (event, fields = {}) => {
  console.debug(JSON.stringify({ timestamp: new Date().toISOString(), level: 'debug', event, ...fields }));
};
