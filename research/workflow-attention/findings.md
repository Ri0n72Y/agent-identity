# 办公工作流、注意力预算与 Agent 微等待：阶段调查结论

日期：2026-12-07。状态：阶段性研究结论，后续可复查；非产品规范或当前 TSP 实现需求。与 [Episode / Methodology 研究 #32](https://github.com/Ri0n72Y/agent-identity/issues/32) 分开。目标是从真实工作实践而不是软件功能清单提炼能力，避免针对单一用户工作方式过拟合。

## 1. 问题与实践观察

个人在 ChatGPT 多项目、多角色会话中工作：选择项目、根据任务/进度激活会话、把控业务需求与工程方向、重复触发其他角色、验收产物。初始架构设计需要创造性投入；日常执行中会出现分叉探索。技术兴趣和通用化追求容易混入功能需求、造成范围膨胀。希望捕获想法但不自动承诺执行；Desktop 的 Idea Pool 可以跨项目乃至共享，Sprint 可以帮助约束当前投入。

用户历史劳动记录按注意力归属估计，而非逐分钟统计亲自执行劳动的时间。AI 等待可能把时间切成不足以开展另一项工作的碎片。注意力预算应当排他分配（规划记账不重复累计），并不声称心理注意力绝对互斥。关注人与工作之间的关系，不以让用户保持忙碌为优化目标。

## 2. 工作流证据与反例

| 来源 | 观察 | 对本研究的意义及限制 |
| --- | --- | --- |
| [Jira Product Discovery](https://www.atlassian.com/software/jira/product-discovery/guides/delivery/overview) | Discovery 收集和判断想法，Delivery 组织执行，两者持续迭代并可关联 | 想法与执行承诺分开；官方产品指南不是独立效果评价 |
| [Linear early-stage practice](https://linear.app/now/building-at-the-early-stage)；[Continuous planning](https://linear.app/now/continuous-planning-in-linear) | 早期采用一周周期，预留反馈/修复空间；持续收集反馈，规划时选择候选项目 | 周期帮助聚焦，范围不必填满；厂商自身实践，不保证普适 |
| [Oscar](https://linear.app/customers/oscar)；[Klaviyo](https://linear.app/customers/klaviyo) | 从复杂或分散的 Jira 等工作流迁移到 Linear | 有团队需要简化，也有团队需要统一信息；供应商选择性案例，不能推论 Linear 普遍优越 |
| [Issue tracking interview study](https://arxiv.org/abs/2601.04124) | 流程膨胀、工作流支持不足、信息发现等问题随团队语境变化 | 必填字段和手工状态维护本身也是劳动；预印本访谈不是总体发生率 |
| [Scrum Guide](https://scrumguides.org/scrum-guide) | Sprint Goal 提供聚焦，范围可以协商调整而不破坏目标 | Sprint 是选择之一，不是固定不可变任务清单 |
| [Kanban Guide](https://kanbanguides.org/) | 拉动工作、管理在制品、显式工作流 | 不必采用固定 Sprint，重点是容量与已开始的工作 |
| [Shape Up: Set Boundaries](https://basecamp.com/shapeup/1.2-chapter-03)；[Bets, Not Backlogs](https://basecamp.com/shapeup/2.1-chapter-07) | Appetite 先定投入预算再塑造方案；不维护强制性的中央 backlog | 注意力预算可参考 Appetite；巨大 Idea Pool 若带来定期维护义务会失去价值 |
| [GitLab communication](https://handbook.gitlab.com/handbook/communication/) | 异步优先、公开可引用记录、重要决定归属明确 | 避免聊天成为决定唯一来源；必要时仍用同步沟通 |
| [Grafana Alerting / GitHub Projects](https://github.blog/engineering/how-the-grafana-alerting-team-scales-their-issue-management-with-github-projects/) | 同一项目数据以不同视图服务不同利益相关者，自动化减少工程师维护负担 | 共用事实、多视角投影 |
| [37signals handbook](https://github.com/basecamp/handbook/blob/master/how-we-work.md) | 周期 kickoff 与 heartbeat，工作回顾综合结果 | 组织连续性不要求阅读逐条劳动记录 |
| [Managing Tasks across the Work–Life Boundary](https://doi.org/10.1145/3582429) | 两次调查分别涉及150、70名信息工作者；纸张等方式持续存在 | 工具偏好不同，不应假定统一工具必然优于组合 |

前次对话也调查了 Reddit 用户迁移与 Scrum 体验、Agile Alliance 的 Scrum/Kanban 转换案例，但当前未重新定位全部原始讨论；仅保留其启发：同一种工具可能因团队大小、管理目的、报告要求产生截然不同的体验。不能将未核对的具体数量、耗时或个案作为结论。

## 3. 注意力与中断研究

- [Too Long to Watch, Too Short to Leave: Designing for Agent Micro-Waits](https://arxiv.org/abs/2610.27170)，2026-10 预印本。Agent 的不确定微等待既不值得持续观看，也难以投入其他深度工作；Sidecar 提供共享主任务背景的独立讨论空间。与分叉会话相似，但不能证明对所有用户有效。
- [Developers as Managers of AI Agents: A Workplace Shadowing Study](https://arxiv.org/abs/2610.33588)，2026-10 预印本。观察11名专业开发者，开发者劳动向委托、验证、协调及注意力分配转变，工作方式存在差异。
- [Leroy & Glomb, Tasks Interrupted (2018)](https://doi.org/10.1287/orsc.2017.1184)。注意力残留及 Ready-to-Resume Plan：在特定中断条件下，简短恢复计划可以帮助从前一任务脱离。
- [Task Interruption in Software Development Projects (2018)](https://doi.org/10.1145/3210459.3210471)。17名开发者4910条任务记录与132名开发者调查；自发切换也可能有显著破坏性，影响依赖上下文。并非所有短等待中的切换都不利；不能直接将等待全部计为注意力占用。

区分自然经过时间、实际劳动时间、注意力占用、注意力预算。规划中可将 Attention Point 理解为人可分配的注意力时间/容量，而非标准 Story Point 的定义。主观估计是初期可行方式；不要强制测量每个等待片段、设定无实证依据的折算率，或将其用于评价他人绩效。Agent 劳动可以并行，人的预算不能重复累计。恢复成本降低可能让用户安心脱离工作，但需要实际验证。

## 4. 综合结论（非强制流程）

从工具功能回到基础工作动作：Capture（捕获）、Clarify（澄清）、Commit（承诺）、Execute（执行）、Verify（验收）、Resume（恢复）、Review（回顾）。这是讨论中的候选抽象，不要求固定顺序或为每个动作建实体。

想法不等于需求，需求不等于当期承诺，承诺不等于已经发生的劳动。Idea Pool 允许低成本收集，不必清理完毕；Sprint 或其他容量约束保护当前目标。必要的工程质量是验收条件，非必要工程探索可独立记录。共享 Idea Pool 可能使新项目从共同想法中形成，但尚未验证。

[LabourChain Project](https://github.com/labourchain/repository/blob/main/docs/concepts/project.md)、[Record](https://github.com/labourchain/repository/blob/main/docs/concepts/record.md)、[Asset](https://github.com/labourchain/repository/blob/main/docs/concepts/asset.md)、[labour.record](https://github.com/labourchain/repository/blob/main/specs/labour-record.md)：基础劳动事实与组织投影分离，references[]/assets[] 表达实际消费与产出；Project 组织劳动而非仓库，Board 为产品投影。部分 Asset 实现仍有待重做，不假设已部署。可以借鉴来源关联，而不强制 TSP 实现劳动链协议。

对连续性的启发：Short Memory 与用户经历绑定，Project Summary 与实际代码/工程事实绑定，Requirement Summary 与生效需求/功能看板绑定，Task Summary 同时关联需求与工程输入/输出。摘要是派生表示而非事实权威。TSP 仍仅记录一轮对话，不承担看板、工时、注意力计量、方法论或调度职责。

## 5. 后续研究

阶段结论应保存并暂缓深化。后续有明确需求再比较更多独立团队实践（包括保留 Jira、采用纯文本或邮件、使用 Kanban/无估算的反例），研究不同角色/团队规模的实际操作成本；验证注意力预算、微等待、恢复计划是否改善体验，而非只寻找支持既有设计的例子。当前优先 TSP 与 Short Memory 的连续性实测，不扩张当前实现范围。
