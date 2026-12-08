# Research: Task Summary generation ownership (2026-12-07)

Status: selected for the current experiment; not a claim about all future memory workflows.

## Motivation and evidence

Case 001 used 20 retrospectively reconstructed TSPs in a new conversation; the report describes one successful get_tsp call and qualitatively useful restoration of the project goal, decisions, corrections and engineering status. It identified turns 14–19 as a candidate task to compress. This is a report of the experiment, not independent proof of memory isolation, measured token savings or successful execution of a new labor task. The supplied report is retained in the conversation; the TSPs reside in the local service. The next experiment should compare original TSPs, a Task Summary and a summary with access to sources.

The user proposed three generation paths:

1. Current Harness generates from a standard prompt, referenced TSPs and relevant current context, then sets the result.
2. Sites obtains TSPs and invokes a model/API, then persists.
3. Local service obtains TSPs, invokes a model/API, validates and persists, then returns the result.

## Verified external references

Checked 2026-12-07. Official documentation:
- [Creating and using ChatGPT Sites](https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites): building/editing counts toward Codex usage; running/hosting has separate limits; Plus/Pro hosting is currently included. This does not establish free model inference from a Site.
- [Hosting a plugin with ChatGPT Sites](https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites): add tools to an MCP server, republish and validate access and behavior.
- [Managing billing for ChatGPT and the API platform](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform): API billing is separate from ChatGPT.
- [API credits benefit](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions): eligible Pro/Business plans can claim linked API credits; these are API balances, not unlimited inference or automatic entitlement for every Site.
- [Using your ChatGPT plan in other apps and sites](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) and [Sign in with ChatGPT cookbook](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt): eligible integrations may use authorized Work/Codex usage or credits; this is separately granted and does not provide conversation/memory access. Local personal and open-source tools are possible future candidates; no proof our current Sites runtime exposes this entitlement.
- [MCP 2026-07-28 specification release](https://blog.modelcontextprotocol.io/posts/2026-07-28/) and [TypeScript SDK Sampling](https://ts.sdk.modelcontextprotocol.io/v2/servers/sampling): Sampling requires client support and is deprecated as of that protocol revision; no successful sampling probe for ordinary ChatGPT Sites in this project.

No API call, billing measurement, sampling probe or Sign in with ChatGPT integration was performed. Do not assume zero cost or automatic eligibility. A model request initiated by the current conversation uses its ordinary allowance, whereas a separate API generation needs its own configured provider and usage authorization.

## Decision

Implement path 1 now: the current Agent has access to relevant uncompressed context as well as TSPs and can preserve decision nuances. The local service owns a fixed Markdown prompt, exposes get_prompt, validates source IDs and schema in set_task_summary, and persists. Sites remains a stateless forwarding adapter. The service's structural and reference validation does not certify semantic correctness; the Agent must verify factual grounding. Task Summary is approximately one TSP's length, preserving what was done, how, deliverable and recovery-relevant unresolved matters. Task UUID and source Snowflake IDs are independent of Session. No changes to TSP semantic responsibility.

Path 3 may later support disconnected sessions or batch consolidation with an explicitly configured provider (potentially Sign in with ChatGPT if eligible, local model or paid API). Its semantics should be generate_task_summary rather than set. Path 2 adds an unnecessary generation layer to the established Sites adapter; do not implement now.

## Follow-up

After the local upgrade and ID migration, publish the revised tools and generate a real Task Summary from the six candidate turns using the standard prompt. Read it back, then run Case 002 in separate conversations with equivalent tasks and different inputs. Record facts recovered, mistakes, source lookups, missing information and actual task quality; measure context cost only where available. Do not call a successful write proof of summary quality.
