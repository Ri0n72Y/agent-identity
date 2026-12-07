# AGENTS.md — Amadeus Memory

## Purpose and scope

Amadeus Memory is a private, harness-independent memory and continuity service. Node.js 26, TypeScript, pnpm, Hono, Zod, Axios and SurrealDB 4.0.2 / SurrealKV are the current runtime. Deploy via Docker Compose with a single application writer. See DEPLOYMENT.md and SHORT-MEMORY.md. The old JSON implementation is retained only for historical tests and import/rollback reference, not a live storage backend. Migration is an explicit offline import from a read-only backup, preserving IDs.

Expose domain-level operations, not generic file/command APIs. TSP accepts caller-supplied sessionId/turn/summary, optional source/project/timestamp, preserves stable decimal-string Snowflake Turn IDs, and never invents event times or origin labels. Task uses UUIDv4 taskId, nullable summary and two disjoint Turn ID lists summarized/new. New labor is recorded without mandatory compression; no task-board metadata. get_task selects actual fields via fields/includeTSP; routine default expands only new. Short Memory Markdown contains summary prose, pending indicators and only necessary record locators; no Task source ID lists or bulk expansion of Task TSP text. New TSP summary writes are limited to 16 KiB UTF-8; preserve existing imported text. Short Memory is a reference-only index with revision and processed allocation cursor. The Agent performs semantic grouping, splitting and compression; service performs deterministic queries and rendering. One designated Agent maintains Short Memory; each Task has one responsible writer by convention. Compression is explicit and lazy. No invalidation flag, cascading Task updates or automatic re-generation on TSP writes. Preserve stable references and historical compression; reconsider sources only when needed. No automatic model calls, scheduler, vector/graph integration or additional storage frameworks.

## Engineering

- Investigate upstream documentation and existing implementations before introducing unfamiliar infrastructure. Prefer proven solutions; do not add dependencies just to wrap simple operations.
- Use functions and explicit data flow. Keep deterministic parsing, validation and transformation pure where practical; isolate network, database and process effects. Give mutable state a single owner. Decompose by responsibility, not speculative abstractions.
- Repair the responsible boundary rather than compensating elsewhere. Preserve existing behavior and contracts unless changes are required.
- Keep SQL fixed or assembled only from known field names; bind values through HTTP RPC. Avoid protected SurrealQL parameter names. Serialize in-process mutations; use transactions for changes that must be atomic. Do not automatically retry uncertain writes. Do not claim multi-writer guarantees.
- Keep prompt names fixed and version-controlled. Sites is a forwarding-only adapter, never a memory store, model caller or Session ID generator. Update README, SHORT-MEMORY.md, Sites contract and relevant acceptance when changing interfaces.

## Architecture and safety

- start.ts initializes SurrealDB and composes database memory, catalog, Short Memory, authenticated Hono API and separately authenticated admin app. Keep secrets out of Git, logs and browser code. Do not log raw bodies, SQL parameters, headers or exceptions containing credentials. Use request IDs and safe failure diagnostics.
- Docker exposes only host loopback API/admin ports; DB port remains unpublished. Cloudflare Tunnel routes only the bearer-authenticated API, never admin. Panel uses independent ADMIN_PASSWORD and exact Host/Origin guards; access remotely by SSH local forward. Private Task maintenance shares the same domain routes and schema as the API; fixed local assets only, no shell or arbitrary file routes.
- The owner must retain a private legacy backup until migration and restart/restore acceptance pass. Do not run parallel writers against the same corpus. No destructive cleanup or silent fallback.

## Frontend maintenance

Use React/TypeScript with shadcn/ui for the management panel migration. Follow [react-component-coding](../../.agents/skills/react-component-coding/SKILL.md), [react-component-review](../../.agents/skills/react-component-review/SKILL.md), and the [upstream shadcn skill](https://raw.githubusercontent.com/shadcn-ui/ui/refs/heads/main/skills/shadcn/SKILL.md). Use the project's pnpm runner and official registry CLI to initialize/add only necessary components, commit generated source and the frozen lockfile, and verify the actual frontend build. Keep feature state and effects in functional components, private same-file Views for real presentation boundaries, and no mechanical wrappers or new global state framework. Reuse existing authenticated HTTP routes; no browser secret or public admin route. Keep the independent DEBUG terminal unchanged unless a real reuse need arises. Until the React build is available, retain the existing runnable panel; do not substitute hand-written shadcn lookalikes or unfrozen dependencies.

## Verification

Follow [effective-testing](../../.agents/skills/effective-testing/SKILL.md). Test consequential behavior, not source structure; prefer actual database/API acceptance and pure transformation tests over mocks. Run pnpm typecheck, pnpm test and the existing HTTP check. Run check-short.ts --disposable only on a fresh isolated test database; never mutate a production index for testing. Verify import, restart, failure semantics and backup/restore before cutover. Distinguish actual runtime checks from static review; report unrun checks. UI visual acceptance is the owner's task; do not add automated click tests without need.
