import type { Context } from 'cordis';
import { configureLogger } from '../debug.ts';

export const name='amadeus-diagnostics';

/** @summary Configure Cordis' own logger and stdout exporter. */
export function apply(ctx:Context) {
  configureLogger(ctx);
}
