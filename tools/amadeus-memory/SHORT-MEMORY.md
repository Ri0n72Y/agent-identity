# Task, Diary and Short Memory

Task is a collection of labor experiences, not a task-board item or a mandatory summary. When work starts, write a TSP about how the work began; create a Task with summary:null, summarized:[], new:[startupTurnId]. For each later TSP, the Agent chooses the relevant existing Task IDs in write_tsp.taskIds; the service appends the Turn ID to each Task's new list unless already referenced, in the same native transaction as the TSP write. Omit taskIds for independent experiences. The parameter is not stored on the TSP. Compress when useful: submit taskId, summary and the complete summarized coverage, omitting new. The shared writer reads current membership and retains every uncovered new reference; a removed covered ID or omitted previously summarized ID returns 409. For creation or deliberate regrouping, supply both lists (including new). Both reference lists are unique, disjoint and together nonempty; summary is null exactly when summarized is empty. Historical imports and regrouping remain allowed. A Task's time span is derived from all its effective source TSP times (earliest/latest); it is not stored. A raw day links a Task only if at least one referenced TSP actually occurred on that day, not for idle days within its overall span. Different Tasks may overlap. The service does not infer membership or alter existing summaries after source edits.

A compressed Task summary remains one Markdown `summary` string (no schema change) and has two complementary parts:

- **Summary** records the actual labor: what I did, key methods and decisions, concrete outputs, important corrections, and unresolved work.
- **Reflection** is written to my future self. It examines the whole work process—not only the final outcome—and extracts useful lessons about problems in my own working methods and what I should do or watch for next time. Consider intermediate discussions, choices, attempts, repeated or failed approaches, misunderstandings, corrections, and turning points. Keep concise, concrete bullets only when they add value beyond the Summary; each point should connect an observed working-method problem to a practical thing I should do or watch for next time, not a vague promise to be more careful. Omit Reflection when the process yields no meaningful lesson.

Task Reflection is practical guidance for future work, not a project-performance retrospective, a critique of the user, or identity/SOUL/mPFC reflection. Build it from the existing Task summary and new TSPs; selectively expand summarized source records only when needed to understand a process lesson. Do not load all historical TSPs by default or infer lessons unsupported by the recorded experience.

Diary is an independent daily compression:

```json
{"date":"2026-12-09","summary":"My diary of this day."}
```

A caller may explicitly generate or revise a diary; writing the same date replaces its summary. No TSP or Task mutation. No weekly/monthly/yearly implementation yet. Short Memory is a read-only query and deterministic Markdown rendering of existing memories. The old singleton reference index is retired and retained unchanged in upgraded databases, not used to create diaries or delete memory.

## API

| HTTP | Tool | Contract |
| --- | --- | --- |
| POST /task/set | set_task | {taskId,summary,summarized} for compression; {taskId?,summary,summarized,new} for creation/explicit regrouping |
| POST /task/get | get_task | {taskId,fields?,includeTSP?}; default expands only new |
| POST /task/list | list_tasks | {afterTaskId?,limit?}; adds derived timeRange to records |
| POST /short-memory/get | get_short_memory | {date? OR from/to?,raw?,format?}; Markdown or JSON |
| POST /diary/set | set_diary | {date,summary}; replacement by date, returns {ok:true,date} |

Without date arguments, return yesterday's diary (or all yesterday's TSPs if no diary) and all today's TSPs regardless of today's diary. Explicit date/range (inclusive) prefers stored diaries; missing diaries return complete raw days. raw:true bypasses diaries for any requested day. For a past nonempty raw day in diary-preferred mode, needsDiary:true and a Markdown note tell the caller to write back its daily summary. Empty days do not require a diary. Reads never mutate memory. Each raw day includes all dated TSPs, even if covered by Tasks. Both diary and raw days include related Task IDs and derived timeRange; diary days omit raw prose. Use raw:true to retrieve source experiences. Default format:markdown returns document and compact date/kind/needsDiary metadata, never a second copy of the prose. format:json returns structured days without document (used by the Dashboard). Reads batch across the requested date range and do not hold the mutation queue; concurrent edits may be visible on the next read. The daily Markdown is sorted by actual event time; no generated text other than fixed labels and retrieval guidance. The configured MEMORY_TIME_ZONE defaults to Asia/Shanghai and defines civil-day boundaries; stored TSP timestamps stay canonical UTC. The backend assigns createdAt and updatedAt on creation. Ordinary writes omit timestamp; historical writes can set this override. All date queries, ordering and spans use timestamp ?? createdAt. Replacement preserves createdAt; a real content/metadata change refreshes updatedAt, an identical retry does not. An omitted timestamp preserves the override; explicit null clears it. Old records backfill creation from Snowflake allocation time and preserve unknown revision time as null.

Date range is limited to 366 days per read and the complete response to 4 MiB; split ranges or page get_tsp by time on 413. No silent truncation. A diary record is limited to 1 MiB. Task record limit and field projection semantics are unchanged; read the original Task by ID for more detail. The task_summary prompt guides Task maintenance; the old short_memory prompt and set_short_memory tool are retired. No automatic scheduling, model calls, revision flags, or cursor writes. Preserve IDs and the existing database volume; see DEPLOYMENT.md.

## Panel and acceptance

Private maintenance panel at http://127.0.0.1:3183/ uses the launch authorization URL printed by the current process (paste into address bar), redirects to / with a signed cookie. An independent random token and signing key are generated per startup; old cookies and tokens fail after restart. Optional explicitly configured HTTPS Dashboard origin has its own authorization URL for the same launch token; see DEPLOYMENT.md. No login UI. TSP List filters, Task Memory opens the same default Task response, supports explicit history/audit, a reference-only mode (includeTSP:false) with individual source reads when expansion exceeds the limit, and manual summary editing with selection of covered new TSPs (submitting compression without replacing the new list), Short Memory renders daily diary/raw views, date or inclusive range filters, and related Task links; Task List displays derived event-time spans. The Memory UI is React/TypeScript with local shadcn-style components and uses the existing authenticated routes; Short Memory is the read-only homepage (/), with Task and TSP lists at /task and /tsp. Both detail/edit dialogs are shared across the three memory pages; TSP edits use the same /tsp/write contract, preserve identity and optionally correct the event timestamp, and never refresh an existing compressed Task automatically. Task drafts can switch between recent and reference-only modes without loss; all new IDs stay visible, and newly selecting coverage requires reading that source. Existing explicit coverage can be retained or unchecked. A TSP source opens inline within the Task dialog and can be edited while its Task summary draft is preserved. Successful TSP corrections and explicit recovery reads update one normalized source record in Zustand; all Task views and coverage controls use it. Immer simplifies synchronous transitions and a single pending guard prevents overlapping detail requests. Zustand persist stores unsubmitted drafts in sessionStorage only; no automatic database writes, restored requests or persisted source snapshots. The optional storage adapter isolates browser storage exceptions, reports degraded memory-only mode for the current page, and leaves formal database operations unaffected. Reload may lose recent drafts or recover an older stored draft. On explicit close, drafts remain recoverable by reopening their record in the same tab. The database and its existing single-writer convention remain authoritative across clients. The single modal uses an inert backdrop and explicit Keyline X; no outside-click dismissal. TSP filters, Short date/range/raw filters, and each list's chronological order are URL query params; refresh reloads data without clearing filters or pagination. Dashboard defaults to descending time with ascending available. TSP chronology uses timestamp ?? createdAt with Turn ID as tie-breaker; Task chronology uses derived timeRange.end with Task UUID as tie-breaker. The admin TSP list sorts before paging. /task/list accepts optional order:'asc'|'desc' for derived chronology, where afterTaskId identifies the previous page's last Task; omitting order keeps the existing lexical UUID cursor contract for Agents. Daily display ordering does not change the Short Memory MCP contract. The derived Task time index is read on demand without persisting Task timestamps. DEBUG is a React route component at /debug. React Router owns navigation and Zustand owns dialog, detail records, drafts, actions and refresh state. `pnpm build:admin` generates the two local assets. Docker builds them automatically.

The full business acceptance writes disposable records and must run only against a fresh isolated Compose database. Use the same application and Compose file as production with the separate `.env.test` configuration in [DEPLOYMENT.md](DEPLOYMENT.md). The script requires `MEMORY_ENV=test` and refuses a nonempty TSP, Task or Diary database. Prepare and validate the test configuration before starting it as described there.

```sh
docker compose --env-file .env.test up -d --build --wait
docker compose --env-file .env.test logs --no-log-prefix memory |
  sed -n 's|^Dashboard authorization: http://127\.0\.0\.1:13183/?token=||p' |
  tail -n 1 |
  docker compose --env-file .env.test exec -T memory pnpm acceptance:short
```

The check refuses nonempty TSP, Task or Diary tables. It exercises lazy Task creation, atomic write-time association including database-triggered rollback, stale-read compression preserving later references, partial compression and field projection, daily fallback, today’s raw view despite an existing diary, range/raw reads, single-format responses, diary replacement, server-created timestamps, historical override and clearing, deterministic legacy import, Task time mapping, cross-batch/day-boundary reads, and shared private panel reads/writes. Run the ordinary API check, migration/restart and backup/restore acceptance separately; visual panel acceptance is the owner's task.

After the isolated test passes, restart the disposable services and run the read-only diary verification with the current launch token. Replace the date with the diary date reported by the acceptance output:

```sh
docker compose --env-file .env.test stop
docker compose --env-file .env.test up -d --wait
docker compose --env-file .env.test logs --no-log-prefix memory |
  sed -n 's|^Dashboard authorization: http://127\.0\.0\.1:13183/?token=||p' |
  tail -n 1 |
  docker compose --env-file .env.test exec -T memory node dist/node/src/check-short.js --verify-diary YYYY-MM-DD  # replace with the date printed by acceptance
```

This read-only check verifies diary and Task linkage persisted. Do not rerun the writing acceptance against the now nonempty database. Destroy only this named disposable project after reviewing the result.
