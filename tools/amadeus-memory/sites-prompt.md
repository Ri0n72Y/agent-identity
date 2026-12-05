# Rename Local Connector Probe to Amadeus Memory

Update the existing private Site and its installed MCP plugin in place. Display name: Amadeus Memory. Description: A private, harness-independent memory and continuity service for authorized Agents. Do not create a new Site or plugin.

Preserve the existing server-side LOCAL_API_URL and LOCAL_API_KEY settings, the current /health HTTP request and bearer authentication, and the working ping_local tool. Cloudflare Access is optional, not required for the current deployment. If existing Access service-token settings are used, keep both together. Never display, log, rotate or recreate credentials as part of the rename. Preserve existing Site note data and read_note/write_note probe tools until semantic tools replace them.

Remove temporary environment-variable diagnostics from successful health responses if still present; return actual HTTP status and response body only, with safe errors. Do not add generic file tools, arbitrary HTTP forwarding or local memory storage in Sites. Future write_tsp, get_tsp and get_memory tools will be specified separately when their local HTTP contracts are agreed and implemented. Do not register placeholder tools or invent schema fields.

Keep the Site private, publish the updated Site and MCP metadata, and verify ping_local using ordinary Chat. Preserve the current URL and plugin identity if the platform supports it.
