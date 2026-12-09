import { writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, type TsdownPlugin, type UserConfig } from 'tsdown';
import { pages, runtimeEntries, pageBuildFile, assetPath, jsAsset, type Page } from './src/admin/client-build.ts';

const root=resolve('src/admin/ui');
const dist=resolve('dist/admin');
const externals=Object.keys(runtimeEntries);

function completedPage(path:Page):TsdownPlugin {
  return {
    name:'amadeus-completed-'+pages[path].id,
    // Reject unexpected external imports before any output is published.
    generateBundle(_options,bundle) {
      for(const item of Object.values(bundle)) {
        if(!assetPath.test('/assets/'+item.fileName)) throw new Error('Unsupported plugin asset: '+item.fileName);
        if(item.type!=='chunk') continue;
        for(const source of [...item.imports,...item.dynamicImports]) {
          if(!externals.includes(source) && !Object.hasOwn(bundle,source.replace(/^\.\//,''))) {
            throw new Error('Unsupported browser dependency: '+source);
          }
        }
      }
    },
    async writeBundle(_options,bundle) {
      const entries=Object.values(bundle).filter(item=>item.type==='chunk' && item.isEntry);
      if(entries.length!==1) throw new Error('Expected exactly one plugin entry: '+path);
      const url='/assets/'+entries[0].fileName;
      if(!jsAsset(url)) throw new Error('Invalid plugin entry: '+url);
      const file=resolve(dist,pageBuildFile(path));
      // Each plugin owns exactly one completion pointer, with no shared writer.
      await writeFile(file+'.tmp',JSON.stringify(url)+'\n');
      await rename(file+'.tmp',file);
    },
  };
}

export default defineConfig(Object.entries(pages).map(([key,page])=>({
  name:page.id,
  entry:{[page.id]:resolve(root,page.entry)},
  outDir:resolve(dist,'assets'),
  format:'esm',
  platform:'browser',
  target:'es2022',
  clean:false,
  dts:false,
  fixedExtension:false,
  minify:true,
  sourcemap:false,
  define:{'process.env.NODE_ENV':JSON.stringify('production')},
  // Official @tsdown/css handles ?inline as stylesheet text.
  css:{transformer:'lightningcss',inject:false},
  deps:{
    neverBundle:externals,
    // tsdown normally externalizes production dependencies for libraries.
    // Browser plugins instead bundle everything except the shared runtime.
    alwaysBundle:id=>!externals.includes(id),
    onlyBundle:false,
  },
  outputOptions:{
    entryFileNames:page.id+'-[hash].js',
    chunkFileNames:page.id+'-[name]-[hash].js',
    assetFileNames:page.id+'-[name]-[hash][extname]',
  },
  plugins:[completedPage(key as Page)],
} satisfies UserConfig)));
