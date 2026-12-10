import test from 'node:test';
import assert from 'node:assert/strict';
import {
  expandedTaskLists,
  getTaskSummarySchema,
  projectTask,
  setTaskSummarySchema,
  taskSummarySchema,
} from '../../src/task-summary/protocol.ts';

const taskId = '00000000-0000-4000-8000-000000000001';
const firstTurn = '4194304';
const secondTurn = '8388608';

test('Task compression accepts complete coverage without replacing the new-reference list', () => {
  const compression = { taskId, summary: 'Compressed experience', summarized: [firstTurn] };

  assert.deepEqual(setTaskSummarySchema.parse(compression), compression);
  assert.equal('new' in setTaskSummarySchema.parse(compression), false);
  assert.equal(setTaskSummarySchema.safeParse({
    ...compression,
    summarized: [firstTurn, firstTurn],
  }).success, false);
  assert.equal(taskSummarySchema.safeParse({
    taskId,
    summary: null,
    summarized: [],
    new: [],
  }).success, false);
});

test('Task field projection and source expansion follow the requested read contract', () => {
  const record = {
    taskId,
    summary: 'Task summary',
    summarized: [firstTurn],
    new: [secondTurn],
  };

  const defaultQuery = getTaskSummarySchema.parse({ taskId });
  assert.deepEqual(projectTask(record, defaultQuery), record);
  assert.deepEqual(expandedTaskLists(defaultQuery), ['new']);

  const expandedQuery = getTaskSummarySchema.parse({
    taskId,
    fields: ['summary', 'summarized', 'new'],
    includeTSP: true,
  });
  assert.deepEqual(projectTask(record, expandedQuery), record);
  assert.deepEqual(expandedTaskLists(expandedQuery), ['summarized', 'new']);

  const referencesOnly = getTaskSummarySchema.parse({
    taskId,
    fields: ['summarized', 'new'],
    includeTSP: false,
  });
  assert.deepEqual(projectTask(record, referencesOnly), {
    taskId,
    summarized: [firstTurn],
    new: [secondTurn],
  });
  assert.deepEqual(expandedTaskLists(referencesOnly), []);
});
