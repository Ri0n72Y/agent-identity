import type { Context } from '@deepseek-ai/cordis';
import type {} from '../runtime/contracts.ts';
import { readRuntimeConfig,readDatabaseConfig } from '../config.ts';

export const name='amadeus-config';

/** @summary Read and validate process configuration once per activation. */
export function apply(ctx:Context) {
  const config=readRuntimeConfig();
  ctx.provide('amadeusConfig',{...config,database:readDatabaseConfig()});
}
