import type { AdminAuth } from '../admin/auth.ts';
import type { readRuntimeConfig,readDatabaseConfig } from '../config.ts';
import type { Database } from '../database/surreal.ts';
import type { WriteState } from '../database/write-state.ts';
import type { Diagnostics } from '../debug.ts';
import type { TspService } from '../tsp/service.ts';
import type { TaskSummaryService } from '../task-summary/service.ts';
import type { Catalog } from '../database/catalog.ts';
import type { ShortMemoryService } from '../short-memory/service.ts';

export type RuntimeConfig=ReturnType<typeof readRuntimeConfig> & {database:ReturnType<typeof readDatabaseConfig>};
export type HttpHandler={fetch:(request:Request)=>Response|Promise<Response>};

declare module 'cordis' {
  interface Context {
    amadeusConfig:RuntimeConfig;
    amadeusDiagnostics:Diagnostics;
    amadeusAuth:AdminAuth;
    amadeusDatabase:Database;
    amadeusWriter:WriteState;
    amadeusTsp:TspService;
    amadeusTasks:TaskSummaryService;
    amadeusCatalog:Catalog;
    amadeusShort:ShortMemoryService;
    amadeusApi:HttpHandler;
    amadeusAdmin:HttpHandler;
  }
}
