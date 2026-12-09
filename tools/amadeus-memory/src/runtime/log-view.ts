/** A human-facing projection only; original Cordis messages and cursors stay intact. */
export function visibleLogArgs(args:unknown[]):unknown[] {
  return args.map(arg=>arg && typeof arg==='object' && !Array.isArray(arg)
    ? Object.fromEntries(Object.entries(arg).filter(([key])=>!(/^(id|ids|sn)$/i.test(key)||/(Id|ID)s?$/.test(key))))
    : arg);
}
