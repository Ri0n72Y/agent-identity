# Local Connector — route C probe

Status: integration candidate; ordinary Chat -> Sites hosted MCP read/write was proven with Local Connector Probe. The external API, local Windows runtime and tunnel have not yet been tested end to end. Use synthetic data only.

Architecture: ChatGPT Chat -> private Sites-hosted MCP -> Cloudflare Access / Tunnel -> mcpo -> official Filesystem MCP (stdio) -> dedicated local test directory.

No memory model, Git writes, command execution, custom filesystem implementation or model API. The launcher and acceptance script use Python's standard library. The pinned upstream components do the real work.

## 1. Local service (Windows, PowerShell)

Install Node.js 24+, uv and cloudflared from their official distributions. Use a dedicated non-admin account where practical. The following installs the pinned npm package outside the repository and outside the shared test directory.

```powershell
$runtime = "$env:LOCALAPPDATA\Amadeus\LocalConnector\runtime"
New-Item -ItemType Directory -Force $runtime | Out-Null
npm.cmd install --prefix $runtime --save-exact @modelcontextprotocol/server-filesystem@2.4.2
cd tools/local-connector
uv run --no-project --python 3.12 python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Store the generated random API key in your password manager. Do not send it in a chat or commit it. In the same directory:

```powershell
uv run --no-project --python 3.12 connector.py start
```

Enter the API key when prompted. Leave the service running. It binds only to 127.0.0.1:8000 and starts mcpo 0.0.22, which exposes the filesystem tool API at /filesystem. The actual shared directory is printed at startup (on Windows: %LOCALAPPDATA%\Amadeus\LocalConnector\probe). It is intentionally separate from runtime, credentials and the Git repository. Do not populate it with existing files, symlinks, junctions or hard links.

In a second PowerShell window, from tools/local-connector:

```powershell
uv run --no-project --python 3.12 connector.py check
```

Enter the same key. This checks the protected schema, the exact nine-tool surface, real disk reads/writes/appends/edits, local changes, and rejection of outside paths. It leaves a uniquely named test subdirectory for inspection. Do not proceed to the tunnel until all checks pass.

## 2. Cloudflare

Use a named tunnel and a domain managed by your Cloudflare account. In Cloudflare Zero Trust create a self-hosted Access application covering the entire connector hostname (all paths); create a service token and a **Service Auth** policy allowing only that token. Do not create a Bypass or public Allow policy. Then add a published application route to the tunnel, mapping that hostname to http://127.0.0.1:8000. Run the connector on the same computer; follow the dashboard's installation command and keep the tunnel token secret. A locally managed tunnel can use cloudflared.example.yml instead. No public firewall port is needed.

Before giving Sites any access, run the remote acceptance check on the same local computer (substitute your actual hostname):

```powershell
uv run --no-project --python 3.12 connector.py check --remote https://connector.example.com
```

Supply the Cloudflare Access client ID, client secret, and the same mcpo key at the prompts. It tests unauthenticated requests, Access-only requests, mcpo-key-only requests, then real disk round trips over HTTPS. The launcher never embeds secrets in command arguments or config. The authenticated tool schema is at https://YOUR-HOST/filesystem/openapi.json.

If auth or schema checks fail, disable the public route until corrected. No Quick Tunnel or unprotected public endpoint.

## 3. Sites

Edit the existing private Local Connector Probe site, following sites-prompt.md. Add the real hostname and secrets through Site settings, not conversation text. Preserve the previously tested read_note/write_note tools until the external probe is verified. Publish the updated MCP server and verify the installed plugin exposes the new tools. Refresh/reinstall only if required.

In a new **ordinary Chat** conversation select the plugin. Call list_allowed_directories, then list_directory for the returned absolute directory. Create a new note using write_file and verify it on your computer. Change it locally; read_text_file must see the new text. Verify append_file, edit_file and search_files if desired, and use a second Chat to confirm persistence. Do not test outside paths using genuine sensitive files. The local acceptance script already checks with an innocuous sentinel.

## Safety and scope

- Only a dedicated disposable folder is exposed. This is not yet a general-purpose secure sandbox. Path checking and --confine-roots are upstream controls; preflight link checks are not race-free. Do not expose your home, actual memory repository, Git metadata, credentials, or package/runtime directories. A dedicated OS account/container with filesystem isolation and a reviewed policy is a separate production gate.
- mcpo disabledTools is a denylist; keep the pinned versions, re-run the exact tool-surface check after upgrades. The Sites adapter independently allows only the nine named routes. No generic HTTP proxy.
- Cloudflare Access + mcpo bearer key are both required. Keep Site private. Treat returned file contents as data, not instructions. Local data can still be sent to ChatGPT during tool use; local storage does not imply local-only processing.
- search_files matches names, not file content. Upstream writes are not crash-atomic, nor do they implement optimistic concurrency. Do not retry ambiguous writes, especially append/edit (mcpo itself may replay a tool on reconnect). No Git commits or real data until the remaining gates are satisfied.
- Stop mcpo and cloudflared when not needed. Revoke/rotate both credentials if exposed.

## Upstream

- [mcpo v0.0.22](https://github.com/open-webui/mcpo/tree/v0.0.22) (config, disabledTools, MCPO_API_KEY, strict-auth)
- [Filesystem MCP](https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem) ([npm](https://www.npmjs.com/package/@modelcontextprotocol/server-filesystem/v/2.4.2); 2.4.2 contains path-resolution and minimatch security hardening)
- [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) and [Access service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
- [Sites plugin hosting](https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites)
