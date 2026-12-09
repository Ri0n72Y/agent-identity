export type TaskTimeRange = { start: string | null; end: string | null; unknownCount: number };

/** @summary Derive the known event-time span from source records, never persist it. */
export function taskTimeRange(times: readonly (string | null)[]): TaskTimeRange {
  const known = times.filter((t): t is string => t !== null).sort();
  return { start: known.at(0) ?? null, end: known.at(-1) ?? null, unknownCount: times.length - known.length };
}
