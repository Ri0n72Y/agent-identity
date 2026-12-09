import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../runtime/contracts.ts';
import { debugLog } from '../../debug.ts';
import { createTsp } from '../../database/tsp.ts';

export const name='amadeus-tsp';
export const inject=["amadeusDatabase","amadeusWriter"];

/** @summary Provide TSP operations; never recreate the writer on reload. */
export function apply(ctx:Context) {
  ctx.provide('amadeusTsp',createTsp(ctx.amadeusDatabase,ctx.amadeusWriter,debugLog(ctx)));
}
