# Task and Short Memory — lazy memory organization

Task is a collection of labor experiences, not a task-board item or a required summary. Persist a single record per Task:

```json
{"taskId":"00000000-0000-4000-8000-000000000001","summary":null,"summarized":[],"new":["4194304"]}
```

IDs are illustrative. Both arrays are disjoint and unique, at least one reference is required; summary is null exactly when summarized is empty. Only references and the last summary are persisted. No fixed source-count limit; the existing 1 MiB record cap remains. TSPs remain independent facts. Different Tasks may overlap. An Agent may append new IDs without changing existing summary, compress only when useful (move covered IDs to summarized), or reorganize membership and reset the summary when a prior compression no longer fits. Use the same UUID for replacement. The service does not infer task membership, mark summaries stale, automatically summarize or re-write Task records after TSP changes.

Short Memory is a separate current reference index:

```json
{"revision":0,"throughTurnId":null,"entries":[{"type":"task","id":"00000000-0000-4000-8000-000000000001"}]}
```

No duplicate prose. Revision prevents accidental stale index replacement; throughTurnId is the last explicitly processed allocation ID, not event time. One designated Agent maintains Short Memory; each Task has a single responsible writer (Agent or human) by operational convention, not enforced per-Agent authorization. No cross-request locks or multi-writer guarantees. These rules do not prohibit multiple Agents from writing independent TSPs or Tasks.

## API

All routes use the existing bearer key. Nine tools, same route names; the Task input/output contract changes from sources to summarized/new, so update Sites at cutover (see sites-prompt.md).

| HTTP | Tool | Contract |
| --- | --- | --- |
| POST /task/set | set_task | {taskId?,summary,summarized,new}; complete replacement, returns {ok:true,taskId} |
| POST /task/get | get_task | {taskId,fields?:['summary'|'summarized'|'new',...],includeTSP?:boolean}; taskId plus selected fields; omission expands only selected new; true expands all selected reference lists; false expands none |
| POST /task/list | list_tasks | {afterTaskId?,limit?}; canonical records, nextAfterTaskId |
| POST /short-memory/get | get_short_memory | {view?:project/time/index,pendingLimit?:1–20}; index, optional Markdown document, pending:{records,more} |
| POST /short-memory/set | set_short_memory | {revision,throughTurnId,entries}; returns {ok:true,revision:newRevision} |

Task writes validate all referenced IDs, including both lists, but do not load their text. Task reads project actual fields; omitted fields defaults to all three, omitted includeTSP expands only new. true expands selected reference lists, false expands none (4 MiB budget; use fewer fields or get_tsp if oversized). Routine recovery uses the default; explicit history or audit may request all TSPs. List reads only Task records. Short Memory Markdown displays selected Tasks' summaries, a pending-experiences indicator and independent TSP text. It omits Task source IDs and retains only the record locator, event time and project context useful for retrieval; reference arrays and full details stay in the structured tools. Open a single Task for its new text. Raw TSP references already represented by a selected Task are suppressed from presentation, not removed from index. A Task can span projects and is grouped once under its combined project label. Sort by latest known event time, mark unknown times/projects, use allocation IDs only as tie-breakers. No model calls. Reads do not alter either index.

Pending batch: 20 records or 4 MiB of serialized data, in allocation ID ascending order. Cursor may remain unchanged or advance to an ID in the next bounded batch; stale revision or invalid cursor is 409. Missing references are 422. Index max 200 entries and rendered Markdown max 4 MiB are initial operational limits, not semantic memory definitions. Index-only reads permit recovery from oversized expanded views. Index writes check identity existence only, not expanded text size. Stored sources cannot be deleted by this API.

## Maintenance

Use get_prompt(task_summary/short_memory). Choose which new experiences to keep in the current Short Memory, and organize Tasks without requiring a new summary. Compress on demand, read actual sources when needed. A source correction is not a new allocation event; old summary remains a historical compression until explicitly reconsidered. No invalidation flag, cascading transaction or automatic re-generation. Task and index updates are separate, retry neither an uncertain write nor a stale revision blindly. Remove old index references without deleting facts. Existing Task Summary JSON files with sources are converted on import to summarized:sources, new:[], preserving UUID and summary. Previous draft SurrealDB schemas were not deployed by this PR; if an older draft database contains non-disposable data, export and plan its migration before upgrading, rather than clearing the volume.

## Panel and acceptance

Private maintenance panel at http://127.0.0.1:3183/ uses the launch authorization URL printed by the current process (paste into address bar), redirects to / with a signed cookie. An independent random token and signing key are generated per startup; old cookies and tokens fail after restart. Optional explicitly configured HTTPS Dashboard origin has its own authorization URL for the same launch token; see DEPLOYMENT.md. No login UI. TSP List filters, Task Memory opens the same default Task response, supports explicit history/audit, a reference-only mode (includeTSP:false) with individual source reads when expansion exceeds the limit, and manual summary editing with selection of covered new TSPs, Short Memory renders project/time/index and pending. The Memory UI is React/TypeScript with local shadcn-style components and uses the existing authenticated routes; Short Memory is the read-only homepage (/), with Task and TSP lists at /task and /tsp. Both detail/edit dialogs are shared across the three memory pages; TSP summary edits use the same /tsp/write contract, preserve identity/metadata, and never refresh an existing compressed Task automatically. Task drafts can switch between recent and reference-only modes without loss; all new IDs stay visible, and newly selecting coverage requires reading that source. Existing explicit coverage can be retained or unchecked. A TSP source opens inline within the Task dialog and can be edited while its Task summary draft is preserved. Successful TSP corrections and explicit recovery reads update one normalized source record in Zustand; all Task views and coverage controls use it. Immer simplifies synchronous transitions and a single pending guard prevents overlapping detail requests. Zustand persist stores unsubmitted drafts in sessionStorage only; no automatic database writes, restored requests or persisted source snapshots. The optional storage adapter isolates browser storage exceptions, reports degraded memory-only mode for the current page, and leaves formal database operations unaffected. Reload may lose recent drafts or recover an older stored draft. On explicit close, drafts remain recoverable by reopening their record in the same tab. The database and its existing single-writer convention remain authoritative across clients. The single modal uses an inert backdrop and explicit Keyline X; no outside-click dismissal. TSP filters and Short view are URL query params; refresh reloads data without clearing filters or pagination. DEBUG is a React route component at /debug. React Router owns navigation and Zustand owns dialog, detail records, drafts, actions and refresh state. `pnpm build:admin` generates the two local assets. Docker builds them automatically.

Run only against a fresh isolated Compose database, no production tunnel (avoid host port conflicts):

```sh
docker compose -p amadeus-short-test up -d --build --wait
docker compose -p amadeus-short-test logs --no-log-prefix memory |
  sed -n 's|^Dashboard authorization: http://127.0.0.1:3183/?token=||p' |
  tail -n 1 |
  docker compose -p amadeus-short-test exec -T memory node src/check-short.ts --disposable
```

The check refuses nonempty memory. It exercises uncompressed creation, accumulation, partial compression, live new text, full compression, split, deduplication, invalid references, cursor/revision conflicts, list pagination and shared private panel reads and writes. Run the ordinary API check, migration/restart and backup/restore acceptance separately; visual panel acceptance is the owner's task.
