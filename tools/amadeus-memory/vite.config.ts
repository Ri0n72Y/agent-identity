import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Like DSH, Vite is a builder, not a second HTTP server.
export default defineConfig({
  root: fileURLToPath(new URL('./src/admin/ui/', import.meta.url)),
  base: '/',
  publicDir: false,
  plugins: [{
    name: 'amadeus-build-only',
    config(_config, env) {
      if (env.command === 'serve') throw new Error('Use the authenticated Amadeus Dashboard with pnpm watch:admin, not a standalone Vite server.');
    },
  }],
  esbuild: { jsx: 'automatic' },
  build: {
    outDir: fileURLToPath(new URL('./dist/admin/', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
});
