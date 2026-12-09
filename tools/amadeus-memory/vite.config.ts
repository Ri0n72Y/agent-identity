import { readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Manifest, type Plugin } from 'vite';
import { runtimeEntries, shellBuildFile, assetPath, isClientShell, type ClientShell } from './src/admin/client-build.ts';

const root = fileURLToPath(new URL('./src/admin/ui/', import.meta.url));
const outDir = fileURLToPath(new URL('./dist/admin/', import.meta.url));

function completedShell(): Plugin {
  return {
    name:'amadeus-completed-shell',
    writeBundle: {
      order:'post',
      sequential:true,
      async handler() {
        const manifest:Manifest=JSON.parse(await readFile(resolve(outDir,'.vite/manifest.json'),'utf8'));
        const entry=(key:string)=>{
          const item=manifest[key];
          if(!item?.isEntry) throw new Error('Missing shell entry: '+key);
          return '/'+item.file;
        };
        // Native Vite metadata is the source of the document's CSS links.
        function styles(key:string,seen=new Set<string>()):string[] {
          if(seen.has(key)) return [];
          seen.add(key);
          const item=manifest[key];
          if(!item) throw new Error('Missing shell dependency: '+key);
          return [...(item.css??[]).map(file=>'/'+file),...(item.imports??[]).flatMap(dep=>styles(dep,seen))];
        }
        const build:ClientShell={
          shell:entry('index.html'),
          shellCss:[...new Set(styles('index.html'))].sort(),
          imports:Object.fromEntries(Object.entries(runtimeEntries).map(([key,file])=>[key,entry(file)])) as ClientShell['imports'],
        };
        for(const item of Object.values(manifest)) {
          if(!assetPath.test('/'+item.file)) throw new Error('Unsupported shell asset: '+item.file);
        }
        if(!isClientShell(build)) throw new Error('Invalid shell build.');
        const temp=resolve(outDir,shellBuildFile+'.tmp');
        await writeFile(temp,JSON.stringify(build)+'\n');
        await rename(temp,resolve(outDir,shellBuildFile));
      },
    },
  };
}

export default defineConfig({
  root,base:'/',publicDir:false,
  plugins:[{
    name:'amadeus-build-only',
    config(_config,env) {
      if(env.command==='serve') throw new Error('Use the authenticated Amadeus Dashboard with build watchers, not a standalone Vite server.');
    },
  },completedShell()],
  esbuild:{jsx:'automatic'},
  build:{
    outDir,emptyOutDir:true,target:'es2022',sourcemap:false,manifest:true,
    rollupOptions:{
      input:{
        index:resolve(root,'index.html'),
        ...Object.fromEntries(Object.values(runtimeEntries).map(file=>['runtime-'+file.slice(8,-3),resolve(root,file)])),
      },
      preserveEntrySignatures:'strict',
      output:{
        entryFileNames:'assets/[name]-[hash].js',
        chunkFileNames:'assets/[name]-[hash].js',
        assetFileNames:'assets/[name]-[hash][extname]',
      },
    },
  },
});
