import type { Context } from '@deepseek-ai/cordis';
import type {} from '../runtime/contracts.ts';
import { createCatalog } from '../database/catalog.ts';

export const name='amadeus-catalog';
export const inject=["amadeusDatabase"];

/** @summary Provide deterministic record and date-range queries. */
export function apply(ctx:Context) {
  ctx.provide('amadeusCatalog',createCatalog(ctx.amadeusDatabase));
}
