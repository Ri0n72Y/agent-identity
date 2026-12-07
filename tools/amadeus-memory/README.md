# SurrealDB deployment transition (draft)

The default runtime now targets SurrealDB rather than JSON storage. [Short Memory rolling reference index and private panel](SHORT-MEMORY.md) describe the current nine-tool contract and management interface, including single-Agent maintenance ownership and dependent Task review markers after source corrections. See [DEPLOYMENT.md](DEPLOYMENT.md) for the new startup, import, backup and acceptance procedure. The material below describes the previous filesystem implementation and remains as historical protocol/migration reference; old filesystem startup and direct JSON read commands do not apply to the new runtime.

# Amadeus Memory

Amadeus Memory is a harness-independent memory and continuity service in development. A private ChatGPT Sites MCP plugin calls its local HTTP service via Cloudflare Tunnel, with bearer authentication and optional Cloudflare Access. The service uses Hono, Zod, native Node filesystem and Axios for acceptance checks. The filesystem service is injected into the HTTP application; the configured storage directory is independent of the application code.

No local MCP SDK, mcpo, Python, Git writes or Docker configuration. A separate local-only read-only diagnostics UI is included. Start with disposable data only. Ordinary Chat has successfully invoked the Sites probe and reached the local /health endpoint over the tunnel (HTTP 200). TSP write/get contracts are implemented against the three-field record in dsh-tsp PR #29. Generic file HTTP routes have been removed; filesystem operations are internal. The local TSP extension adds independent Turn IDs and source metadata; Task Summary v0.1 is experimental. Other memory contracts remain undefined. Runtime checks remain acceptance gates.

## Rename migration (from tools/local-connector)

Stop the old Node service before updating. From the repository root, after pulling this branch, move the old ignored runtime directory into the new project if the destination does not exist:

```powershell
if (Test-Path tools/local-connector/dist) {
  if (Test-Path tools/amadeus-memory/dist) {
    throw "Destination dist already exists; reconcile manually without overwriting credentials."
  }
  Move-Item tools/local-connector/dist tools/amadeus-memory/dist
}
cd tools/amadeus-memory
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
pnpm run start
```

If using a custom FS_ROOT, retain that absolute path in connector.env. Do not regenerate an existing API key: the existing Site relies on it. The old directory may still contain ignored node_modules or other local files; Git does not move ignored data automatically. No change to the public hostname, port or authentication variable names is needed.

## Windows: run locally

Install Node 26 and pnpm. In PowerShell, from the repository:

```powershell
cd tools/amadeus-memory
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
pnpm run init
pnpm run start
```

The first init creates a random LOCAL_API_KEY in dist/runtime/connector.env (never overwrites an existing file). The default workspace is dist/probe. Both paths are relative to the amadeus-memory project directory, not the current shell directory. The entire dist directory is Git-ignored. Keep the key private. Existing AppData files are not automatically migrated or deleted; if you need them, stop the service and move the relevant files into the corresponding new directories yourself. If upgrading the original mcpo launcher, rename MCPO_API_KEY to LOCAL_API_KEY in the credentials file. The server binds to 127.0.0.1:8000 only.

To use another dedicated test folder, create it yourself and add FS_ROOT=C:/path/to/probe to dist/runtime/connector.env, optionally PORT=8000. Use an absolute path. The service rejects roots overlapping its credential directory or containing the user home directory. Do not put credentials, repository metadata, junctions, or links in the workspace; do not expose your home directory or the real memory store yet. Storage must be accessible through native filesystem paths; network storage can be mounted later.

In a second terminal, from the same directory:

```powershell
pnpm run check
```

The check uses Axios against the running HTTP server and verifies the actual files on disk. It leaves a unique test directory. Tests use real temporary files and Hono requests; no filesystem mocks. Do not proceed to Cloudflare until typecheck, tests and check pass.

## Local admin: debug terminal

Starting the service also starts a separate read-only web UI at http://127.0.0.1:<ADMIN_PORT>. By default ADMIN_PORT is PORT + 1 (e.g. API 3182 → admin 3183; API 8000 → admin 8001). To override, set ADMIN_PORT in dist/runtime/connector.env. The ports must differ. Keep Cloudflare Tunnel pointed exclusively at the API port; never forward the admin port.

The UI uses locally installed MIT-licensed [xterm.js](https://github.com/xtermjs/xterm.js) 5.5.0 and FitAddon 0.10.0, served as fixed static assets without CDN or frontend build tooling. It is not a shell: no command input, file browsing or memory management. The logger retains the latest 500 events in process memory; the browser fetches only new events roughly once per second, formats timestamps in local time and correlates request IDs by their first eight characters. It reconnects automatically, indicates a restart or expired buffered events, and supports text selection and clearing the current view. Clear does not delete server logs. No log persistence is added. Console JSON remains unchanged.

The admin listener binds to 127.0.0.1 only, requires its exact Host and rejects cross-origin browser requests. It is intentionally unauthenticated for the trusted local desktop; do not expose it to another machine, port-forward it or proxy it through Sites. Any local process can read this local-only diagnostic feed. Browser logs and console output are private. A missing dependency or occupied admin port must be resolved before starting; no change to the API key, Sites or TSP storage is needed.

## Runtime debug logs

Debug logging is always enabled and uses one JSON line per event on the local terminal; the local admin also consumes the same events. Startup reports the configured workspace, host and port. Every HTTP request, including rejected/unknown requests, reports a server-generated request ID, method, known route (or <unmatched>), final status and elapsed milliseconds. TSP storage operations report relative record/directory paths, sizes, counts and completion only after the corresponding filesystem operations succeed. The same request ID correlates HTTP and TSP events; responses expose X-Request-Id. Validation and filesystem failures have safe diagnostic events. Neither authorization headers, query strings, summary contents nor raw exceptions are logged. The relative paths contain hex-encoded session identifiers (reversible); treat logs as private. No file log rotation or additional persistence is introduced.

Example events (abbreviated): service.listening → http.request → tsp.write.begin → tsp.write.complete → http.response. A successful Site tool reply is not acceptance evidence unless the local process reports the write and the expected JSON exists on disk. A stopped or unreachable origin must cause the Site operation to fail, not return a cached success.

## TSP API

All endpoints require Authorization: Bearer LOCAL_API_KEY. JSON requests and responses.

| Method and route | Arguments | Success |
| --- | --- | --- |
| GET /health | none | {ok:true} |
| POST /tsp/write | sessionId,turn,summary, optional source/project/timestamp | {ok:true,turnId:string} |
| POST /tsp/get | turnId | {records:[record],nextBeforeTurn:null} |
| POST /tsp/get | sessionId,turn | {records:[record],nextBeforeTurn:null} |
| POST /tsp/get | sessionId, optional beforeTurn, optional limit | {records:[record,...],nextBeforeTurn:number or null} |

The required TSP write input preserves three fields, matching [DSH TSP PR #29](https://github.com/Ri0n72Y/agent-identity/pull/29):

```json
{"sessionId":"example-session","turn":7,"summary":"我根据用户的请求完成了……"}
```

The caller supplies a stable, globally unique Session ID (use the real Harness ID if available) and positive safe-integer turn number. A normal Chat tool does not automatically receive those identifiers; use an explicit, stable caller-supplied ID and turn number if the platform does not expose them. Never fabricate a native Session identity or pretend a manually assigned turn is the native sequence. A summary describes one completed turn in first person: user request, actual tools and results, failed attempts and concise causes, and the final response or deliverable. Earlier turns are context, not part of the selected turn. No server-side model call or automatic triggering.

Write creates or replaces exactly that Session/turn. The local stored/read record adds turnId, an independent decimal-string Snowflake allocated by the service, plus nullable source, project and timestamp. Replacement preserves it. Records remain under FS_ROOT/tsp/turn-summary/<UTF-8-hex-session-id>/<turn>.json; the DSH plugin protocol itself is unchanged. No automatic retry. A single record is limited to 1 MiB serialized JSON; Session IDs must be nonblank, well-formed Unicode and at most 120 UTF-8 bytes. These are local transport/storage constraints, not new TSP fields.

Get with turnId alone or sessionId plus turn returns that record or HTTP 404. Without turn, returns the most recent up to limit (default 10, max 20), ordered oldest to newest, with a roughly 4 MiB record payload budget. For an older page pass nextBeforeTurn as beforeTurn (exclusive); null means no more older records. Missing sessions return an empty page. The existing filesystem listing is bounded at 1000 entries; larger directories return HTTP 409 for page queries rather than silently returning an incorrect latest page. Exact reads remain available. Malformed or mismatched persisted records fail rather than being silently skipped.

A bearer key grants access to all configured TSP sessions; Session ID is not an authorization boundary. Use disposable data only until real identity/project isolation is designed. No generic file or arbitrary path HTTP routes.

## Turn identity and legacy migration

Local Turn IDs are Snowflake-style decimal strings (41-bit timestamp since 2020-01-01 UTC, 10 worker bits fixed to zero, 12 sequence bits). Use strings across JSON/MCP, never JS numbers. IDs are independent of session and turn number, and remain stable on re-summary. A single service process owns the storage root; do not run another writer on the same root. This is not a distributed Snowflake service.

Startup scans the existing TSP files, checks stored identities and duplicate IDs, reconstructs an in-memory ID index and its high-water mark, then assigns IDs to old three-field records and fills missing metadata with null using atomic per-file replacement. Existing Session/turn paths and original fields are unchanged. Stop the old process and back up FS_ROOT before upgrading. Interrupted migration resumes on next start without reassigning IDs already written. A truncated startup listing or malformed record fails closed; this file-based experiment uses the existing 1000-entry listing bound. Records must not be edited externally while the service runs. Snowflake time represents allocation/migration time, NOT historical event time. Rollback and sequence exhaustion advance logical time; restart uses the highest persisted ID. No new on-disk counter or secondary index.

## TSP source metadata

A stored TSP adds three nullable fields to the independent turnId and existing Session/turn/summary:
- source: original Harness, e.g. chatgpt or dsh (nonblank trimmed label, max 64 characters).
- project: actual project name supplied by the Agent/caller (nonblank trimmed label, max 256 characters).
- timestamp: original turn event time (use the user-message/turn-start time if actually observed; ISO 8601 with timezone, normalized to UTC milliseconds). Unknown historical times remain null. This is not server receipt time, file mtime, or Snowflake allocation time.

POST /tsp/write accepts optional source, project and timestamp, each nullable. A new record stores null for unavailable values. Re-summarization preserves existing non-null metadata if the corresponding field is omitted/null. Explicit non-null project/timestamp may correct known facts. A different non-null source on the same Session/turn returns 409 rather than overwriting another Harness's turn. Session IDs must remain globally unique across Harnesses; namespace caller-assigned IDs when necessary. Metadata is not an authorization boundary. Do not invent source/project/time or native identifiers.

Migration supports both original three-field files and four-field files with turnId. On startup, fill missing fields with null; preserve existing IDs, original summary, Session/turn and path. For previously reconstructed archives whose origin is known, backfill by writing the identical original summary and actual source/project/time to the original Session/turn; never guess timestamps. No automatic attribution from names or text, and no hard-coded personal archive IDs.

POST /tsp/get additionally accepts a metadata filter object: source?, project?, from?, to?, beforeTurnId?, limit?. At least one of source/project/from/to is required; exact matching for labels, combined with AND. from is inclusive and to exclusive, both offset-aware ISO timestamps; from must precede to. Time filters exclude unknown timestamps. A bounded in-memory index built from existing records is updated on successful writes. Returns {records, nextBeforeTurn:null, nextBeforeTurnId:string|null}; records ordered by ID allocation (oldest-to-newest), NOT event time. Use nextBeforeTurnId as exclusive beforeTurnId with the same filters for older pages; sort actual known timestamps for time-oriented presentation. Existing exact and Session-page result shape is unchanged. No unfiltered global scan endpoint, separate persisted index, full-text search or semantic ranking.

Session identity is the responsibility of the calling Agent/Harness. Every write must explicitly provide sessionId. The adapter passes it through unchanged; it never derives it from MCP request metadata or creates a fallback identity. ChatGPT documents an anonymous tool-call session identifier in the [Plugins Reference](https://developers.openai.com/plugins/reference), but that does not establish direct access to it by the conversation model. Native identity retrieval by an Agent remains unverified. If unavailable, use a stable explicitly assigned Session ID, without claiming it is a native identifier. Project and event timestamp are also caller-provided; Sites does not infer them or silently stamp historical events.

## Task Summary API (experimental v0.1)

The current Harness generates summaries using the standard Markdown prompt maintained at `prompts/task_summary.md`. Call `get_prompt({name:'task_summary'})` to obtain it, retrieve the source TSPs, use relevant current context, then call `set_task_summary`. The authenticated POST /prompt/get accepts exactly {name:'task_summary'} and returns {name,prompt}. No path arguments, prompt editing, prompt registry database, model/API calls, or automatic generation are implemented. Sites forwards these requests without embedding its own copy of the prompt.

The Agent compresses selected completed TSPs into approximately one turn-summary of what I completed, how and the deliverable, preserving unresolved items that matter to recovery. The service only stores and retrieves the result.

```json
{"summary":"我完成了任务……","sources":["925000000000000000","925000004194304000"]}
```

Source IDs above are illustrative; supply existing Turn IDs from get_tsp. Sources are 1–100 unique decimal strings and may cross Sessions. Task identity is independent of Session.

| Method and route | Arguments | Success |
| --- | --- | --- |
| POST /task-summary/set | summary, sources, optional taskId (UUIDv4) | {ok:true,taskId:string} |
| POST /task-summary/get | taskId | {taskId,summary,sources} |

Omit taskId on creation to allocate a native randomUUID; pass a stable UUID on replacement (or caller-assigned creation). No automatic retry of a creation with no ID. UUIDs are normalized to lowercase and saved in FS_ROOT/task-summary/<taskId>.json. Missing source returns 422 before modifying the task; invalid input 400; missing task 404. Get does not eagerly load source texts; use get_tsp with an individual turnId when needed. References identify records, not immutable versions: re-summarization preserves IDs and may require manually refreshing a Task Summary. No project/time metadata, search, automatic classification, or task board. The same bearer and debug boundaries apply.

## Cloudflare

The current deployment uses a named Tunnel and Hono bearer authentication without Access. Route the configured hostname to http://127.0.0.1:8000 (adjust the port if configured). Run cloudflared on the same Windows computer; use the dashboard instructions or cloudflared.example.yml for a locally managed tunnel. Keep tunnel credentials outside the workspace. Access Service Auth can optionally be added across the entire hostname; if enabled, configure both CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET in connector.env. Use disposable test data only. Run:

```powershell
pnpm run check --remote https://connector.example.com
```

Replace the origin with your actual hostname. The check verifies bearer authentication and actual disk changes via HTTPS, plus independent Access rejection when both service token settings are supplied. If authentication fails, disable the public route. Do not publish an unauthenticated origin.

## Sites

Update the existing private Amadeus Memory Site using sites-prompt.md. Preserve its server-side secrets and ping_local. Sites is strictly a forwarding adapter, not a memory store. Register write_tsp, get_tsp, get_prompt, set_task_summary and get_task_summary after updating the local service; not generic file tools. Export/preserve the existing Site probe note before retiring read_note/write_note; do not delete or silently migrate that experiment. After the local checks pass and the MCP update is published, verify correlated local debug events, actual JSON persistence, restart retrieval and failure while the origin is stopped in ordinary Chat. Other memory tools are deferred.

## Safety boundaries

- The service is intended for a dedicated owner-controlled test directory; native path checks cannot eliminate all link-swap/TOCTOU races or platform-specific reparse-point behavior. Do not expose a directory that other untrusted local programs can mutate. Links and hard-linked regular files are rejected on inspected paths; reserved names and Windows alternate streams are blocked.
- Same-directory rename provides atomic replacement where supported, not crash durability. Mutations are serialized in one service instance; other editors or processes are not locked. Never assume a remote timeout means a write did not happen.
- Root and credentials are separate; no generic system access or arbitrary URL forwarding. Local data read by tools is transmitted to ChatGPT. A production sandbox, real memory directory and container deployment remain out of scope.
- Stop the tunnel and service when not needed; revoke compromised secrets. On Windows, ensure the credentials file/directory has private user ACLs. The POSIX creation mode is not a Windows ACL mechanism.

References: [Hono Node](https://hono.dev/docs/getting-started/nodejs), [Node filesystem](https://nodejs.org/api/fs.html), [Filesystem MCP reference](https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem) (design reference only), [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/), [Access service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/), [Sites hosting](https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites).
