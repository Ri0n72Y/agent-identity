import type { AdminAuth } from '../admin/auth.ts';
import type { readRuntimeConfig } from '../config.ts';
import type { Database } from '../database/surreal.ts';
import type { WriteState } from '../database/write-state.ts';
import type { createDatabaseMemory } from '../database/memory.ts';
import type { Catalog } from '../database/catalog.ts';
import type { ShortMemoryService } from '../short-memory/service.ts';

export type Runtime = { config:ReturnType<typeof readRuntimeConfig>; auth:AdminAuth; db:Database; writer:WriteState };
export type MemoryServices = ReturnType<typeof createDatabaseMemory> & { catalog:Catalog; short:ShortMemoryService };
export type HttpHandler = { fetch:(request:Request)=>Response|Promise<Response> };

declare module 'cordis' {
  interface Context {
    amadeusRuntime:Runtime;
    amadeusMemory:MemoryServices;
    amadeusApi:HttpHandler;
    amadeusAdmin:HttpHandler;
  }
}
