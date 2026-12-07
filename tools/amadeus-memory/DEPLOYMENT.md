# SurrealDB migration and Docker deployment (draft)

The production entry point now uses SurrealDB 4.0.2 / SurrealKV. This is a single-node, single application writer deployment, not a HA cluster. The original filesystem services are retained only for legacy tests and rollback/reference, not used by start.ts. No new dependency. The Short Memory extension adds three tools; Task set/get/list are renamed to set_task/get_task/list_tasks and use summarized/new instead of sources; get_task supports fields/includeTSP. New TSP summaries are capped at 16 KiB UTF-8; imports preserve existing text. Publish updated Sites only at cutover. See [SHORT-MEMORY.md](SHORT-MEMORY.md). The HTTP RPC client uses bound JSON values, a 15-second timeout, no redirects or retries. TSP record IDs are original decimal Snowflakes, with an internal padded decimal orderKey; Task UUIDs and references are unchanged. The dedicated DB uses root credentials for schema initialization in this first private deployment; do not share this server with other applications. A scoped runtime account and separated schema bootstrap should precede a shared or multi-tenant deployment.

## Prepare

- Stop the old service and take a private copy of the actual FS_ROOT and existing connector.env. Retain both until the new service passes acceptance. Do not run both writers against the same memory corpus. Source files must already have canonical turnId and nullable source/project/timestamp (the previous running version migrates legacy files). Do not fabricate missing IDs.
- Copy compose.env.example to .env (ignored). Reuse LOCAL_API_KEY, set SURREAL_USER and a strong independent SURREAL_PASS and ADMIN_PASSWORD (at least 16 characters; management username admin). Keep credentials private and restrict Docker host access.
- Run commands in tools/amadeus-memory. Docker Compose v2 is required. Build first and inspect configuration without printing secrets to shared logs.

```sh
docker compose config --quiet
docker compose build
docker compose up -d --wait surreal
docker compose ps
```

## Import (application stopped)

Set the absolute host path to the backup's FS_ROOT. Bind it read-only. The migration preflights all source files, checks source IDs, imports TSPs before Tasks, converts legacy sources into summarized with new:[], preserves UUID and text, and never overwrites conflicting records. If an older draft SurrealDB volume already contains non-disposable data, export it and arrange migration before upgrade; this importer targets canonical legacy FS backups, not old draft database tables. It is repeatable when destination records are identical. A failure can leave a partial import. The importer reports its stage, relative source file or destination record ID, safe error category and confirmed/imported counts (confirmed includes identical existing records; an uncertain write is not counted). Fix the cause, rerun against the same stopped destination, or restore a clean destination. Do not start the application until import succeeds. No destructive cleanup is automatic.

```sh
docker compose stop memory
docker compose run --rm --no-deps -v "/absolute/path/to/backup:/legacy:ro" memory node src/database/migrate.ts /legacy
docker compose up -d memory
docker compose ps
docker compose logs --tail=50 memory
docker compose exec memory node src/check.ts
```

On Windows use the actual absolute backup path (Docker Desktop must be permitted to mount it). The acceptance script writes disposable check records and validates the API, not the old JSON paths. Existing pnpm test cases exercise the legacy filesystem service; a green result does not certify SurrealDB. Run pnpm typecheck, pnpm build:admin and pnpm test on the source (the path-filtered CI runs these together). Docker builds the React assets in a build stage and serves only the fixed local outputs. Run the real acceptance script inside the built container. Use a private test instance before production import. For rollback before cutover, stop the new service and resume the unchanged old service. After new production writes, the old JSON backup is stale: do not revert traffic without reconciling the new records.

## Acceptance and operation

Before directing the existing tunnel to the new service:
- Check imported counts and read several known TSPs by original Turn ID, including oldest/latest, same-session paging and metadata filters. Read the original Task UUID and compare all sources.
- Restart memory and surreal, verify the same IDs and contents persist; test database unavailable with authenticated health and read/write calls (no false success). Restore service.
- Verify unauthenticated API requests are rejected. Database port is not published. Host cloudflared can use http://127.0.0.1:3182; keep admin port 3183 private. For remote admin, use SSH local port forwarding to host loopback; do not tunnel it publicly. The current admin Host/Origin guard expects 127.0.0.1:3183. If cloudflared runs in a container, configure its network and API-only ingress separately, not the admin endpoint.
- Run remote acceptance from an authorized client with the same API key. Sites URL remains unchanged if the existing tunnel hostname is retained. Publish the nine-tool contract in sites-prompt.md after validating the new HTTP endpoints.
- Configure scheduled backups with SurrealDB export or a consistent stopped-volume snapshot; verify restore into a separate instance before retiring JSON backups. Never use docker compose down -v for routine shutdown.
- Docker network isolation and host loopback mappings are required. Health failure does not automatically restart a running unhealthy container; use monitoring. The application starts only after DB readiness and fails closed on database errors.

SurrealDB version and container commands follow https://surrealdb.com/docs/running/docker and https://surrealdb.com/docs/reference/protocols/http-protocol . Runtime integration, image build, volume ownership and migration must be validated on the target host. Short Memory and the three private panel pages with shared Task maintenance have been implemented in source; their real integration acceptance is described in SHORT-MEMORY.md. Vector/graph search remains separate work.
