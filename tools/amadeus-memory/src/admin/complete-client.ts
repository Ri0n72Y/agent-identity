import { access,readFile,writeFile,rename } from 'node:fs/promises';
import { packageRoot } from '../runtime/paths.ts';
import { clientReleaseFile,shellBuildFile,pageBuildFile,pages,isClientShell,isClientRelease,type Page } from './client-build.ts';

const dist=new URL('dist/admin/',packageRoot);
const readJson=async(file:string):Promise<unknown>=>JSON.parse(await readFile(new URL(file,dist),'utf8'));
const shell=await readJson(shellBuildFile);
if(!isClientShell(shell)) throw new Error('Invalid completed shell.');
const entries=await Promise.all(Object.keys(pages).map(async key=>[key,await readJson(pageBuildFile(key as Page))] as const));
const release={build:{...shell,pages:Object.fromEntries(entries)},html:await readFile(new URL('index.html',dist),'utf8')};
if(!isClientRelease(release)) throw new Error('Invalid completed Client release.');
const {build}=release;
for(const path of [build.shell,...build.shellCss,...Object.values(build.imports),...Object.values(build.pages)])
  await access(new URL(path.slice(1),dist));
const temp=new URL(clientReleaseFile+'.tmp',dist);
await writeFile(temp,JSON.stringify(release)+'\n');
await rename(temp,new URL(clientReleaseFile,dist));
