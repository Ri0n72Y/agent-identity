import type { Context } from 'cordis';
import type {} from '../runtime/contracts.ts';
import { createDatabaseMemory } from '../database/memory.ts';
import { createCatalog } from '../database/catalog.ts';
import { createShortMemory } from '../short-memory/service.ts';

export const name='amadeus-memory';
export const inject=['amadeusRuntime'];

/** @summary Provide memory operations without acquiring or owning the shared writer. */
export function apply(ctx:Context) {
  const {db,writer,config}=ctx.amadeusRuntime;
  const memory=createDatabaseMemory(db,writer);
  const catalog=createCatalog(db);
  const short=createShortMemory(db,catalog,writer.serialize,config.memoryTimeZone);
  ctx.provide('amadeusMemory',{...memory,catalog,short});
}
