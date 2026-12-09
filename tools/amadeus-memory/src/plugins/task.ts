import type { Context } from 'cordis';
import type {} from '../runtime/contracts.ts';
import { createTasks } from '../database/tasks.ts';

export const name='amadeus-task';
export const inject=["amadeusDatabase","amadeusWriter","amadeusDiagnostics"];

/** @summary Provide Task operations with the shared mutation queue. */
export function apply(ctx:Context) {
  ctx.provide('amadeusTasks',createTasks(ctx.amadeusDatabase,ctx.amadeusWriter,ctx.amadeusDiagnostics.debug));
}
