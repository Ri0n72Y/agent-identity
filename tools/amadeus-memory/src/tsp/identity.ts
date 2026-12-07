// Single-writer Snowflake layout: 41 timestamp bits, 10 worker bits (0),
// 12 sequence bits. The epoch and persisted high-water mark are local to this store.
export const snowflakeEpoch = Date.UTC(2020, 0, 1);
export const maxSnowflake = (1n << 63n) - 1n;

export function isTurnId(value: string): boolean {
  if (!/^[1-9]\d{0,18}$/.test(value)) return false;
  const id = BigInt(value);
  return id <= maxSnowflake && ((id >> 12n) & 1023n) === 0n;
}

export function nextTurnId(last: bigint, now = Date.now()): bigint {
  const elapsed = BigInt(Math.max(1, now - snowflakeEpoch));
  let next = elapsed << 22n;
  if (next <= last) {
    // Advance logical time on clock rollback or sequence exhaustion.
    next = (last & 4095n) === 4095n ? ((last >> 22n) + 1n) << 22n : last + 1n;
  }
  if (next > maxSnowflake) throw new Error('Turn ID timestamp exhausted.');
  return next;
}
