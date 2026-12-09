import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../runtime/contracts.ts';
import { debugLog } from '../../debug.ts';
import { createShortMemory } from '../../short-memory/service.ts';

export const name='amadeus-short-memory';
export const inject=["amadeusDatabase","amadeusWriter","amadeusCatalog","amadeusConfig"];

/** @summary Provide daily recovery and explicit Diary writes. */
export function apply(ctx:Context) {
  ctx.provide('amadeusShort',createShortMemory(ctx.amadeusDatabase,ctx.amadeusCatalog,ctx.amadeusWriter.serialize,ctx.amadeusConfig.memoryTimeZone,debugLog(ctx)));
}
