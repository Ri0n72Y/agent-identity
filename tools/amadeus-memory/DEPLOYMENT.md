# SurrealDB migration and Docker deployment (draft)

The production entry point now uses SurrealDB 4.0.2 / SurrealKV. This is a single-node, single application writer deployment, not a HA cluster. The original filesystem services are retained only for legacy tests and rollback/reference, not used by start.ts. No new dependency. The current nine-tool contract replaces set_short_memory with set_diary and exposes daily Short Memory reads; Task uses summarized/new and derives source time spans. The old singleton index is retained in existing databases but no longer read or written. New TSP summaries are capped at 16 KiB UTF-8; imports preserve existing text. Publish updated Sites only at cutover. See [SHORT-MEMORY.md](SHORT-MEMORY.md). The HTTP RPC client uses bound JSON values, a 15-second timeout, no redirects or retries. TSP record IDs are original decimal Snowflakes, with an internal padded decimal orderKey; Task UUIDs and references are unchanged. The dedicated DB uses root credentials for schema initialization in this first private deployment; do not share this server with other applications. A scoped runtime account and separated schema bootstrap should precede a shared or multi-tenant deployment.

## Linux host layout

Amadeus Memory is an independent Compose project; DSH, ASR/TTS and model services are separate deployments. Do not install them as Memory dependencies or give them direct access to SurrealDB. Use the project name `amadeus-memory` consistently for production (`docker compose -p amadeus-memory ...`). The usual checkout directory name already resolves to this project name; if a differently named deployment exists, inspect its volume and export it before changing the project name.

Suggested paths (substitute the actual mounted disks; no host path is hard-coded into Compose):

- SSD: repository checkout such as `/srv/amadeus/agent-identity`; Docker-managed `amadeus-memory_memory-data` volume on the SSD. Keep the existing named volume and SurrealKV engine.
- HDD: mounted filesystem such as `/mnt/storage`, with `backups/amadeus-memory/` for exports and offline legacy copies. Models, audio and other archives belong outside Memory.
- Check the real mount/device, available capacity, Docker data root and volume mountpoint; do not move Docker's data root or the live SurrealKV directory as part of application deployment. If Docker's data root is on the HDD, verify the database's actual location and plan a separate export/restore relocation before claiming it is on SSD. For newer Docker installations, containerd image storage can have a separate path.

```sh
lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINTS
df -h
findmnt --mountpoint /mnt/storage
docker info --format '{{.DockerRootDir}}'
docker volume inspect amadeus-memory_memory-data --format '{{.Mountpoint}}'
```

The volume inspection is expected to succeed only after Compose has created it. On a dedicated Linux server, arrange Docker startup at boot, disable unintended sleep/hibernation, and verify SSH access and HDD mounting after reboot. Keep `.env` outside Git and restrict it to the service operator (mode 0600). Both containers use Docker's local log driver (10 MB per file, 3 files per container); the DEBUG stream reads Cordis' bounded native logger buffer. Monitor free disk space, container health and actual memory usage before setting resource limits. No GPU is required by Memory.

## Routine verification

`pnpm check` runs TypeScript checking and pure unit tests only. `pnpm test` compiles Node sources into checkout-local `dist/node` and executes only `tests/unit`; it does not start a service, connect to SurrealDB, call HTTP endpoints or write to the live memory directory. `pnpm test:integration` is optional focused component/runtime coverage using temporary directories and in-process Hono/Cordis; it is not full business acceptance and is not part of routine CI.

## Isolated acceptance before production

Production and test share `compose.yaml`, the Dockerfile, service code and database schema. Select the instance with its environment file: production `.env` uses the existing project `amadeus-memory` and ports 3182/3183; `.env.test` uses `amadeus-memory-test` and ports 13182/13183. Compose isolates its network and named volume by project; use independent API and database credentials. The test instance has no LAN/public Dashboard origin or production tunnel. `MEMORY_ENV=test` is checked only by the acceptance CLI, never to select different application behavior. Both acceptance programs require `--disposable` and write synthetic records; Short Memory also refuses nonempty TSP, Task or Diary tables.

Prepare `.env.test` once using the example and independent random credentials (for example, generate each secret with `openssl rand -hex 32`). Compose shell environment variables and explicit `-p` take precedence over the environment file: do not export production settings into the test shell or override the test project name. Before starting or removing a stack, verify the resolved project is `amadeus-memory-test` and the volume is `amadeus-memory-test_memory-data` (the check below does not print secrets).

```sh
cp compose.test.env.example .env.test
chmod 600 .env.test
# Fill LOCAL_API_KEY and SURREAL_PASS with independent random credentials.
docker compose --env-file .env.test config --format json |
  node -e 'const c=JSON.parse(require("node:fs").readFileSync(0,"utf8")); const a=require("node:assert/strict"); a.equal(c.name,"amadeus-memory-test"); a.equal(c.volumes["memory-data"].name,"amadeus-memory-test_memory-data"); a.equal(c.services.memory.environment.MEMORY_ENV,"test");'
docker compose --env-file .env.test up -d --build --wait
# Pipe the current loopback launch token without printing it.
docker compose --env-file .env.test logs --no-log-prefix memory |
  sed -n 's|^Dashboard authorization: http://127\.0\.0\.1:13183/?token=||p' |
  tail -n 1 |
  docker compose --env-file .env.test exec -T memory pnpm acceptance:short
docker compose --env-file .env.test exec memory pnpm acceptance:api
docker compose --env-file .env.test ps
docker compose --env-file .env.test logs --tail=50 memory surreal | sed '/Dashboard authorization:/d'
# After reviewing the result and confirming the resolved test project and volume:
docker compose --env-file .env.test down -v
```

This validates the actual container image, SurrealDB integration, HTTP API and private panel routes. Never run writing acceptance against a production database or a database containing imported memories. The test Dashboard is available on the local host at http://127.0.0.1:13183/ with its own launch token. To run production, use the existing production environment and deployment procedure; no test-specific service implementation is needed.

## Prepare

- Stop the old service and take a private copy of the actual FS_ROOT and existing connector.env. Retain both until the new service passes acceptance. Do not run both writers against the same memory corpus. Source files must already have canonical turnId and nullable source/timestamp (the previous running version migrates legacy files). Historical project labels are accepted only at the import boundary and discarded; retain the original backup. Old files without system times are normalized deterministically using the ID allocation time for createdAt and null for unknown updatedAt; imports retain existing historical overrides and IDs. Do not fabricate missing IDs.
- Copy compose.env.example to .env (ignored; on Linux run `chmod 600 .env`). Reuse LOCAL_API_KEY, set SURREAL_USER and a strong independent SURREAL_PASS. Keep credentials private and restrict Docker host access.
- Run commands in tools/amadeus-memory. Docker Compose v2 is required. Build first and inspect configuration without printing secrets to shared logs.

```sh
docker compose -p amadeus-memory config --quiet
docker compose -p amadeus-memory build
docker compose -p amadeus-memory up -d --wait surreal
docker compose -p amadeus-memory ps
```

## Import (application stopped)

Set the absolute host path to the backup's FS_ROOT. Bind it read-only. The migration preflights all source files, checks source IDs, imports TSPs before Tasks, converts legacy sources into summarized with new:[], preserves UUID and text, and never overwrites conflicting records. If an older draft SurrealDB volume already contains non-disposable data, export it and arrange migration before upgrade; this importer targets canonical legacy FS backups, not old draft database tables. It is repeatable when destination records are identical. A failure can leave a partial import. The importer reports its stage, relative source file or destination record ID, safe error category and confirmed/imported counts (confirmed includes identical existing records; an uncertain write is not counted). Fix the cause, rerun against the same stopped destination, or restore a clean destination. Do not start the application until import succeeds. No destructive cleanup is automatic.

```sh
docker compose -p amadeus-memory stop memory
docker compose -p amadeus-memory run --rm --no-deps -v "/absolute/path/to/backup:/legacy:ro" memory pnpm migrate /legacy
docker compose -p amadeus-memory up -d --wait memory
docker compose -p amadeus-memory ps
docker compose -p amadeus-memory logs --tail=50 memory | sed '/Dashboard authorization:/d'
docker compose -p amadeus-memory exec memory node -e "fetch('http://127.0.0.1:3182/health',{headers:{Authorization:'Bearer '+process.env.LOCAL_API_KEY}}).then(async r=>{console.log('health',r.status);if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
```

On Windows use the actual absolute backup path (Docker Desktop must be permitted to mount it). The routine `pnpm check` runs TypeScript checking and unit tests only; `pnpm test` executes only `tests/unit` and writes build output solely under checkout-local `dist/node`. The optional `pnpm test:integration` suite uses temporary fixtures and in-process components; it is not a substitute for SurrealDB acceptance. The API and Short Memory acceptance commands write disposable records and require both `--disposable` and `MEMORY_ENV=test`; run them only in the isolated Compose project selected by `.env.test` above, never against production or after importing real memory. Production startup is checked with authenticated, read-only health and known-record reads; do not write synthetic acceptance records into the production corpus. Docker builds the React shell with Vite and page plugins with tsdown in a build stage and serves only the authenticated HTML routes and hashed output assets. Run the real acceptance scripts inside the isolated acceptance container before production import. For rollback before cutover, stop the new service and resume the unchanged old service. After new production writes, the old JSON backup is stale: do not revert traffic without reconciling the new records.

## Linux backups and recovery

Use the database's logical export rather than copying a running SurrealKV directory. Run from the Memory checkout on the Linux host:

```sh
bash ops/backup.sh /mnt/storage
```

Use the actual HDD mountpoint, not a subdirectory of an unmounted disk. The script checks the mount, sets restrictive permissions, exports namespace `amadeus` / database `memory` via the running container's version-matched CLI and existing credentials, and promotes a nonempty export containing `OPTION IMPORT;` only after CLI success. Failed or interrupted exports remain unconfirmed (temporary files are removed on normal shell exit; a power loss can leave a .partial file). No API request or application-side scheduler, no DB port publication, no automatic deletion. The export contains private memory; store it off the repository and copy selected verified backups to another device. Keep a private copy of the environment configuration separately; the logical database export does not recreate root credentials or host configuration.

Before enabling scheduling, manually export and restore into a separate, freshly created Compose project with independent credentials/volume and no tunnel. Stop the production or test stack first if it owns the fixed host ports. Start only the restore project's database, initialize its namespace/database, then import the trusted export through a temporary CLI container before starting the application. The temporary CLI runs as root solely to read the private host file; the database server remains unprivileged. The file is mounted read-only, not copied into the server's writable layer:

```sh
# Prepare .env.restore-test with independent LOCAL_API_KEY, SURREAL_USER=root and SURREAL_PASS values; chmod 600.
docker compose -p amadeus-restore-test --env-file .env.restore-test up -d --wait surreal
printf '%s\n' 'DEFINE NAMESPACE IF NOT EXISTS amadeus; USE NS amadeus; DEFINE DATABASE IF NOT EXISTS memory;' | docker compose -p amadeus-restore-test --env-file .env.restore-test exec -T surreal /surreal sql --endpoint http://127.0.0.1:8000 --hide-welcome
docker compose -p amadeus-restore-test --env-file .env.restore-test run --rm --no-deps --user 0 -v /absolute/path/to/verified.surql:/restore.surql:ro surreal import --endpoint http://surreal:8000 --namespace amadeus --database memory /restore.surql
docker compose -p amadeus-restore-test --env-file .env.restore-test up -d --build --wait memory
```

Check record counts, original Turn IDs and Task UUIDs, daily diary contents and several summaries against the source. Restart the restored stack and read them again. Import failure can leave partial data: do not direct traffic to a failed restore or import blindly over a live database. Keep the original backup. The restore procedure is for logical SurrealDB exports, not legacy JSON (use the earlier offline importer for JSON). An optional physical snapshot requires stopping both writers and the DB and preserving the complete volume and ownership.

After manual verification, schedule the same backup command using a host systemd timer (not Node). Example units below use the suggested checkout and HDD mount; adapt paths before installing them in `/etc/systemd/system/`. Run with a host account authorized to use Docker (system services default to root; keep the checkout and script trusted and not writable by untrusted users).

```ini
# amadeus-memory-backup.service
[Unit]
Description=Amadeus Memory logical backup
Requires=docker.service
After=docker.service
RequiresMountsFor=/mnt/storage

[Service]
Type=oneshot
ExecStart=/bin/bash /srv/amadeus/agent-identity/tools/amadeus-memory/ops/backup.sh /mnt/storage
```

```ini
# amadeus-memory-backup.timer
[Unit]
Description=Daily Amadeus Memory backup

[Timer]
OnCalendar=daily
Persistent=true

[Install]
WantedBy=timers.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now amadeus-memory-backup.timer
sudo systemctl start amadeus-memory-backup.service
sudo journalctl -u amadeus-memory-backup.service -n 20 --no-pager
```

Initial retention policy: keep seven daily backups and selected weekly/monthly snapshots. Review and prune manually after successful restore testing; the script deliberately does not remove old backups. Monitor the timer result and HDD free space. Do not enable the timer for a disposable acceptance project or before the production import has been verified.

References: [Docker local logging](https://docs.docker.com/engine/logging/drivers/local/), [Docker volumes](https://docs.docker.com/engine/storage/volumes/), [SurrealDB export](https://surrealdb.com/docs/reference/cli/db/commands/export), [SurrealDB import](https://surrealdb.com/docs/reference/cli/db/commands/import).

## Dashboard authentication and optional remote access

Every Memory process startup generates random 256-bit launch tokens (one shared by loopback and public HTTPS, and an independent one for optional LAN access) and a separate random 256-bit Cookie signing key. All are process-local; no ADMIN_TOKEN or ADMIN_PASSWORD setting is needed (remove legacy settings). The startup console intentionally prints the loopback and, if enabled, public and LAN authorization URLs on lines beginning `Dashboard authorization: `. Retrieve the desired URL privately by filtering the exact configured origin, including the path and query prefix, before selecting the last match. For loopback: `docker compose -p amadeus-memory logs --no-log-prefix memory | grep -F 'Dashboard authorization: http://127.0.0.1:3183/?token=' | tail -n 1`. For public or LAN access, replace `http://127.0.0.1:3183` in the filter with the exact configured origin. Use the same Compose file options as the deployment. These lines are credentials, not shareable diagnostics: do not paste them into chat, expose the raw container logs, or ship them to external logging services. The application DEBUG stream never receives these URLs or the signing key. If log rotation has removed the current URL and no browser session remains, restart only the memory service to obtain fresh credentials.

Paste the authorization URL directly into the browser address bar. A successful GET / exchanges the launch token for an HttpOnly, host-only, SameSite=Strict signed cookie and redirects to /. All other requests without a valid cookie receive plain 401. No login page, user database, credential file or browser-side token storage. Cookies expire after seven days (server checks signed expiry) or at process restart, whichever comes first. Restarting Memory invalidates all previous launch tokens and cookies without changing the MCP API key or database. Clear site cookies to end the browser session. A token or stolen cookie remains a credential while valid; the URL can be recorded in browser history or proxy logs despite no-referrer and the clean redirect. Avoid sharing full login URLs, and use the address bar rather than following a cross-site link because Host/Origin/Sec-Fetch-Site guards reject cross-site requests.

Keep the existing MCP hostname and routing to 127.0.0.1:3182, unchanged bearer key and Sites URL. To enable the Dashboard over HTTPS:

1. Set `ADMIN_PUBLIC_ORIGIN=https://memory.example.com` (replace with your exact HTTPS origin, no trailing slash) in the production .env; blank leaves loopback-only access. Recreate memory with the updated environment. No changes to the database or API contract.
2. In Cloudflare Zero Trust's web-managed Tunnel, add a Published application route for that exact hostname to `http://127.0.0.1:3183` (host cloudflared). Leave HTTP Host Header unset or set it to the same public hostname, not 127.0.0.1; public requests must preserve Host and carry X-Forwarded-Proto: https. Enforce HTTPS at the edge; never send the token in an HTTP URL. Bypass caching for the entire Dashboard hostname, including assets and redirects; do not log query strings containing the token. Cloudflare Access is optional additional protection, not required for the application's authentication.
3. Paste the current public authorization URL from the private startup console directly in the browser. Verify 401 without cookies, 303 to / with a valid token, Secure __Host- cookie, page/assets/API access, and rejection of other origins. Keep both host port mappings on loopback; no published database or router port. SSH local forwarding remains an alternative. If cloudflared runs in a container, explicitly configure its private networking rather than publishing the admin port.

The application never derives a trusted host from forwarded headers. Origin must match the configured host, and all non-GET/HEAD operations require the exact Origin. Public HTTPS cookies are origin-bound and have the __Host- prefix; loopback cookies are separate and usable over local HTTP. No external authentication UI or frontend change.

### Optional direct LAN Dashboard

Use SSH local forwarding when transport encryption is required. For a trusted private LAN, choose the server's actual RFC1918 IPv4 (reserve it in DHCP if needed):

```sh
ip -br -4 addr show scope global
# Edit .env: ADMIN_LAN_IP=<actual-private-IPv4>
# Keep the existing ADMIN_PUBLIC_ORIGIN, key and database credentials.
docker compose -p amadeus-memory -f compose.yaml -f compose.lan.yaml config --quiet
docker compose -p amadeus-memory -f compose.yaml -f compose.lan.yaml up -d --build --no-deps --wait memory
```

The override adds only the explicit LAN IP:3183 mapping; the original loopback mappings stay available for cloudflared. The LAN authorization URL in private logs uses its own generated token, not the public/loopback token. Read only the latest URLs privately. Use the same two Compose files for future service updates while LAN access is desired. On other LAN machines, open the printed LAN authorization URL directly. Verify unauthenticated LAN GET returns 401, a correct LAN login works, an arbitrary Host is rejected, and public HTTPS and MCP still work. No database or API LAN port is added. LAN HTTP is unencrypted: memory, token and cookie can be intercepted by devices on the network; do not expose via router forwarding or untrusted Wi-Fi. Reserve the IP and use network isolation or SSH for untrusted networks.

### Upgrade Task write-time association and retire the TSP project label

Export the live database to the mounted backup disk with `bash ops/backup.sh /actual/hdd/mountpoint` before upgrading. Startup removes the obsolete `tsp_project` index and unsets the historical `project` field, preserving the Turn IDs, prose, creation/revision times and Task references. Do not infer new Project membership from those labels. This migration runs during initialization: rebuild and restart Memory with the existing database volume, then publish the new nine-tool Sites contract. Do not use a Host-only hot reload for this schema and API change. Preserve the export for recovery; validate the migration, transactional association/rollback and compression preserving later appends on a disposable database before production upgrade.

### Upgrade existing rolling memory to daily diaries

Export a logical backup first. Rebuild only memory with the same named volume; initializeDatabase creates the new diary table without deleting the old short_memory table. No automatic conversion of a rolling index into a dated diary, no fabricated historical override, and no changes to original Task/TSP content or IDs. Startup backfills missing createdAt from Snowflake allocation time and leaves the previous updatedAt unknown (null). New writes use the backend clock; take the backup before running this migration. Update Sites to the new contract after the service is available. Set MEMORY_TIME_ZONE explicitly if the default Asia/Shanghai is unsuitable; changing it later changes raw date membership and may require manually revising previously created diaries. Verify date/range and raw reads with real records before writing diaries.

### Active-development live mode

After the Cordis dependency lockfile is generated and committed, the first upgrade requires a complete Memory image rebuild. Subsequent compatible application/UI updates use the read-only Host/Client artifact and prompt mounts in compose.live.yaml, sourced from the sibling `memory` directory outside the checkout. Initial/replacement releases explicitly run `bash ops/publish.sh` with Memory stopped after building; routine `ops/reload.sh` builds locally, checks compatibility and publishes through the same function. Client metadata and HTML switch together in a single release snapshot. Ordinary branch switches, dependency installs and tests never publish. Keep the same Compose project and database volume, and include compose.lan.yaml if LAN is enabled. See [LIVE-RUNTIME.md](LIVE-RUNTIME.md) for exact commands and restart-required boundaries; do not send HUP to a non-live process.

## Acceptance and operation

Before directing the existing tunnel to the new service:
- Check imported counts and read several known TSPs by original Turn ID, including oldest/latest, same-session paging and metadata filters. Read the original Task UUID and compare all sources.
- Restart memory and surreal, verify the same IDs and contents persist; test database unavailable with authenticated health and read/write calls (no false success). Restore service.
- Verify unauthenticated API requests are rejected. Database port is not published. Host cloudflared can use http://127.0.0.1:3182 for the existing MCP route. The admin listener remains loopback-bound by default; use SSH forwarding, the explicit optional LAN binding, or the token-protected public HTTPS route.
- Verify remote authenticated health and known-record reads from an authorized client with the production API key; run writing acceptance only in the isolated test instance. Sites URL remains unchanged if the existing tunnel hostname is retained. Publish the nine-tool contract in sites-prompt.md after validating the new HTTP endpoints.
- Follow the Linux backups and recovery section; verify restore into a separate instance before enabling the timer or retiring JSON backups. Never use docker compose down -v for routine shutdown.
- Docker network isolation and host loopback mappings are required. Health failure does not automatically restart a running unhealthy container; use monitoring. The application starts only after DB readiness and fails closed on database errors.

SurrealDB version and container commands follow https://surrealdb.com/docs/running/docker and https://surrealdb.com/docs/reference/protocols/http-protocol . Runtime integration, image build, volume ownership and migration must be validated on the target host. Short Memory and the three private panel pages with shared Task maintenance have been implemented in source; their real integration acceptance is described in SHORT-MEMORY.md. Vector/graph search remains separate work.
