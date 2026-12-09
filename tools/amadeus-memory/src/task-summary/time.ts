export type TaskTimeRange = { start: string | null; end: string | null };

/** @summary Derive the span of all effective source event times, never persist it. */
export function taskTimeRange(times: readonly string[]): TaskTimeRange {
  const ordered = [...times].sort();
  return { start: ordered.at(0) ?? null, end: ordered.at(-1) ?? null };
}
