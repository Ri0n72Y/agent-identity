import type { Context } from '@deepseek-ai/cordis';
import type {} from '../runtime/contracts.ts';
import { createDatabase } from '../database/surreal.ts';
import { initializeDatabase } from '../database/initialize.ts';
import { debugLog } from '../debug.ts';

export const name='amadeus-database';
export const inject=['amadeusConfig'];

/** @summary Initialize the database once. Its migration/schema dependencies belong to the native host graph. */
export async function apply(ctx:Context) {
  const db=createDatabase(ctx.amadeusConfig.database,debugLog(ctx));
  await initializeDatabase(db);
  ctx.provide('amadeusDatabase',db);
}
