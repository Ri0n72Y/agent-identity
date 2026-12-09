import type { Context } from 'cordis';
import type {} from '../runtime/contracts.ts';
import { createDatabase } from '../database/surreal.ts';

export const name='amadeus-database';
export const inject=["amadeusConfig","amadeusDiagnostics"];

/** @summary Initialize and provide the single database client; migrations require a restart. */
export async function apply(ctx:Context) {
  const db=createDatabase(ctx.amadeusConfig.database,ctx.amadeusDiagnostics.debug);
  // Startup-only migration must not create a static HMR edge from this
  // long-lived provider to mutable memory schemas and historical conversion.
  const {initializeDatabase}=await import('../database/initialize.ts');
  await initializeDatabase(db);
  ctx.provide('amadeusDatabase',db);
}
