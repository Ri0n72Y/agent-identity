import test from 'node:test';
import assert from 'node:assert/strict';
import { isTurnId, maxSnowflake, nextTurnId, snowflakeEpoch } from '../../src/tsp/identity.ts';
import { storedRecordSchema, writeTspSchema } from '../../src/tsp/protocol.ts';

test('Turn ID allocation stays monotonic when the clock stalls or moves backwards', () => {
  const now = snowflakeEpoch + 1234;
  const first = nextTurnId(0n, now);

  assert.equal(first, 1234n << 22n);
  assert.equal(nextTurnId(first, now), first + 1n);
  assert.equal(nextTurnId(first, now - 1), first + 1n);

  const exhaustedSequence = (1234n << 22n) + 4095n;
  assert.equal(nextTurnId(exhaustedSequence, now), 1235n << 22n);
  assert.throws(() => nextTurnId(maxSnowflake, now), /Turn ID timestamp exhausted/);
});

test('Turn ID validation rejects malformed IDs and IDs allocated by another worker', () => {
  const valid = nextTurnId(0n, snowflakeEpoch + 1).toString();
  assert.equal(isTurnId(valid), true);

  for (const invalid of [
    '0',
    '01',
    '-1',
    'not-a-turn-id',
    (1n << 12n).toString(),
    (maxSnowflake + 1n).toString(),
  ]) {
    assert.equal(isTurnId(invalid), false, invalid);
  }
});

test('Task associations are accepted on writes but are not part of stored TSP records', () => {
  const taskIds = [
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
  ];
  const input = { sessionId: 'session', turn: 1, summary: 'experience', taskIds };

  assert.deepEqual(writeTspSchema.parse(input).taskIds, taskIds);
  assert.equal(writeTspSchema.safeParse({ ...input, taskIds: [taskIds[0], taskIds[0]] }).success, false);

  const stored = {
    sessionId: input.sessionId,
    turn: input.turn,
    summary: input.summary,
    turnId: nextTurnId(0n, snowflakeEpoch + 1).toString(),
    source: null,
    timestamp: null,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: null,
    taskIds,
  };
  assert.equal(storedRecordSchema.safeParse(stored).success, false);
});
