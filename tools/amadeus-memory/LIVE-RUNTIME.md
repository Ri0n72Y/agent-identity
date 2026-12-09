# Cordis live runtime

## Composition

Amadeus uses the upstream Cordis packages pinned together from the v4.0.0-rc.14 release: cordis 4.0.0-rc.14, @cordisjs/fs 2.0.0-rc.1, @cordisjs/fs-node 1.0.0-rc.0, @cordisjs/hmr 2.0.0-rc.1. The official programmatic API replaces component fibers in place; it is not the older DSH-vendored HMR API.

- **Host (process lifetime):** Cordis Context, database HTTP client, startup migration, single writer queue and Snowflake high-water mark, two HTTP listeners, generated authorization credentials, DEBUG buffer.
- **Memory component:** provides TSP, Task, Diary/Short Memory and catalog operations over the host resources.
- **API component:** injects memory and host, builds a complete authenticated Hono instance and provides its fetch handler.
- **Admin component:** injects memory and host, builds a separate authenticated Hono instance with its fixed HTML/JS/CSS generation.

Each component is dynamically imported and mounted using ctx.use. Named inject dependencies are reactive; ctx.provide owns reversible service registration. The listeners resolve the active handler per request through ctx.get. Do not mutate Hono's compiled router, register duplicate listeners, or read a disposed component's context after await. Existing request handlers capture plain functions and host-owned resources. A new memory component uses the same writer/allocator, including reservations for uncertain writes.

Source references:

- [Cordis rc.14 release and versions](https://github.com/cordiverse/cordis/releases/tag/v4.0.0-rc.14)
- [Official HMR API, transaction stages and limitations](https://github.com/cordiverse/cordis/blob/v4.0.0-rc.14/packages/hmr/README.md)
- [Official HMR integration tests](https://github.com/cordiverse/cordis/blob/v4.0.0-rc.14/packages/hmr/tests/index.spec.ts)
- [DSH lifecycle/effects](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/02-lifecycle-and-effects.md), [services](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/03-services.md), [composition and HMR](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cordis-tutorial/06-composition-and-hmr.md)
- [DSH vendored HMR implementation](https://github.com/deepseek-ai/deepseek-harness/blob/master/vendor/hmr/src/index.ts): module dependency analysis, host boundary and component replacement. We use the newer upstream reconcile() rather than reimplementing its cache logic or the older watch/restart behavior.

There is no external reload API, custom plugin registry, marketplace, config watcher, or dynamic dependency installation. Three fixed component entries are enough for this application. Changing the composition is a host change.

## First installation / immutable release

Use Node 26 (26.1+ recommended) and pnpm 12.26.0 on the host. The initial refactor adds dependencies; the owner must generate the lockfile with the pinned pnpm and commit it before frozen installs and CI. Never hand-edit the lockfile.

For a normal immutable release use the same Compose command as before, without the live overlay. The ordinary image contains all runtime source, prompts and compiled UI. It starts without --expose-internals and does not install the HMR service.

For development on the actual server, prepare the host assets **before** the first live startup:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build:admin
docker compose -p amadeus-memory -f compose.yaml -f compose.lan.yaml -f compose.live.yaml config --quiet
docker compose -p amadeus-memory -f compose.yaml -f compose.lan.yaml -f compose.live.yaml up -d --build --no-deps --wait memory
```

Omit compose.lan.yaml if not using LAN. Keep .env and the named database volume. The live overlay mounts only src, prompts and dist/admin read-only; node_modules and package manifests are still from the image. This first restart issues new authorization URLs. The container runs node --expose-internals; keep that flag limited to live mode.

## Routine updates

After pulling the complete change, with no concurrent Git operation or editor write:

```sh
git pull --ff-only
bash ops/reload.sh -f compose.lan.yaml
```

The script checks that the running container is in live mode and has the same package manifest, lockfile and workspace configuration as the host. It typechecks and builds the local frontend, then sends SIGHUP to the running container. Do not use compose up --build for ordinary reloads. Do not send HUP to a non-live process. The command sending the signal is not confirmation that the update succeeded; inspect the sanitized result:

```sh
docker compose -p amadeus-memory logs --no-log-prefix --tail=80 memory |
  grep -E '"event":"live\.(ready|reload[^"]*|unchanged|restart_required)"'
```

The host compares content hashes of backend source, HTML and built assets against the last fully applied generation. It calls the official HMR reconcile on changed absolute paths; changed UI assets invalidate only the admin entry. Prompt files are read on demand, so prompt-only edits need no reloaded component. Watch mode is disabled intentionally: intermediate git checkout/build states must not be activated. Concurrent HUP signals while a reconciliation is running are rejected as busy; invoke again after completion. Successful reload preserves the original process, port bindings, Cookie signing key, token lifetime, writer and DEBUG buffer. Refresh the browser for a new frontend; no new authorization is required while the old Cookie is valid.

`live.reload.complete` or `live.unchanged` means reconciliation succeeded or no reload was needed. `live.restart_required` means a host-owned source file changed; no component update is attempted. `live.reload_failed` means at least one component did not apply or the reload could not complete. Upstream HMR retains the old component on import failure, but **does not roll back an apply failure**: a failed or pending component may be unavailable, returning 503 from its listener until corrected. New requests may see a brief 503 during a normal replacement; accepted requests use their previous handler, and the shared queue still serializes writes. Do not blindly retry an uncertain mutation. Correct the code and run the reload script again (or revert the change and reload); attempted roots are retained for retry. Multiple independent components may settle separately. No claim of globally atomic or zero-downtime updates.

## Restart boundaries

Host changes (start.ts, runtime/, config, debug, database client/startup migration/writer, identity allocator and admin auth), dependency/lockfile changes, Node version, Docker/Compose/network/environment changes or database schema migrations require a planned image rebuild/restart. The host rejects explicit changes to its source boundary; upstream HMR may additionally report unsupported modules. Do not use hot updates for incompatible schema or API transitions. At a stable milestone rebuild the immutable image from the accepted revision, remove the live overlay and keep the same database volume.

## Verification

Run pnpm typecheck and pnpm test after lockfile generation. The live-runtime test uses real Cordis HMR against a temporary dynamically imported component, stable dispatch, an in-flight request, an unrelated handler and an invalid-import/recovery cycle. It does not use the production database.

On the target server first check authenticated health, existing TSP and Task reads, Dashboard authorization and the current container ID. Apply an actual harmless UI improvement, then a compatible backend improvement. After each change check the reload result, old browser authorization, same container ID/start time, updated behavior and the DEBUG stream. For actual writes use only real memory or an explicitly isolated database; never create artificial production records. Confirm that the same writer remains in use and no record IDs or existing content change as a side effect of reload. Do not claim actual HMR, database or LAN acceptance from static analysis alone.
