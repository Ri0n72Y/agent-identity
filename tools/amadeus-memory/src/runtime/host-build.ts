import { readFile } from 'node:fs/promises';
import { packageRoot } from './paths.ts';

/** Standalone composition's reloadable faces; the native Loader owns entries. */
export const hostEntries={
  tsp:'src/plugins/tsp/index.ts',
  task:'src/plugins/task/index.ts',
  catalog:'src/plugins/catalog.ts',
  'short-memory':'src/plugins/short-memory/index.ts',
  api:'src/plugins/api.ts',
  admin:'src/plugins/admin.ts',
} as const;
export type HostId=keyof typeof hostEntries;
export type HostBuild={host:string;plugins:Record<HostId,string>};
export const hostDir=new URL('dist/host/',packageRoot);
export const hostBuildFile='host-build.json';
export const hostModule=(value:unknown):value is string=>
  typeof value==='string' && /^\.\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.js$/.test(value);

export function isHostBuild(value:unknown):value is HostBuild {
  if(!value||typeof value!=='object') return false;
  const b=value as Partial<HostBuild>;
  return hostModule(b.host)&&!!b.plugins&&typeof b.plugins==='object'&&
    Object.keys(b.plugins).length===Object.keys(hostEntries).length&&
    Object.keys(hostEntries).every(id=>hostModule(b.plugins?.[id as HostId]));
}
export async function readHostBuild():Promise<HostBuild> {
  const value:unknown=JSON.parse(await readFile(new URL(hostBuildFile,hostDir),'utf8'));
  if(!isHostBuild(value)) throw new Error('Invalid completed Host build.');
  return value;
}
