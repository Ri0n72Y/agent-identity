import { readHostBuild,hostDir } from './runtime/host-build.ts';

// The executable is just the standalone launcher. Plugins have no process
// entrypoint side effects and can be composed by another Cordis Host.
try {
  const build=await readHostBuild();
  const { start }=await import(new URL(build.host,hostDir).href);
  await start(build);
} catch {
  console.error('Amadeus Host startup failed. Check build and configuration.');
  process.exitCode=1;
}
