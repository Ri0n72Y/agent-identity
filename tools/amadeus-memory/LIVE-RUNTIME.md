# Cordis live runtime

## Composition

Cordis is the application substrate, not a plugin manager embedded in a separate application host. The root entry `src/start.ts` creates a Context, mounts components via the official ctx.use API, and delegates shutdown to the root fiber after stopping reload and draining HTTP. It owns no database client, listener, credentials, ID allocator, memory service or diagnostics buffer. No cross-plugin aggregate runtime object.

The composition currently uses explicit TypeScript rather than a YAML profile. DSH uses a thin launcher and Loader-configured plugin composition; upstream rc.14 replaces the older Loader with Spec/Group/Include components. If a configurable plugin set or deployment profiles are needed later, use those official components rather than building another loader. There is no need for profile configuration or a plugin marketplace to support the current fixed deployment.

All application services are mounted components:

| Component (src/plugins/) | Injects | Provides / owns |
| --- | --- | --- |
| config | — | validated runtime configuration |
| diagnostics | — | configuration of native Cordis logger and stdout exporter |
| database | config | SurrealDB client and startup initialization |
| writer | database | single mutation queue and Snowflake reservations |
| auth | config | Dashboard launch credentials and signing key |
| tsp | database, writer | TSP operations |
| task | database, writer | Task operations |
| catalog | database | deterministic query operations |
| short-memory | database, writer, catalog, config | Diary and daily recovery |
| api | config, database, tsp, task, catalog, short-memory | authenticated Hono API handler |
| admin | config, auth, tsp, task, catalog, short-memory | independently authenticated Hono Dashboard handler |
| http | config, auth | two HTTP listeners |
| live (optional) | std:hmr | operator-triggered reload lifecycle |

The official fs, fs-node and hmr components are mounted only in live mode. Cordis packages remain pinned from the v4.0.0-rc.14 release: cordis 4.0.0-rc.14, @cordisjs/fs 2.0.0-rc.1, @cordisjs/fs-node 1.0.0-rc.0 and @cordisjs/hmr 2.0.0-rc.1.

Each component declares its dependencies with inject and exposes services with ctx.provide. Plugin-owned effects (HTTP sockets and signal handlers) register a disposer with ctx.effect. Pure helpers, schemas, and domain operations remain ordinary functions inside their owning components; no artificial plugin per function. Domain factories keep their existing DebugLog callback signature, adapted to ctx.logger; direct legacy CLI/tests use a standalone Cordis Context when necessary. The diagnostics component configures Cordis' existing bounded buffer and native exporter. /logs projects native Message fields (sn, ts, name, type, level, args), omits Fiber references and redacts sensitive arguments for transport. A leading Error is transported as a `%s` format with its redacted stack as the first text argument, matching Cordis' native Error formatting without serializing the Error object. The browser formats messages with Cordis Logger.format and adds presentation colors; no parallel log buffer, sequence counter, custom event parser or diagnostics injection service.

Long-lived providers are also plugins, not a parallel application kernel. The writer, database, auth, config, diagnostics, HTTP and live-trigger providers are deliberately not replaced in routine source reloads. Their lifecycle ownership is independent from whether a change can safely be applied online. The process-lifetime component entries are statically imported by start.ts; Cordis HMR automatically protects their full static dependency closure as hostModules. Mutable component entries are dynamically imported. There is no manually maintained module protection list. Startup migration and its actual schema/time/identity dependencies consequently require a restart if changed. This is deliberate rather than breaking static dependency links merely to enable a wider reload.

The HTTP component does not inject the replaceable API/admin services, which would cause a socket rebind when their provider changes. It resolves the currently active handler via the root Context's ctx.get once per request. Existing handlers capture plain functions and the long-lived services, not an inactive context. This intentional dynamic dispatch boundary is separate from ordinary reactive injection. Do not modify the compiled Hono router or register duplicate listeners. During shutdown dispose live first (await reconciliation), HTTP second (drain accepted requests), then dispose the root fiber; Cordis orders the remaining providers and dependents. No application-owned fiber registry or generic reverse-disposal stack.

References:

- [Cordis rc.14 release and new composition components](https://github.com/cordiverse/cordis/releases/tag/v4.0.0-rc.14)
- [Official HMR API](https://github.com/cordiverse/cordis/blob/v4.0.0-rc.14/packages/hmr/README.md)
- [Official fiber lifecycle and effects](https://github.com/cordiverse/cordis/blob/v4.0.0-rc.14/packages/core/src/fiber.ts)
- [DSH thin launcher](https://github.com/deepseek-ai/deepseek-harness/blob/master/vendor/cordis/bin.js) and [first plugin tutorial](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/01-first-plugin.md)
- [DSH service and composition conventions](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/03-services.md) and [HMR](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/06-composition-and-hmr.md)
- [DSH Vite build/watch scripts](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/apps/web/package.json) and [Vite configuration](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/apps/web/vite.config.ts)

## First installation / immutable release

Use Node 26 (26.1+ recommended) and pnpm 12.26.0 on the host. Match [DSH's compiler setting](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/tsconfig.base.json) `verbatimModuleSyntax: false` for Cordis' exported const enums; retain NodeNext, strict checking, explicit type imports and erasable source syntax. Runtime still uses Node's native TypeScript support, with no additional transpiler or duplicate enum definitions. The initial refactor adds dependencies; the owner must generate the lockfile with the pinned pnpm and commit it before frozen installs and CI. Never hand-edit the lockfile.

For a normal immutable release use the same Compose command as before, without the live overlay. The ordinary image contains all runtime source, prompts and compiled UI. It starts without --expose-internals and does not install the HMR service.

For development on the actual server, prepare the host assets **before** the first live startup:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build:admin
docker compose -p amadeus-memory -f compose.yaml -f compose.lan.yaml -f compose.live.yaml config --quiet
docker compose -p amadeus-memory -f compose.yaml -f compose.lan.yaml -f compose.live.yaml up -d --build --no-deps --wait memory
```

Omit compose.lan.yaml if not using LAN. Keep .env and the named database volume. The live overlay mounts only src, prompts and dist/admin read-only, with bind.create_host_path:false; create/build the host output as the normal user before deployment. node_modules and package manifests are still from the image. This first restart issues new authorization URLs. The container runs node --expose-internals; keep that flag limited to live mode.

## Routine updates

After pulling the complete change, with no concurrent Git operation or editor write:

```sh
git pull --ff-only
bash ops/reload.sh -f compose.lan.yaml
```

The script checks that the running container is in live mode and has the same package manifest, lockfile and workspace configuration as the host. It typechecks and builds the local frontend with --no-emptyOutDir to retain old chunks, then sends SIGHUP to the running container. Do not use compose up --build for ordinary reloads. Do not send HUP to a non-live process. The command sending the signal is not confirmation that the update succeeded; inspect the sanitized result:

```sh
docker compose -p amadeus-memory logs --no-log-prefix --tail=80 memory |
  grep -F '"name":"amadeus-live"'
```

The live component compares content hashes of backend source (excluding admin/ui) against the last fully applied generation. This only discovers changed roots for explicit reload (no second dependency graph or module cache). Before applying, it consults the actual HMR hostModules set to reject a change to protected modules as one operation. It calls the official HMR reconcile on changed absolute paths. Vite and tsdown handle frontend assets independently; Hono reads built index.html and hashed files per request. Frontend-only changes do not invalidate Admin or any other Cordis component. Prompt files are read on demand, so prompt-only edits need no reloaded component. Watch mode is disabled intentionally: intermediate git checkout/build states must not be activated. Concurrent HUP signals while a reconciliation is running are rejected as busy; invoke again after completion. Successful reload preserves the original process, port bindings, Cookie signing key, token lifetime, writer and DEBUG buffer. Compatible frontend page-plugin updates are independent of this Host transaction; no new authorization is required while the old Cookie is valid.

`live.reload.complete` or `live.unchanged` means reconciliation succeeded or no reload was needed. `live.restart_required` means a process-lifetime provider or startup/composition file changed; no component update is attempted. `live.reload_failed` means at least one component did not apply or the reload could not complete. Upstream HMR retains the old component on import failure, but **does not roll back an apply failure**: a failed or pending component may be unavailable, returning 503 from its listener until corrected. New requests may see a brief 503 during a normal replacement; accepted requests use their previous handler, and the shared queue still serializes writes. Do not blindly retry an uncertain mutation. Correct the code and run the reload script again (or revert the change and reload); attempted roots are retained for retry. Registered fibers are inspected through Cordis' registry, not an application-maintained list. Previously failed fibers are explicitly retried with native fiber.update(fiber.config, true), which clears FAILED; Cordis decides the order of dependency activation. No manual restart of healthy consumers. Multiple independent components may settle separately. No claim of globally atomic or zero-downtime updates.

## Frontend development

Vite builds only the Shell and the shared-runtime ESM facades; tsdown has one independent build config per page. Both keep old hashed output in Live mode. Run `pnpm watch:admin` for page development (tsdown); if editing Shell or its shared runtime, run `pnpm watch:shell` in a separate terminal (Vite). Use only one instance of each builder. Both publish their own completion metadata after writeBundle: client-shell.json and client-{short,task,tsp,debug}.json. Hono reads these as one authenticated GET /client-plugins response (no-store). It inserts the completed shell's native import map before module scripts and authorizes that exact JSON with a CSP SHA-256 hash; no unsafe-inline script permission. Framework module identities are shared with the shell through its versioned facades. Other page-private dependencies are bundled by tsdown. Each browser owns its Cordis Context, polls every two seconds, imports the changed page entry before disposing its old fiber, and mounts the new entry through native ctx.plugin. Unvisited pages load on demand. Shared Zustand state, the Router and the React root stay mounted; only the affected page's local state/effects reset. Download failure retains the old plugin. Activation/render failure is isolated to the affected page; no automatic document refresh. A changed shell entry, stylesheet set or import-map URL is a manual refresh boundary. The old compatible graph remains usable while assets are retained. Save drafts before refreshing. No DSH runtime packages or Slot system are used. The browser uses @deepseek-ai/cordis 4.2.0-alpha.3; the Host remains on cordis 4.0.0-rc.14 and @cordisjs/hmr until the incompatible Alpha Host HMR/Loader can be verified with Node 26. The two realms never exchange Context objects.

If the same checkout also changes backend code, after the relevant watcher completes run `bash ops/reload.sh --backend-only -f compose.lan.yaml` (omit LAN when unused); do not run a second builder concurrently. Without watchers, the ordinary reload script builds the shell and all plugins with retained output. To verify isolation edit one page, run `pnpm exec tsdown --config-loader native`, and compare the four client entry pointers; only affected builds should change. A clean build is for stopped/immutable releases only; old open tabs may need a manual refresh after such a release. HTML, API and build metadata are no-store; successful generated assets are private immutable. No source maps, build metadata files or standalone Vite server are served directly. This is plugin replacement, not React Fast Refresh or an atomic publication of every file.

**Browser acceptance:** open Task with an unsubmitted draft, edit only the DEBUG page, build with retained output, and check Task remains mounted. Navigate to DEBUG, edit its page again, and check the displayed UI changes without document refresh, same container/start time or reauthorization. Change a Task page-only component while a shared detail draft is open; check the page remounts while the draft stays. Edit a shared shell component; check the notice is shown and old pages still work until manual refresh. Check authenticated /client-plugins and real assets, initial load, lazy navigation and missing-chunk failure (isolated test deployment only). The actual Alpha distribution and these browser checks require target toolchain acceptance.

## Restart boundaries

Changes to the static import graph of the composition entry, including transitive dependencies of process-lifetime plugins, require a planned image rebuild/restart. Cordis identifies this graph automatically. Changes to dependencies/lockfile, Node version, Docker/Compose/network/environment or incompatible schema migrations likewise require a restart. Upstream HMR may additionally report unsupported modules. Do not use hot updates for incompatible schema or API transitions. At a stable milestone rebuild the immutable image from the accepted revision, remove the live overlay and keep the same database volume.

## Verification

Run pnpm typecheck, pnpm build:admin and pnpm test after lockfile generation (use --no-emptyOutDir if serving live output). The live-runtime test uses real Cordis HMR against a temporary dynamically imported service component and its reactive handler consumer, stable dispatch, an in-flight request, an unrelated handler, protected host module rejection, an invalid-import/recovery cycle and FAILED consumer recovery via native fiber.update. Existing admin HTTP acceptance checks native framework and business messages in the same log stream, including credential redaction. It does not use the production database.

On the target server first check authenticated health, existing TSP and Task reads, Dashboard authorization and the current container ID. Apply an actual harmless UI improvement, then a compatible backend improvement. After the successful page-only UI build verify the mounted browser updates without SIGHUP or document refresh; after the backend change check the reload result. After both check old browser authorization, same container ID/start time, updated behavior and the DEBUG stream. For actual writes use only real memory or an explicitly isolated database; never create artificial production records. Confirm that the same writer remains in use and no record IDs or existing content change as a side effect of reload. Do not claim actual HMR, database or LAN acceptance from static analysis alone.
