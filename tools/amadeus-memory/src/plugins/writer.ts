import type { Context } from '@deepseek-ai/cordis';
import type {} from '../runtime/contracts.ts';
import { createWriteState } from '../database/write-state.ts';

export const name='amadeus-writer';
export const inject=["amadeusDatabase"];

/** @summary Own the single shared mutation queue and Snowflake reservation state. */
export async function apply(ctx:Context) {
  ctx.provide('amadeusWriter',await createWriteState(ctx.amadeusDatabase));
}
