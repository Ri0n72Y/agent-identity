import type { Context } from 'cordis';
import type {} from '../runtime/contracts.ts';
import { createDatabase } from '../database/surreal.ts';
import { initializeDatabase } from '../database/initialize.ts';

export const name='amadeus-database';
export const inject=["amadeusConfig","amadeusDiagnostics"];

/** @summary Initialize and provide the single database client; migrations require a restart. */
export async function apply(ctx:Context) {
  const db=createDatabase(ctx.amadeusConfig.database,ctx.amadeusDiagnostics.debug);
  await initializeDatabase(db);
  ctx.provide('amadeusDatabase',db);
}
