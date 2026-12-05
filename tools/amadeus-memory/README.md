# Amadeus Memory

Amadeus Memory is a harness-independent memory and continuity service in development. A private ChatGPT Sites MCP plugin calls its local HTTP service via Cloudflare Tunnel, with bearer authentication and optional Cloudflare Access. The service uses Hono, Zod, native Node filesystem and Axios for acceptance checks. The filesystem service is injected into the HTTP application; the configured storage directory is independent of the application code.

No local MCP SDK, mcpo, Python, Git writes, UI or Docker configuration. Start with disposable data only. Ordinary Chat has successfully invoked the Sites probe and reached the local /health endpoint over the tunnel (HTTP 200). Semantic TSP and memory contracts are not implemented yet. The existing file HTTP API is transitional test infrastructure, not the intended MCP interface. Disk round-trip and post-rename runtime checks remain acceptance gates.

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

## Transitional file API (test workspace only)

All endpoints require Authorization: Bearer LOCAL_API_KEY. JSON requests and JSON success responses. Paths are relative, separated by /; . means the root directory. Absolute paths, traversal, links, special files and reserved names are rejected. Parents must exist before writing; directories/create supports nested paths.

| Method and route | Arguments | Success |
| --- | --- | --- |
| GET /health | none | {ok:true} |
| POST /files/list | path | {entries:[{name,type}],truncated} |
| POST /files/read | path | {content} |
| POST /files/write | path,content | {ok:true} |
| POST /files/append | path,content | {ok:true} |
| POST /files/edit | path,edits:[{oldText,newText}],dryRun? | {applied,content} |
| POST /files/search | path,query | {matches:[{path,kind,line?}],truncated} |
| POST /files/info | path | {type,size,modifiedAt} |
| POST /directories/create | path | {ok:true} |

UTF-8 text, 1 MiB per file and 2 MiB per request. Edit matches exact text once per replacement, or fails without writing. Search matches names and text case-insensitively; bounded entries, content and results, with a truncation flag. No automatic mutation retries or generic arbitrary HTTP/command routes.

## Cloudflare

The current deployment uses a named Tunnel and Hono bearer authentication without Access. Route the configured hostname to http://127.0.0.1:8000 (adjust the port if configured). Run cloudflared on the same Windows computer; use the dashboard instructions or cloudflared.example.yml for a locally managed tunnel. Keep tunnel credentials outside the workspace. Access Service Auth can optionally be added across the entire hostname; if enabled, configure both CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET in connector.env. Use disposable test data only. Run:

```powershell
pnpm run check --remote https://connector.example.com
```

Replace the origin with your actual hostname. The check verifies bearer authentication and actual disk changes via HTTPS, plus independent Access rejection when both service token settings are supplied. If authentication fails, disable the public route. Do not publish an unauthenticated origin.

## Sites

Rename the existing private Local Connector Probe to Amadeus Memory using sites-prompt.md. Preserve the installed Site, server-side secrets and ping_local. Do not register generic file operations as MCP tools. Semantic TSP and memory tools will be defined against their own protocols; do not invent schemas. After publishing the rename, verify ping_local in ordinary Chat.

## Safety boundaries

- The service is intended for a dedicated owner-controlled test directory; native path checks cannot eliminate all link-swap/TOCTOU races or platform-specific reparse-point behavior. Do not expose a directory that other untrusted local programs can mutate. Links and hard-linked regular files are rejected on inspected paths; reserved names and Windows alternate streams are blocked.
- Same-directory rename provides atomic replacement where supported, not crash durability. Mutations are serialized in one service instance; other editors or processes are not locked. Never assume a remote timeout means a write did not happen.
- Root and credentials are separate; no generic system access or arbitrary URL forwarding. Local data read by tools is transmitted to ChatGPT. A production sandbox, real memory directory and container deployment remain out of scope.
- Stop the tunnel and service when not needed; revoke compromised secrets. On Windows, ensure the credentials file/directory has private user ACLs. The POSIX creation mode is not a Windows ACL mechanism.

References: [Hono Node](https://hono.dev/docs/getting-started/nodejs), [Node filesystem](https://nodejs.org/api/fs.html), [Filesystem MCP reference](https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem) (design reference only), [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/), [Access service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/), [Sites hosting](https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites).
