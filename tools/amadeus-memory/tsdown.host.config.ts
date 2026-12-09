import { writeFile,rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig,type TsdownPlugin } from 'tsdown';
import { hostEntries,hostBuildFile,isHostBuild,type HostBuild } from './src/runtime/host-build.ts';

const outDir=resolve('dist/host');

// One native graph preserves shared class/module identity (including FileError).
// The standalone entry's hashed closure is the restart boundary. No application
// source graph, cache eviction or Node private loader API is necessary.
const completedHost:TsdownPlugin={
  name:'amadeus-completed-host',
  async writeBundle(_options,bundle) {
    const entries=Object.fromEntries(Object.values(bundle)
      .filter(item=>item.type==='chunk'&&item.isEntry)
      .map(item=>[item.name,'./'+item.fileName]));
    const build:HostBuild={
      host:entries.standalone,
      plugins:Object.fromEntries(Object.keys(hostEntries).map(id=>[id,entries[id]])) as HostBuild['plugins'],
    };
    if(!isHostBuild(build)) throw new Error('Missing or invalid Host entries.');
    const file=resolve(outDir,hostBuildFile);
    await writeFile(file+'.tmp',JSON.stringify(build)+'\n');
    await rename(file+'.tmp',file);
  },
};

export default defineConfig({
  name:'host',
  entry:{standalone:'src/runtime/standalone.ts',...hostEntries},
  outDir,
  platform:'node',
  format:'esm',
  target:'esnext',
  clean:false,
  dts:false,
  fixedExtension:false,
  minify:false,
  sourcemap:false,
  // Runtime packages stay native imports, shared by the entire process.
  deps:{onlyBundle:[]},
  outputOptions:{
    minifyInternalExports:false,
    entryFileNames:'[name]-[hash].js',
    chunkFileNames:'chunk-[hash].js',
  },
  plugins:[completedHost],
});
