# Cordis live runtime

## Composition

Cordis is the substrate. The single executable `src/start.ts` loads the completed standalone Host entry. `src/runtime/standalone.ts` composes native plugins; it owns no domain resources. Both Host and Client use `@deepseek-ai/cordis@4.2.0-alpha.3`; Host also uses the official `@deepseek-ai/cordis-plugin-loader@1.2.0-alpha.3`. No DSH runtime package is required. Source plugin entry points are directly loadable by a compatible Cordis context with the declared dependencies. A foreign UI host would supply its own page-registration adapter; no claim of direct DSH UI/profile integration.

| Plugin | Injects | Provides / owns |
| --- | --- | --- |
| config | — | validated configuration |
| diagnostics | — | native logger/exporter configuration |
| database | config | SurrealDB client/startup initialization |
| writer | database | shared mutation queue and Snowflake reservations |
| auth | config | launch credentials and signing key |
| tsp | database, writer | TSP operations |
| task | database, writer | Task operations |
| catalog | database | deterministic queries |
| short-memory | database, writer, catalog, config | Diary and daily recovery |
| api | config, database, tsp, task, catalog, short-memory | authenticated API handler |
| admin | config, auth, tsp, task, catalog, short-memory | authenticated Dashboard handler |
| http | config, auth | HTTP listeners |
| live (optional) | loader | SIGHUP publication/replacement |

TSP, Task, Short Memory and Diagnostics have Host and Client faces together under `src/plugins/<feature>/index.ts` and `client/index.ts`; shared presentation and domain helpers remain ordinary modules. Inject, provide and effect are native Cordis APIs. HTTP intentionally uses root ctx.get for active handler lookup instead of injecting reloadable handlers; it does not rebind sockets. Accepted requests capture their previous handler and plain service functions. Database, writer, auth, configuration, diagnostics, HTTP and the live trigger remain process-lifetime plugins. Shutdown stops live first, drains HTTP second and disposes the root fiber last.

Diagnostics uses the built-in bounded Cordis logger buffer and exporters, with structured field projection and credential redaction for /logs. Browser and console formatting use Logger.format with readable timestamps and a shared presentation-only opaque-ID filter; /logs retains its native cursor and correlation fields. Do not add another buffer or parser.

## Why Host uses built entries

The Alpha official HMR has file-watcher entry points but no public explicit reconcile transaction. DSH's enhanced HMR depends on its own app-boot/profile runtime. Instead of importing DSH or accessing private Node module caches, tsdown builds one native ESM graph for Host. The static standalone entry's content hash, including referenced chunks, is the restart boundary. All six reloadable entries share the graph so cross-plugin classes and services keep identity. Build completion publishes `dist/host/host-build.json` by rename after all chunks are written. The root Context sets baseUrl to the completed Host artifact directory before mounting Loader. Cordis traceable services resolve ctx at their caller, so the root anchor is inherited by both preflight imports and live/plugin entry calls. The native Loader owns entries by stable ID; new module paths have immutable content hashes. An unrelated edit should not change the standalone hash, but the bundler may conservatively require a restart for changes affecting a shared chunk. No hand-maintained module graph or cache eviction.

References: [Alpha Loader source](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/vendor/loader/src/config/tree.ts), [Alpha HMR source](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/vendor/hmr/src/index.ts), [DSH HMR](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/boot/hmr/src/index.ts). Use native Loader create/remove/resolve/await and fiber lifecycle rather than a second loader implementation.

## First installation / immutable release

Use Node 26 and pnpm 12.26.0. The owner generates and commits the lockfile locally; never hand-edit it. Normal Docker builds include Host, browser Shell, plugin artifacts, prompts, and the compiled thin launcher. Like DSH's Host compilation, pnpm build:host first runs tsc using tsconfig.node.json to emit dist/node, inlining Cordis's ambient const enums (FiberState, LoggerLevel). tsdown consumes the emitted JS. Tests, startup, migration and acceptance CLI run emitted JavaScript; do not execute raw TypeScript importing those enums with Node's type stripper. Use packageRoot for resource paths that must work from both source and emitted code. No --expose-internals is needed. On the server prepare output before the first live startup:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build:admin
pnpm build:host
bash ops/publish.sh
docker compose -p amadeus-memory -f compose.yaml -f compose.lan.yaml -f compose.live.yaml config --quiet
docker compose -p amadeus-memory -f compose.yaml -f compose.lan.yaml -f compose.live.yaml up -d --build --no-deps --wait memory
```

Omit compose.lan.yaml when unused. Keep .env and the existing database volume. The live overlay mounts host, admin and prompts read-only from `../../../memory` (the directory beside the amadeus checkout, e.g. `/home/rion/home/memory`) with bind.create_host_path:false. The checkout's dist and prompts are never mounted. `ops/publish.sh` copies completed outputs and the fixed prompt into that directory, retaining previous hashed assets and replacing the completed Host pointer and single Client release by rename. Direct invocation is permitted only with Memory stopped; the live reload script calls the same low-level publisher after compatibility checks. It is an explicit release operation, not a build hook. Do not publish concurrently or while a build watcher is writing output. Source, node_modules and package manifests remain immutable in the image. First startup requires building and publishing as the ordinary host user; first restart creates new authorization credentials. Switching branches, installation, clean builds and tests are safe in the deployment checkout after this mount migration. For an existing checkout-mounted live container, first copy its mounted production outputs to the sibling directory and recreate only Memory with the new overlay; do not change checkout files until the old mounts have been detached.

## Routine updates

After the entire checkout/edit is complete, run:

```sh
git pull --ff-only
bash ops/reload.sh -f compose.lan.yaml
```

The script verifies the running container's three external mounts and package/lock/workspace/launcher hashes, typechecks, builds the selected faces locally, rejects a changed protected Host before publication, publishes the completed artifacts, then sends SIGHUP for Host updates. `--backend-only` publishes only Host and prompts; `--client-only` builds/publishes only Client and sends no signal. Watchers are local only: stop them and use `bash ops/reload.sh --client-only -f compose.lan.yaml` to build and publish a complete Client release. Never send HUP to a non-live process. For a planned incompatible release, build all faces and the image before downtime, stop only Memory, run `bash ops/publish.sh`, and recreate it with the intended image; retain the database volume.

```sh
docker compose -p amadeus-memory logs --no-log-prefix --tail=80 memory |
  grep -F 'amadeus-live live.'
```

A signal is not a success acknowledgement. The live plugin reads the completed Host manifest, rejects changes to the static standalone hash, and compares the desired entry URLs with actual Loader entries. It imports and validates every changed module before removing any old entry. It waits for native teardown before creating replacements and for native dependency cascades to settle. Previously failed fibers retry via native fiber.update(fiber.rawConfig,true). Import failure leaves running entries untouched; activation failure is not rolled back and the affected handler returns 503 until corrected. An unrelated healthy handler and accepted requests keep running. No globally atomic or zero-downtime guarantee. New builds and reverts use immutable URLs, so retry does not need Node cache eviction. Busy signals are rejected; invoke again after completion. Use live.reload.complete, live.unchanged, live.restart_required or live.reload_failed to determine the outcome. A failed import or build never warrants creating synthetic records in production.

## Frontend development

Vite builds only the Shell and the shared-runtime ESM facades; tsdown has one independent build config per page. Local watch builds retain old hashed output, and publication retains old production assets independently. Run `pnpm watch:admin` for page development (tsdown); if editing Shell or its shared runtime, run `pnpm watch:shell` in a separate terminal (Vite). Use only one instance of each builder. Both write local completion metadata after writeBundle: client-shell.json and client-{short,task,tsp,debug}.json. After both builds succeed, complete-client.ts validates the complete graph and HTML and writes client-release.json. The publisher copies immutable assets first, then renames that single release file into place. Hono reads only that snapshot for HTML and the authenticated GET /client-plugins response (no-store). The document includes its own initial graph so a first poll after an incompatible release cannot strand an older shell. It inserts the completed shell's native import map before module scripts and authorizes that exact JSON with a CSP SHA-256 hash; no unsafe-inline script permission. Framework module identities are shared with the shell through its versioned facades. Other page-private dependencies are bundled by tsdown. Each browser owns its Cordis Context, polls every two seconds, imports the changed page entry before disposing its old fiber, and mounts the new entry through native ctx.plugin. Unvisited pages load on demand. Shared Zustand state, the Router and the React root stay mounted; only the affected page's local state/effects reset. Download/link/evaluation failure retains the old plugin. Retrying the same immutable ESM URL may not recover a browser-cached module failure; wait for a corrected version or save drafts and refresh manually. Activation/render failure is isolated to the affected page; no automatic document refresh or cache-busting URLs. A changed shell entry, stylesheet set or import-map URL is a manual refresh boundary. The old compatible graph remains usable while assets are retained. Save drafts before refreshing. No DSH runtime packages or Slot system are used. Both realms use @deepseek-ai/cordis 4.2.0-alpha.3. The two realms never exchange Context objects.

Stop watchers before explicit publication. Use `bash ops/reload.sh --backend-only -f compose.lan.yaml` for Host-only changes, `bash ops/reload.sh --client-only -f compose.lan.yaml` for Client-only changes, or the ordinary reload script for both (omit LAN when unused). To verify isolation edit one page, run `pnpm exec tsdown --config-loader native`, and compare the four local client entry pointers; only affected builds should change. Builds and clean tests in the checkout do not affect the published directory. Publish completed artifacts before observing browser changes; old open tabs may need a manual refresh after a shell change. HTML, API and build metadata are no-store; successful generated assets are private immutable. No source maps, build metadata files or standalone Vite server are served directly. This is plugin replacement, not React Fast Refresh or a globally atomic Host/Client deployment. Each Client release is an atomic snapshot.

**Browser acceptance:** open Task with an unsubmitted draft, edit only the DEBUG page, build and explicitly publish Client, and check Task remains mounted. Navigate to DEBUG, edit its page again, and check the displayed UI changes without document refresh, same container/start time or reauthorization. Change a Task page-only component while a shared detail draft is open; check the page remounts while the draft stays. Edit a shared shell component; check the notice is shown and old pages still work until manual refresh. Check authenticated /client-plugins and real assets, initial load, lazy navigation and missing-chunk failure (isolated test deployment only). The actual Alpha distribution and these browser checks require target toolchain acceptance.

## Restart boundaries

A changed standalone entry/hash, launcher, dependencies/lockfile, Node version, Docker/Compose/network/environment or incompatible schema/API transition requires planned restart/rebuild. Do not use hot updates for incompatible migrations. Host and browser old artifacts remain in retained output (native ESM modules are cached for process/document lifetime); clean only at a stopped stable release and restart the process or refresh old tabs. Keep the same database volume.

## Verification

Run `pnpm check` after lockfile generation in the ordinary checkout; it performs TypeScript checking and pure unit tests only. For changes to runtime boundaries, optionally run `pnpm test:integration`: it builds the frontend and Host, then imports the actual Host entries and exercises Loader replacement with a held request, stable handler identity, import failure and failed-consumer recovery without starting a database. Do not run this build concurrently with local watchers. Business acceptance uses the same Compose file and application with the independent `.env.test` configuration in DEPLOYMENT.md. Check a harmless mutable backend edit changes the intended Host entry without changing standalone; a protected provider edit must change standalone. Check actual browser HMR separately with owner-led visual acceptance. Verify authenticated health, known record reads, same container/start time, authorization and writer after compatible Host reload. No production database writes for testing.
