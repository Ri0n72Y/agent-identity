import { readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Manifest, type Plugin } from 'vite';
import { pages, buildFile, isClientBuild, type ClientBuild } from './src/admin/client-build.ts';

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
        const build: ClientBuild = {
          shell: entry('index.html'),
          pages: Object.fromEntries(Object.entries(pages).map(([path, spec]) => [path, entry(spec.entry)])) as ClientBuild['pages'],
        };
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
        ...Object.fromEntries(Object.values(pages).map(spec => [spec.entry,resolve(root,spec.entry)])),
      },
      // These are real plugin entry exports, not just executable app scripts.
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
