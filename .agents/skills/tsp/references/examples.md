# TSP writing examples

All situations below are invented for illustration. They are not historical records, instructions for a live task, or templates to copy verbatim. The paired notes describe the same fictional turn.

## 1. Ordinary work

Situation: The user asked to show dates in local time. I edited the presentation layer, and the user confirmed the result.

**Poor:** 用户要求调整日期显示。我对相关模块执行了完整分析和修改，严格控制改动范围，没有修改数据库结构，没有引入新依赖，也没有影响其他模块。用户已确认通过，任务已完成。

**Better:** 用户希望日期按本地时间显示。我修改了展示层，用户确认显示正确。

The poor note narrates compliance and routine non-actions. The better note retains the request, action and result.

## 2. Failed attempt and recovery

Situation: I tried to read a document at its old path; the tool returned not found. Searching the workspace located the renamed file, which I then read.

**Poor:** 我执行了读取、检索、再次读取等工具操作。第一次工具调用失败，但失败不代表文件被删除，也不能据此判断仓库存在问题。我没有修改任何文件或执行其他操作，最终读取成功。

**Better:** 我按旧路径读取文档时遇到 404，搜索后发现文件已改名，随后读到了原文。

The failure and recovery are meaningful facts. Routine defensive explanations are not.

## 3. Correction and an unresolved result

Situation: I assumed the client caused a listing error. The user's logs showed the database query was failing. I revised my diagnosis and sent a proposed query; it had not been run.

**Poor:** 我分析了日志并完成数据库查询修复，客户端问题已经排除。尚未进行生产验证，不代表修复存在问题；我没有擅自部署，也没有声称所有功能已验收。

**Better:** 我起初以为列表错误来自客户端，用户的日志指出是数据库查询失败。我修正了判断并给出新的查询，结果还要等实际执行确认。

Do not compress away the correction or turn a proposal into completed work. A genuinely unresolved result belongs in memory; self-justification does not.

## 4. A more substantial design discussion

Situation: The user wanted a local search tool to work offline. We discussed a full cache and an on-demand index. The user chose the latter because documents change often, and we agreed to keep original files authoritative. No implementation was requested.

**Poor:** 用户提出离线搜索需求，我们讨论了相关方案并达成一致。

**Better:** 用户希望搜索工具离线可用。我们比较了完整缓存和按需索引，考虑到文档经常变化，用户选择按需索引，原文件仍作为事实来源。我们确定了设计方向。

Being brief is not the same as discarding a meaningful decision or its reason. A dense discussion may need a longer note than a simple confirmation.

## 5. Useful references

Situation: I fixed a parser regression after identifying an empty input case, and committed it as the fictional revision abc1234. The user ran the regression test successfully.

**Poor:** 我解决了问题。

**Better:** 我发现解析器没有处理空输入，在 abc1234 中修复。用户运行回归测试通过。

A stable reference can recover implementation details without including the entire patch. Retain real references when useful; never fabricate them from these illustrations.
