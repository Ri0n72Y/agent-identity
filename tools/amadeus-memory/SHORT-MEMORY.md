# Short Memory v0.1 — rolling reference index

Scope: one user's recent experiences, not task-board state. TSP and Task Summary remain the authoritative texts. Short Memory stores only a single current index in SurrealDB:

```json
{"revision":0,"throughTurnId":null,"entries":[{"type":"tsp","id":"4194304"},{"type":"task","id":"00000000-0000-4000-8000-000000000001"}]}
```

The example IDs are illustrative, not valid existing references. Revision prevents stale index replacement in the single-application-writer architecture. One designated Agent owns Short Memory maintenance and edits to Task Summaries referenced by it; other Agents may write TSPs and create unrelated Tasks, but must not concurrently edit the maintainer's Tasks or index. This is an operational constraint, not an identity/authorization mechanism; shared bearer keys cannot enforce it. throughTurnId is the last explicitly processed allocation ID; it is not a timestamp or a claim that all earlier history belongs in memory. Null means no batch has been processed. Entries are unique typed references, max 200, chosen by the Agent; no stored duplicate prose, no TTL or deletion of underlying records.

## API

All endpoints require the existing API bearer key. Existing six tools remain compatible; get_prompt now also accepts short_memory. Add the three new tools as described in sites-prompt.md.

| HTTP | Tool | Input / output |
| --- | --- | --- |
| POST /short-memory/get | get_short_memory | {view?:project/time/index,pendingLimit?:1–20}; returns revision, throughTurnId, entries, optional Markdown document, pending:{records,more}, needsRefreshTaskIds:string[] |
| POST /short-memory/set | set_short_memory | {revision,throughTurnId,entries}; returns {ok:true,revision:newRevision} |
| POST /task-summary/list | list_task_summary | {afterTaskId?,limit?,needsRefreshOnly?}; records (each includes needsRefresh) and nextAfterTaskId (lexical UUID order) |

Get defaults to project grouping, pendingLimit 20. Index view omits the rendered document for recovery from oversized views. Pending batch is bounded by 20 records and 4 MiB of serialized data, ordered by allocation ID ascending, not by event time. Set can advance only to one of the next 20 bounded pending records; the Agent explicitly decides what to retain or omit. A 409 means reload/reconcile; missing reference is 422. Max index 200 refs and rendered text 4 MiB; reduce old refs when necessary. These are initial operational bounds, not semantic definitions of recent history.

The read path bulk-resolves selected TSP and Task Summary references, derives Task project(s) and latest known event time from sources, marks unknown times/projects, groups and sorts without LLM. Unknown event times stay unknown; numeric Turn IDs only break ties. Selected Task sources suppress duplicate raw TSP display only when the Task does not need review; raw references remain intact. Different Tasks may share sources. A Task spanning projects is grouped once under its combined project label. No copied summary or metadata is stored in Short Memory.

## Rolling procedure

1. Read get_prompt({name:"short_memory"}), current Short Memory and pending TSPs.
2. Use actual context and source records to decide Task boundaries. Update an existing task UUID via set_task_summary; split/merge by changing sources and creating other UUIDs when appropriate. Discover tasks via list_task_summary; no hard deletion of old tasks.
3. Submit a new index with the observed revision and the last processed pending ID. Remove obsolete index references, not facts. Repeat only when needed.
4. Referenced TSP text and source metadata are read live; Task Summary prose is not recomputed automatically. A changed TSP summary atomically marks all referencing Tasks as needsRefresh, including ones outside the current index. Imported summaries and records without the internal flag require review because original compression inputs are not known. get_short_memory exposes needsRefreshTaskIds in all views and labels affected prose; list_task_summary({needsRefreshOnly:true}) discovers affected Tasks globally. Retrieve their current source records, reconsider the summary, then explicitly save it via set_task_summary to clear the flag (or remove its index reference if obsolete). This save asserts the caller has reconsidered current sources; the flag does not prove semantic correctness, and a concurrent source edit before the save may require re-evaluation. Metadata-only edits do not set the flag. The existing get_task_summary response remains the original three-field historical summary; maintenance status is available in the list and Short Memory views, not a fourth field in the Task Summary protocol. The pending cursor still tracks newly allocated IDs, not mutations. Task and index writes are separate; if the index write fails, the saved Task remains discoverable. No automatic scheduler/model calls, multi-writer coordination or cross-document atomic regrouping claimed.

## Management panel

Visit http://127.0.0.1:3183/ using an SSH local forward for a remote server. Username admin, independent ADMIN_PASSWORD (at least 16 characters). Only loopback-published port, exact Host/Origin guard, HTTP Basic auth, no public tunnel, no credentials in JS or local storage. The three memory tabs are read-only: TSP List filters by project/source/session/date, Task Memory lists tasks and opens source turns, Short Memory displays project/time/raw index and pending records. DEBUG Terminal is at /debug. Mutations are through authenticated Agent API; no UI editing/deletion or automatic semantic maintenance yet.

## Acceptance

Use a separate empty test Compose volume and no production tunnel. Stop any service using the same host ports first, or use an isolated host. Never run the singleton-changing check against production.

```sh
docker compose -p amadeus-short-test up -d --build --wait
docker compose -p amadeus-short-test exec memory node src/check-short.ts --disposable
```

The check refuses a nonempty memory database. It covers rolling, overlap, split, live corrections, review marker discovery and clearing, cursor/revision conflicts, missing references, task pagination, private panel authentication and read routes. Run the ordinary API acceptance separately afterward if desired. Check UI visually on host/SSH forward. Restart the test instance and read the same index and records to verify persistence. Unit tests in tests/short-memory.test.ts exercise deterministic grouping/deduplication with no database. All database and browser integration remains target-host acceptance until executed.
