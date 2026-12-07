# AGENTS.md — Amadeus Memory

## Current transition (supersedes conflicting historical instructions below)

Use SurrealDB 4.0.2 with SurrealKV and Docker Compose, one application writer initially. The database is authoritative; old filesystem implementation is retained only for historical tests/migration/rollback. Preserve external protocol and IDs. Use bound HTTP RPC via Axios. Do not log database payloads or credentials. Keep API bearer auth and management listener private; publish only loopback ports. See DEPLOYMENT.md. Short Memory v0.1 is a single JSON reference index (no duplicate text), Agent-driven semantic rolling and deterministic rendered views; task ranges may split or merge without changing TSP facts. See SHORT-MEMORY.md. The three memory panel pages are private and read-only, protected by independent ADMIN_PASSWORD; the previous DEBUG remains. No vector/graph/model integration yet. Validate real database behavior before deployment.

## Purpose and scope

Amadeus Memory is a harness-independent memory and continuity service. Ordinary ChatGPT Web currently reaches its local HTTP service through a private Sites MCP plugin and Cloudflare Tunnel. Cloudflare Access is optional. The current target is Windows with Node.js 26 and pnpm.

Expose domain-level TSP and memory operations, not physical file paths, to Agents. Keep protocol semantics in the owning domain service and storage details in FileSystemService. Do not invent TSP or memory schemas; recover the agreed protocol before implementation. Generic file HTTP routes are removed; keep filesystem operations internal. TSP write input retains dsh-tsp PR #29 sessionId/turn/summary and adds optional source/project/timestamp. Local stored records add a stable Snowflake turnId and nullable origin metadata; the DSH protocol is unchanged. Never infer event time from allocation or filesystem dates. Preserve known metadata on omitted/null values and reject conflicting source on an existing turn. Filter by actual metadata through get_tsp; do not create a generic search framework. Task Summary v0.1 uses UUIDv4 taskId, summary and explicit Turn ID sources. Do not add other fields or task-board metadata. The current Harness performs semantic compression using the fixed, version-controlled Markdown prompt returned by get_prompt, and set_task_summary only validates and persists. No model calls, generic prompt management or automatic generation. Sites only forwards. Startup migrates old local records and rebuilds the in-memory ID index; one process owns the storage root. The current private panel and Docker configuration are in scope as described above. Do not introduce a local MCP server, mcpo, Python, Git persistence or agent orchestration for the current scope.

## Engineering

- Investigate existing implementations, upstream documentation and published packages before implementing unfamiliar infrastructure. Prefer proven solutions or relevant reference code; do not add a dependency solely to wrap a simple native operation. Explain substantial dependency changes before adopting them.
- Use TypeScript with native Node execution and pnpm. Use Hono for HTTP, Zod for runtime input validation, Axios for outbound HTTP requests, and `node:fs/promises` for filesystem operations. Do not introduce another framework or build pipeline without a demonstrated need.
- Prefer functions and explicit data flow. Keep deterministic parsing, validation and transformation pure where practical; isolate filesystem, network and process effects behind clear functions. Give necessary mutable state a single owner and controlled mutation paths. Judge purity by behavior, not syntax.
- Decompose by actual responsibility. Keep files and functions cohesive, contracts readable, and control flow easy to trace. Extract shared code when reuse or an existing boundary warrants it; avoid speculative abstractions, forwarding layers, class hierarchies and generic utility collections.
- Investigate the underlying cause before fixing a defect. Repair the responsible boundary rather than adding compensating checks around unrelated callers. Preserve existing behavior unless a change is required.

## Architecture and data

- `start.ts` composes configuration, `createFileSystem(root)`, `await createTspService(fs)`, `createTaskSummaryService(fs, tsp)` and `createApp(tsp, tasks, token)`. Hono handlers depend on TspService and TaskSummaryService; its persistence depends on FileSystemService, not on a particular filesystem implementation. Use an interface and factory; do not add a DI container or unused storage backends.
- Sites is a forwarding adapter only; local service owns memory data and queries. The calling Agent/Harness obtains and explicitly supplies sessionId on every write; Sites must not derive it from MCP metadata, generate it or track session state. Preserve/export any legacy Site notes before retiring the tools. Keep HTTP transport and authentication separate from file operations. Keep path validation in the filesystem boundary, not solely in HTTP handlers. The service must enforce its own access policy.
- Configuration and workspace paths must remain independent of the shell working directory. Default to the project-local `dist/probe` and `dist/runtime/connector.env`; allow the storage root to be configured through `FS_ROOT`. Keep credentials and runtime data out of Git and outside the exposed workspace.
- Maintain a small, explicit HTTP API. When changing its contract, update the README, Sites adapter instructions and relevant acceptance checks together. Do not expose arbitrary command execution, URL forwarding or unrestricted host paths.

## Safety

- Preserve loopback binding and bearer authentication; Cloudflare Access is an optional additional remote security layer. Reject unauthorized requests before performing file operations. Never disclose secrets or raw exceptions containing credentials. Emit local debug-level JSON diagnostics for startup, HTTP lifecycle, TSP persistence and safe failures; use request IDs for correlation, not raw headers, bodies, summaries or query strings. Logs containing paths are private. Serve the debug terminal on a separate loopback port with exact Host and same-origin checks, no shell access, no CDN, no generic asset or file route, bounded ephemeral log history. Never expose the admin listener through the Tunnel or Sites.
- Keep all operations within the designated workspace. Preserve traversal, reserved-name, link, special-file and size checks, including Windows-specific cases. Do not treat lexical path checks as a security boundary.
- Preserve data integrity: serialize in-process mutations, use same-directory replacement where appropriate, and do not automatically retry uncertain writes. Native FS guards are not a race-free sandbox; use a dedicated owner-controlled test directory until the production isolation boundary is established.

## Verification

Follow the repository's [effective-testing skill](../../.agents/skills/effective-testing/SKILL.md). Test consequential behavior, not framework internals or source structure. Prefer real temporary files, Hono requests and the existing Axios acceptance check over mocks. Add or modify tests only when they protect an independently meaningful behavior or failure mode.

Run the relevant checks from this project:

- `pnpm install --frozen-lockfile` when dependencies need installation.
- `pnpm run typecheck` and `pnpm test`.
- `pnpm run check` against a running local service when changing integration behavior.

Fix relevant failures before claiming completion. Distinguish static checks, local runtime tests, remote tunnel tests and actual ordinary Chat acceptance. Report checks not run and why. Do not expose real memory data or publish a public route merely to run tests.

See the [README](./README.md) for the current API and operating instructions. The repository's [function-first reference](../../library/function-first-cordis-plugin-programming.md) is useful for its data-flow and effect-ownership principles; its Cordis-specific conventions do not apply to this service.
