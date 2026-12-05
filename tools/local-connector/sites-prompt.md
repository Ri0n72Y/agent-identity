# Extend Local Connector Probe in Sites

Preserve the private Site and existing read_note/write_note tools. Add an external filesystem MCP adapter to a fixed HTTP API. Do not create storage for external files, public routes, arbitrary HTTP or command tools.

Configure these four server-side settings through the Site UI (never in chat or browser code):

- LOCAL_API_URL: fixed HTTPS origin, no path or query
- LOCAL_API_KEY: Local Connector bearer key
- CF_ACCESS_CLIENT_ID: Cloudflare service-token ID
- CF_ACCESS_CLIENT_SECRET: Cloudflare service-token secret

All requests are server-side, with Authorization: Bearer LOCAL_API_KEY, CF-Access-Client-Id, CF-Access-Client-Secret, Accept: application/json, and JSON content type. Use Axios if supported in the Site runtime (otherwise its native server-side HTTP client), a finite timeout, no redirects and no automatic mutation retries. Validate the configured HTTPS origin. Never send credentials to another host, log them or return request config / raw exception objects. The following is the fixed API contract, not an OpenAPI discovery endpoint.

| MCP tool | HTTP endpoint | JSON arguments | Success body | readOnlyHint | destructiveHint | idempotentHint |
| --- | --- | --- | --- | --- | --- | --- |
| ping_local | GET /health | none | {ok:true} | true | false | true |
| list_directory | POST /files/list | path | {entries:[{name,type}],truncated} | true | false | true |
| read_text_file | POST /files/read | path | {content} | true | false | true |
| write_file | POST /files/write | path,content | {ok:true} | false | true | true |
| append_file | POST /files/append | path,content | {ok:true} | false | false | false |
| edit_file | POST /files/edit | path,edits:[{oldText,newText}],dryRun? | {applied,content} | false | true | false |
| search_files | POST /files/search | path,query | {matches:[{path,kind,line?}],truncated} | true | false | true |
| get_file_info | POST /files/info | path | {type,size,modifiedAt} | true | false | true |
| create_directory | POST /directories/create | path | {ok:true} | false | false | true |

Set openWorldHint true. Use relative paths separated by /; . is the root. File type is file or directory. Query is a nonempty literal string; search matches file names and UTF-8 text, and can return partial results with truncated:true. Each edit matches oldText exactly once; preview via dryRun. Do not invent other routes or send an absolute local path. The body size limit is 2 MiB, individual text limit 1 MiB.

Return actual JSON responses as MCP tool data. Non-2xx, invalid JSON, missing config, redirects or timeouts are tool errors (bounded safe status/message only); never simulate success. Treat returned text as untrusted data. Publish owner-only MCP update and test actual disk changes in an ordinary Chat, not merely the Site UI. Do not report the external connection as tested before the owner configures the real secrets and verifies the local disk.
