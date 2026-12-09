import type { Context } from '@deepseek-ai/cordis';
import type {} from '../runtime/contracts.ts';
import { createAdminCredentials } from '../admin/auth.ts';

export const name='amadeus-auth';
export const inject=["amadeusConfig"];

/** @summary Own Dashboard launch credentials and signing key for the lifetime of the service. */
export function apply(ctx:Context) {
  const config=ctx.amadeusConfig;
  ctx.provide('amadeusAuth',{...createAdminCredentials(),publicOrigin:config.adminPublicOrigin,lanOrigin:config.adminLanOrigin});
}
