# FDE Case 002 — Task Summary: compression and reference

Date: 2026-12-07. Status: first qualitative comparison completed; no production execution benchmark.

## Inputs and method

Task UUID: cc55b6fd-7f60-4f57-93f0-250c5a8c3243.
Source archive: amadeus-continuity-2026-12-07-reconstructed-v1, turns 14–19. Six retrospectively reconstructed TSP records, all with independent Turn IDs. Their source/project/timestamp fields were null at the time of evaluation.
A: six source TSPs in one page. B: Task Summary alone. C: Task Summary then source turns 19 and 18. Three user-supplied reports describe separate recovery sessions, instructed not to use other memory, repository or external material, and asked to recover state and plan acceptance rather than execute it. Memory isolation and absence of other inputs are reported, not independently instrumented. The reports are retained in the conversation; this document records the evaluated findings, not verbatim reports.

## Observations

| Metric | A | B | C |
| --- | ---: | ---: | ---: |
| Source TSPs retrieved | 6 | 0 | 2 |
| Task Summaries retrieved | 0 | 1 | 1 |
| Memory read calls | 1 | 1 | 3 |
| Calls including reported discovery | 2 | 2 | 4 |
| Summary text Unicode code points | 2016 | 275 | 867 |
| Compact reconstructed response JSON code points | 3032 | 475 | 1467 |

The evaluator re-read the stored Task Summary and original six records to calculate these sizes. The C total includes the Task Summary and both retrieved source texts. These are character counts, not measured tokens, latency, billing or total context cost. B reduces summary text by 86.4% and C by 57.0% versus A. For this small six-turn task, A obtains all TSPs in one call and C adds calls; no general efficiency ranking follows.

All three reports correctly identify the sampled historical task's principal output, architecture, passed local/MCP checks and outstanding physical-file confirmation, restart and offline checks. A preserves more historical constraints (no automatic mutation retries, redirects, cache fallback), version and operational details. B can describe the remaining work but lacks concrete acceptance-record identity, paths and commands. C retrieves the existing acceptance-record identity, FS_ROOT, port and file locator from the last two turns without reading the earlier four. C nevertheless omits a concrete offline write test from its proposed procedure (A and B include one) and overstates DEBUG verification as passed: implementation and some correlated local log evidence do not establish the full acceptance of sensitive-content exclusion and MCP correlation. A separates implementation requirements from verified behavior more carefully. The exact historical test summary and full response/log evidence are absent even from the six TSPs. None of the three executed acceptance or independently established the truth of all historical statements. Their subjective ratings are not a common quantitative accuracy scale.

## User correction: purpose of Task Summary

The user explicitly rejected complete production-scene restoration as the Task Summary objective. A Task Summary tells an Agent what labor it just performed. A production scene requires the relevant requirements board, current engineering documents and other resource indices; it cannot be reconstructed reliably from a labor-memory record alone.

The existing Task Summary contract already combines compression and indexing:
- summary: concise first-person account of what was done, key method and actual deliverable;
- sources: references to contributing TSPs, so details can be retrieved when necessary.
The UUID identifies the task independently of any Session. TSP references point to stored turn summaries, not guaranteed access to native raw conversation logs, full tool output or immutable versions. A TSP can itself retain a stable external artifact locator where useful.

Accordingly, B meets the first-stage Task Summary objective in this case. Missing paths, commands and exact test parameters are not in themselves a Task Summary defect. C demonstrates selective trace-back, not a mandatory procedure every time a task is recalled. Its operational omissions concern the broader recovery task, not proof that the Task Summary schema needs more fields. A is a useful source-detail baseline, not the target form of a Task Summary. Do not optimize summaries into comprehensive handoff documents, add per-reference annotations, or change schema solely to repair the artificial experiment's execution constraints.

Keep labor continuity (what I did), production-scene restoration (current requirements, code/documents, acceptance context) and full historical evidence distinct. Future experiments should start with actual labor recall and only request additional detail when the next real task needs it. A production-scene index is a separate research direction; no new board or index system is specified here.

## Conclusion and limitations

The deployed six-tool chain successfully retrieved the standard prompt and six TSPs, saved a UUID Task Summary, and retrieved that summary in the reported experiments. Case 002 supplies qualitative evidence for task-level compression plus source indexing, not a demonstrated general ability to execute resumed work or reproduce a complete production scene. No repeated trials, isolated token/latency measurements, or independent execution results are available. Preserve the first summary and its source IDs as a baseline. No change to code, prompt or schema is needed on the basis of this single experiment.
