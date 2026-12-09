import { readFile, writeFile, rename } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Manifest, type Plugin } from 'vite';
import { pages, buildFile, assetPath, isClientBuild, type ClientBuild } from './src/admin/client-build.ts';

const root = fileURLToPath(new URL('./src/admin/ui/', import.meta.url));
const outDir = fileURLToPath(new URL('./dist/admin/', import.meta.url));

// DSH stamps an entry after all sibling chunks are written. Publish Vite's
// completed entry URLs only after writeBundle, not on individual file events.
function completedBuild(): Plugin {
  return {
    name: 'amadeus-completed-client-build',
    writeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        const manifest: Manifest = JSON.parse(await readFile(resolve(outDir,'.vite/manifest.json'),'utf8'));
        const entry = (key: string) => {
          const item = manifest[key];
          if (!item?.isEntry) throw new Error('Missing client entry: ' + key);
          return '/' + item.file;
        };
        // Use Vite's dependency metadata; do not maintain a module graph.
        function styles(key:string, seen=new Set<string>()): string[] {
          if(seen.has(key)) return [];
          seen.add(key);
          const item=manifest[key];
          if(!item) throw new Error('Missing manifest dependency: '+key);
          return [...(item.css??[]).map(file=>'/'+file), ...(item.imports??[]).flatMap(dep=>styles(dep,seen))];
        }
        const shellCss=[...new Set(styles('index.html'))].sort();
        const build: ClientBuild = {
          shell: entry('index.html'),
          shellCss,
          pages: Object.fromEntries(Object.entries(pages).map(([path, spec]) => [path, entry(spec.entry)])) as ClientBuild['pages'],
        };
        for(const spec of Object.values(pages)) {
          if(styles(spec.entry).some(file=>!shellCss.includes(file))) {
            throw new Error('Plugin-owned CSS must use ?inline: '+spec.entry);
          }
        }
        for(const item of Object.values(manifest)) {
          if(!assetPath.test('/'+item.file)) throw new Error('Unsupported generated asset: '+item.file);
        }
        if (!isClientBuild(build)) throw new Error('Unexpected Vite entry asset name.');
        // Rename within the mounted directory; a running page sees either
        // the previous complete revision or the next complete revision.
        const temp = resolve(outDir, buildFile + '.tmp');
        await writeFile(temp, JSON.stringify(build) + '\n');
        await rename(temp, resolve(outDir,buildFile));
      },
    },
  };
}

export default defineConfig({
  root, base: '/', publicDir: false,
  plugins: [{
    name: 'amadeus-build-only',
    config(_config, env) {
      if (env.command === 'serve') throw new Error('Use the authenticated Amadeus Dashboard with pnpm watch:admin, not a standalone Vite server.');
    },
  }, completedBuild()],
  esbuild: { jsx: 'automatic' },
  build: {
    outDir, emptyOutDir: true, target: 'es2022', sourcemap: false, manifest: true,
    rollupOptions: {
      input: {
        index: resolve(root,'index.html'),
        ...Object.fromEntries(Object.values(pages).map(spec => [basename(spec.entry,'.ts'),resolve(root,spec.entry)])),
      },
      // These are real plugin entry exports, not just executable app scripts.
      preserveEntrySignatures: 'strict',
      output: {
        // Stable exported names reduce unrelated entry hash churn across builds.
        // Keep ordinary code minification; only disable cross-chunk export mangling.
        minifyInternalExports: false,
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
