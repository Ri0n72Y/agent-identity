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

No duplicate prose. Revision prevents accidental stale index replacement; throughTurnId is the last explicitly processed allocation ID, not event time. One designated Agent maintains Short Memory; each Task has a single responsible writer by operational convention, not enforced per-Agent authorization. No cross-request locks or multi-writer guarantees. These rules do not prohibit multiple Agents from writing independent TSPs or Tasks.

## API

All routes use the existing bearer key. Nine tools, same route names; the Task input/output contract changes from sources to summarized/new, so update Sites at cutover (see sites-prompt.md).

| HTTP | Tool | Contract |
| --- | --- | --- |
| POST /task-summary/set | set_task_summary | {taskId?,summary,summarized,new}; complete replacement, returns {ok:true,taskId} |
| POST /task-summary/get | get_task_summary | {taskId,view?:expanded/index}; record plus newRecords in expanded (default), no expansion for index |
| POST /task-summary/list | list_task_summary | {afterTaskId?,limit?}; canonical records, nextAfterTaskId |
| POST /short-memory/get | get_short_memory | {view?:project/time/index,pendingLimit?:1–20}; index, optional Markdown document, pending:{records,more} |
| POST /short-memory/set | set_short_memory | {revision,throughTurnId,entries}; returns {ok:true,revision:newRevision} |

Task writes validate all referenced IDs, including both lists, but do not load their text. Expanded Task reads only new source records (4 MiB budget; use index and get_tsp if oversized). List reads only Task records. Short Memory resolves selected Tasks and their new text, and independent TSPs; summarized sources contribute only reference and metadata. Raw TSP references already represented by a selected Task are suppressed from presentation, not removed from index. A Task can span projects and is grouped once under its combined project label. Sort by latest known event time, mark unknown times/projects, use allocation IDs only as tie-breakers. No model calls. Reads do not alter either index.

Pending batch: 20 records or 4 MiB of serialized data, in allocation ID ascending order. Cursor may remain unchanged or advance to an ID in the next bounded batch; stale revision or invalid cursor is 409. Missing references are 422. Index max 200 entries and rendered Markdown max 4 MiB are initial operational limits, not semantic memory definitions. Index-only reads permit recovery from oversized expanded views. Index writes check identity existence only, not expanded text size. Stored sources cannot be deleted by this API.

## Maintenance

Use get_prompt(task_summary/short_memory). Choose which new experiences to keep in the current Short Memory, and organize Tasks without requiring a new summary. Compress on demand, read actual sources when needed. A source correction is not a new allocation event; old summary remains a historical compression until explicitly reconsidered. No invalidation flag, cascading transaction or automatic re-generation. Task and index updates are separate, retry neither an uncertain write nor a stale revision blindly. Remove old index references without deleting facts. Existing Task Summary JSON files with sources are converted on import to summarized:sources, new:[], preserving UUID and summary. Previous draft SurrealDB schemas were not deployed by this PR; if an older draft database contains non-disposable data, export and plan its migration before upgrading, rather than clearing the volume.

## Panel and acceptance

Private read-only panel at http://127.0.0.1:3183/ (SSH local forward if remote), admin / independent ADMIN_PASSWORD. No public tunnel. TSP List filters, Task Memory displays summarized/new counts and opens either group's source TSP, Short Memory renders project/time/index and pending. DEBUG at /debug.

Run only against a fresh isolated Compose database, no production tunnel (avoid host port conflicts):

```sh
docker compose -p amadeus-short-test up -d --build --wait
docker compose -p amadeus-short-test exec memory node src/check-short.ts --disposable
```

The check refuses nonempty memory. It exercises uncompressed creation, accumulation, partial compression, live new text, full compression, split, deduplication, invalid references, cursor/revision conflicts, list pagination and private panel reads. Run the ordinary API check, migration/restart and backup/restore acceptance separately; visual panel acceptance is the owner's task.
