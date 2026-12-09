# Amadeus Memory

Private, harness-independent memory service. Node.js 26, pnpm 12.26.0, TypeScript, Hono, Zod, Axios, SurrealDB 4.0.2 / SurrealKV. Sites only forwards authenticated HTTP; the service is the memory source of truth. The current PR is a deployment draft, not a running-service upgrade.

- [DEPLOYMENT.md](DEPLOYMENT.md): Docker Compose, migration from old JSON, restart, backup and cutover.
- [SHORT-MEMORY.md](SHORT-MEMORY.md): Task lazy compression, daily Diary and Short Memory, management panel and acceptance.
- [sites-prompt.md](sites-prompt.md): complete nine-tool contract, including TSP identity, metadata and pagination.
- [AGENTS.md](AGENTS.md): current engineering constraints.

## Runtime

Copy compose.env.example to .env; reuse existing LOCAL_API_KEY, choose independent SURREAL_PASS. Run from this directory:

```sh
docker compose config --quiet
docker compose up -d --build --wait
```

On the Linux server, keep the named volume on SSD-backed Docker storage, put logical exports on the mounted HDD, and use `bash ops/backup.sh /actual/hdd/mountpoint` after migration. Both containers have bounded local logs; see DEPLOYMENT.md for disk checks, restore and systemd timer examples. Use the stable production project name `amadeus-memory`; test projects use separate names and credentials. For existing memory, follow the offline import steps in DEPLOYMENT.md instead of starting a new production service before migration. Database port is not published; API/admin host loopback ports 3182/3183 by default; optional compose.lan.yaml binds Dashboard to an explicit private IPv4 with a separate token. API bearer auth; Dashboard GET /?token=... exchanges the per-startup launch token for a signed cookie, then redirects to /. The independent token and signing key are generated in memory on every process startup; retrieve the authorization URLs from the private startup console (Docker logs), never the DEBUG stream. Restart invalidates both old token and cookies. No configured admin secret. Blank ADMIN_PUBLIC_ORIGIN keeps loopback-only access; optional configured HTTPS Dashboard hostname can use the web-managed Tunnel, separate from the existing MCP hostname. See DEPLOYMENT.md. Do not paste credentials or expose raw logs.

## Memory model

TSP: one turn's experience, stable Snowflake string ID, sessionId/turn, summary, nullable source/project/timestamp. Caller supplies identity; unknown event time stays unknown. New TSP summary text is capped at 16 KiB UTF-8; existing imports are preserved. Task: independent UUID, nullable summary, summarized and new reference arrays. New labor is accumulated without summarizing; default reading expands new records; fields/includeTSP project actual fields and optionally expand references. Compression explicitly replaces the Task. Diary: explicit date-keyed summary, replaceable without changing source records. Short Memory: yesterday’s diary or original TSPs plus today's raw TSPs by default; date/range/raw modes are available. The service renders Markdown without model calls. Tasks derive time spans from their source timestamps and are linked to raw days with actual experiences. Agent and private Web panel share the same memory operations; the home page is read-only. Requirements/project/asset indexing, vector search and graph queries are out of scope.

Legacy Task JSON {taskId,summary,sources} is converted on offline import. This is a deliberate contract change for Task tools; do not apply the new Sites schema to the running old FS service. The old runtime documentation remains accessible at [the previous revision](https://github.com/Ri0n72Y/agent-identity/blob/00e3b466db2e6efa3d4452918e414dc24d48b9f8/tools/amadeus-memory/README.md); old filesystem modules and tests are retained for historical compatibility/reference, not the live runtime. Legacy init and FS_ROOT commands are not part of Docker deployment.

## Private frontend

The memory panel is a React/TypeScript application in src/admin/ui, composed from locally maintained shadcn-style primitives. No CLI or external browser assets. Use pnpm 12.26.0, pinned by packageManager in package.json and shared by local installation, CI and Docker. Dependency build approval is recorded in pnpm-workspace.yaml. Run `pnpm install --frozen-lockfile` and `pnpm build:admin` before starting the source server; Docker builds the fixed assets automatically. Short Memory is the read-only homepage (/); TSP (/tsp), Task (/task), DEBUG (/debug) are sidebar routes. React Router owns navigation and applied URL filters (TSP metadata, Short date/range/view/raw). Zustand with Immer owns the active detail, source records keyed by Turn ID, edit drafts and explicit async reads/writes. Persist uses sessionStorage for unsubmitted drafts only; closing/reopening a record restores its draft, and confirmed data is fetched from the database. If browser storage fails, the storage adapter stops further persistence attempts in the current page and reports memory-only draft mode. Database reads/writes continue normally; a page reload may lose recent drafts or restore the last stored version. Refresh updates lists without remounting them. Task offers a reference-only mode for oversized expanded reads; it preserves the draft and allows individual source reads without treating unloaded TSPs as absent. Task and TSP reuse the same TSP edit panel; inside a Task it opens inline, allowing TSP correction while preserving the Task draft. The modal backdrop is inert; outside clicks and Escape never dismiss it, and the explicit Keyline X close is disabled only while a request is pending; unsubmitted drafts survive closing/reopening in the same tab. TSP correction uses the existing /tsp/write operation and preserves its identity and metadata. The debug component owns xterm and polling, cleaning up on route exit. Build the frontend before running the existing test suite. Local visual acceptance is separate from CI.

## Verification

`pnpm typecheck` and `pnpm test` cover the existing unit/pure behavior. Real SurrealDB and HTTP acceptance uses `src/check-short.ts --disposable` (current launch token via stdin, see DEPLOYMENT.md) followed by `src/check.ts` in a fresh, isolated Compose project only; both scripts write test data. Never run them against a production database or after importing real memory. Production verification uses authenticated read-only health and known-record reads. Verify migration, restart, offline failure and backup/restore on the target host before cutover. Do not interpret passing pure tests as database integration acceptance.
