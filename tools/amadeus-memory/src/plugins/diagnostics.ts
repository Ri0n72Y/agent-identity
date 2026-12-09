import type { Context } from 'cordis';
import type {} from '../runtime/contracts.ts';
import { createDiagnostics } from '../debug.ts';

export const name='amadeus-diagnostics';

/** @summary Own the shared diagnostics stream independently of route lifetimes. */
export function apply(ctx:Context) {
  ctx.provide('amadeusDiagnostics',createDiagnostics());
}
