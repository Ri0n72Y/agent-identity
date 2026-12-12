# Agent 记事本：Requirement 组织方式调研

> **文档性质：** 设计调研与阶段性结论，不是已批准的数据库 Schema、API 契约或实现规范。  
> **产品命名：** 正式名称为「Agent 记事本」（Agent Notebook）；Amadeus 保留为既有系统名称和技术标识。  
> **设计范围：** 研究 Requirement 如何表达大目标、拆分具体需求，以及如何组织独立需求笔记。Project / Requirement 的工程关联网络暂不在本文定型。

## 1. 设计背景与已知前提

Agent 记事本不是 Jira、Linear 的替代品，也不打算复制完整的项目管理工作流。它通过不同视角的笔记、摘要与索引，帮助 Agent 保持经历、劳动和认知的连续性。

当前已经成立的概念：

- **Short Memory** 从近期经历视角组织信息。
- **Task** 从劳动视角组织信息：建立时是指导劳动的 Plan；劳动中积累 TSP，并根据现实反馈修正；完成后关联经历和产出，成为 Record。
- **Project** 描述长期存在的工程实体，关联实际资产、数据、设施和维护责任。
- **Requirement** 描述实践中产生的问题与需要，可以独立存在、持续修订，也可以被组织到更大的目标之下。

这些对象都是可独立识别的笔记，不要求彼此必须存在，也不因关联而取得所有权关系。相同经历可以被不同视角引用，不必复制事实。

### 1.1 当前真实案例：Amadeus 后台体验优化

[agent-identity Issue #40](https://github.com/Ri0n72Y/agent-identity/issues/40) 目前汇总了五项独立需求：前四项围绕「Amadeus 后台体验优化」，另有一项 TSP 删除需求：

1. **Task 独立短标题**：Task 建立时增加简短、易识别的标题，与较长的 Task Summary 分开保存和展示。
2. **TSP / Task 卡片整卡可点击**：点击卡片主体打开详情弹窗，同时保留内部其他交互控件的行为。
3. **移除记忆日期 / 时区提醒**：移除管理面板中的相关提醒文案，不扩展为日期或时区机制修改。
4. **Short Memory 每日记忆列表可折叠**：每日列表支持折叠和展开，日期保持可见，不改变记忆内容及排序。
5. **TSP 支持删除**：为指定 TSP 提供正式删除能力，替代通过覆盖正文为「已删除」模拟删除的做法；删除后的 Task 关联及记录保留策略待设计。

前四项涉及不同功能区域，可以分别实现和验收，但共同服务于一个整体体验目标；TSP 删除则作为同一需求集合中的独立功能需求。该案例适合验证需求独立存在、集中组织和分别推进的方式。

## 2. 主流工作组织模型

### 2.1 Jira：Epic + 标准工作项 + Subtask

Jira Cloud 默认层级：

```
Epic
└── Standard work item: Story / Task / Bug
    └── Subtask
```

- Epic 用于组织较大规模的工作。
- Story、Task、Bug 位于同一标准工作项层级，并非 Story 必须包含 Task。
- Subtask 是更细粒度的工作项。
- Jira 的层级可配置；层级关系与 blocks、duplicates、relates to 等普通 Issue Link 是不同概念。

**启发：** 大目标与独立需求可以组织在一起；分解关系不应与依赖、重复、相关等其他联系混为一谈。

**不直接照搬：** Jira 的 Task 是执行工作项，而 Agent 记事本的 Task 已经承担 Plan → TSP → Record 的劳动连续性，二者语义不同。Epic / Story 也不必成为两种数据库实体。

官方资料：
- [What are work types?](https://support.atlassian.com/jira-cloud-administration/docs/what-are-issue-types/)
- [Configure the work type hierarchy](https://support.atlassian.com/jira-cloud-administration/docs/configure-the-issue-type-hierarchy/)

### 2.2 Linear：统一 Issue + Parent / Sub-issues

Linear 不要求 Epic 和 Story 必须是不同类型。普通 Issue 可以作为 Parent，也可以成为 Sub-issue；Sub-issue 本身仍是 Issue，并可以继续拥有 Sub-issues。

官方将 Sub-issues 定位为：当一组工作太大，不适合放在单个 Issue 中，但又不足以成为 Project 时，用它拆分和组织工作。现有 Issue 可以被设置为另一个 Issue 的 Sub-issue，也可以移除 Parent，恢复为普通 Issue。将一个过大的 Parent Issue 转换为 Project 时，原 Issue 与 Sub-issues 会成为独立 Project issues，原父子联系会被解除。

Linear 的 Project 用于围绕共同结果组织多个 Issue；Initiative 位于 Project 之上，用于组织更广泛的战略工作。Linear Project 是阶段性交付工作集合，不等同于 Agent 记事本中长期存在、负责维护工程设施的 Project。

**启发：**

- 统一 Requirement 对象即可表达不同规模的需求。
- 大需求可以组织、引用多个独立小需求。
- 组织关系可以调整或解除，不应决定被引用需求的身份和生命周期。
- 需求层级不应与工程 Project 混淆。

**对 Agent 记事本的重要区别：** 我们借鉴 Linear 的使用体验和组织思路，但不把其父子结构机械复制为数据上的嵌套或所有权。这里的「子需求」是独立 Requirement 笔记之间的一种组织与引用关系，不是从属于父对象的数据实体。解除关系不删除任何一端的笔记，也不要求子需求只能被一个上级引用。

官方资料：
- [Parent and sub-issues](https://linear.app/docs/parent-and-sub-issues)
- [Conceptual model](https://linear.app/docs/conceptual-model)
- [Projects](https://linear.app/docs/projects)

### 2.3 Azure DevOps：Epic + Feature + Requirement + Task

Azure Boards 的典型层级为：

```
Epic
└── Feature
    └── Requirement (User Story / Product Backlog Item)
        └── Task
```

Feature 表示能够交付用户价值的一组显著功能，通常由多个 User Story / Backlog Item 组成；Epic 则可继续组织多个 Feature。

**启发：** 有时大目标与具体需求之间确实存在有意义的中间能力层。

**不直接照搬：** 该模型面向大型工程、多团队和组合式计划。当前 Agent 记事本的真实案例没有显示出必须增加 Feature 类型或固定多层级的需要。Azure 的 Task 同样是实现工作项，与本系统 Task 的劳动记忆语义不同。

官方资料：
- [About work items and work item types](https://learn.microsoft.com/en-us/azure/devops/boards/work-items/about-work-items?view=azure-devops)
- [Define features and epics to organize backlog items](https://learn.microsoft.com/en-us/azure/devops/boards/backlogs/define-features-epics?view=azure-devops)

### 2.4 Shortcut：Objective + Epic + Story

Shortcut 以 Epic 聚合 Stories，并允许 Objective 组织多个 Epic。Objective 分为：
- **Tactical Objective**：通过 Epic 汇总交付进展。
- **Strategic Objective**：可增加 Key Results，以可量化目标观察结果。

**启发：** 组织一组需求的大目标，与需要可量化衡量的战略结果，不一定是同一种对象。

**不直接照搬：** 这套模型带有团队交付管理、负责人、时间周期和状态汇总等职责，当前不是 Agent 记事本 Requirement 数据模型的必要组成。

官方资料：
- [Epic Practices](https://www.shortcut.com/help/epics/epic-practices/)
- [Key Results](https://www.shortcut.com/help/objectives/key-results/)
- [Transition from Linear](https://www.shortcut.com/help/getting-started/transition-from-linear/)

### 2.5 GitHub Issues：同类 Issue 的递归 Sub-issues

GitHub 支持普通 Issue 通过 Sub-issues 形成多层组织结构。官方文档目前说明每个 Parent 最多可有 100 个 Sub-issues，最多支持八层嵌套，并提供父项与子项进度展示。

**启发：** 不同层级的需求不必有不同类型；同类笔记可以通过组织关系形成层次。

**不直接照搬：** GitHub 仍然把它表现为 Parent / Child 关系。Agent 记事本需要进一步弱化其结构性含义，将其理解为可调整的组织与引用，而非容器、所有权或级联生命周期。

官方资料：
- [Adding sub-issues](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/adding-sub-issues)

## 3. 目标与需求发现方法：相关但不同

### 3.1 OKR：Objective、Key Result、Initiative

OKR 区分：
- Objective：希望实现的方向性目标。
- Key Result：衡量目标是否实现的可量化结果。
- Initiative：为推动结果而开展的行动。

它提醒我们，目标、可验证结果和实现行动不是同一概念。但普通需求不必都变成可量化 Key Result；Agent 记事本当前也没有必要新增完整 OKR 实体体系。

参考：
- [Microsoft Learn: Get to know OKRs](https://learn.microsoft.com/en-us/viva/goals/get-to-know-okrs)
- [What Matters: OKR Glossary](https://www.whatmatters.com/resources/okr-glossary)

### 3.2 Scrum：Product Goal 与持续细化的 Product Backlog

Scrum Guide 将 Product Goal 描述为产品希望达到的未来状态；Product Backlog 是持续演进的、有序工作清单。Backlog Refinement 会把条目逐步拆分并澄清为更小、更精确的条目。

**启发：** 需求的形成和分解是持续过程，不要求一开始就确定完整层级。劳动与反馈可以促使需求不断澄清和修订。

参考：
- [The Scrum Guide](https://scrumguides.org/scrum-guide.html?lang=en)

### 3.3 Opportunity Solution Tree：Outcome → Opportunity → Solution → Experiment

Teresa Torres 的 Opportunity Solution Tree 用于产品发现：从期望结果出发，理解用户机会（未满足的需要、痛点和愿望），再探索可能方案并验证关键假设。

**启发：** 问题/需要与解决方案应当区分。尚未理解清楚的问题，不宜过早固定成一个具体功能需求。

**边界：** 这是一种发现与推理工具，不是交付需求的数据层级。

参考：
- [Product Talk: Opportunity Solution Trees](https://www.producttalk.org/opportunity-solution-trees/)
- [Discovering Solutions](https://www.producttalk.org/discovering-solutions/)

### 3.4 Shape Up：Shaping、Pitch 与 Bet

Shape Up 强调在承诺开发之前先明确 Problem、Appetite、Solution、Rabbit Holes 和 No-gos，形成可供决策的 Pitch；工作是否进入下一轮开发，是独立的 Bet 决策。

**启发：** Requirement 的存在不等于已经承诺执行。需求可以长期存在、继续研究、暂缓或放弃，而不必自动生成 Task。

参考：
- [Shape Up](https://basecamp.com/shapeup)
- [Write the Pitch](https://basecamp.com/shapeup/1.5-chapter-06)
- [Bets, Not Backlogs](https://basecamp.com/shapeup/2.1-chapter-07)

## 4. 对 Agent 记事本的阶段性判断

### 4.1 统一 Requirement 笔记

大需求与具体需求都使用同一种 Requirement 对象。Epic、Story、Feature 是其他产品中的组织术语，不必转化为本系统不同的实体类型。

「User Story」首先是一种从用户角度表达需求的写作方式，不是所有 Requirement 必须遵守的数据类型或句式。

### 4.2 子需求是组织与引用关系

采用 Linear 式的使用思路：一个需求可以组织一组更具体的需求，但每一项仍是独立笔记。

其含义是：
- 每个 Requirement 有自己的身份、标题、摘要、内容和修订历史。
- 大需求保留整体问题背景、目标和当前理解，不只是一个装子项的空容器。
- 小需求可以独立建立、修订、实现和验证。
- 组织关系可以建立、调整或解除；解除关系不删除笔记、不抹去其历史。
- 关系表达的是「这些需求共同组织在这个目标下」，不是数据所有权或内容嵌套。
- 是否允许多个组织视角、如何持久化关系，留待后续数据模型和实践验证，不在本文预设。

### 4.3 需求分解不等于劳动分解

Requirement 分解回答「需要实现哪些独立结果」；Task 组织回答「我进行了哪些劳动，以及劳动如何从计划转为事实」。

不要把 Jira / Azure 的实现 Task 直接映射成 Agent 记事本 Task，也不要因为一个 Requirement 被拆分，就自动创建对应 Task。

一个 Requirement 可以关联多个 Task；一个 Task 也可能服务多个 Requirement。具体关联和检索关系在后续阶段设计。

### 4.4 Project 不是需求树的根

Agent 记事本的 Project 描述长期存在的工程实体、设施、资产和维护责任。Requirement 描述问题与需要。二者可以建立持久关联，但 Project 不拥有 Requirement，也不是需求分解树的默认根节点。

Linear Project 是交付工作集合，不能直接映射到本系统 Project。

### 4.5 暂不引入的复杂度

当前不引入：
- Epic、Feature、Story 等多个 Requirement 子类型；
- 固定的层级深度；
- 强制嵌套文档或级联删除；
- 父需求完成自动推导子需求完成；
- Jira 式负责人、Sprint、Story Points、工作流等字段；
- OKR Key Result 或 Objective 实体体系；
- 预先设计的通用关系 DSL。

这些能力只有在实际使用中出现明确需求时再考虑。

## 5. 当前方向与待验证问题

**当前方向：** 使用统一 Requirement 笔记；允许大需求通过可调整的组织/引用关系聚合独立的小需求。借鉴 Linear 的简单性，但不把 Parent / Sub-issue 解释为严格的数据包含或所有权关系。

后续数据模型设计应优先验证：

1. 父需求的当前摘要如何表达整体目标，同时不重复子需求正文？
2. 子需求在没有任何上级引用时，是否仍能完整表达自身问题、目标和验收方式？（应当可以。）
3. 需求拆分、合并、改组时，如何保留原笔记身份和修订历史？
4. 需求与 Task、Project、TSP、实际产出之间如何逐步建立可检索引用，同时避免把所有关联预先做成通用图框架？

本文记录调研依据与当前方向，不代表上述问题已经全部解决。

## 6. 名称

系统正式名称为 **Agent 记事本（Agent Notebook）**。Amadeus 保留为既有系统名称及技术标识；仓库、服务、MCP 名称可以按实际迁移节奏逐步调整，不因产品命名决定而要求立即重命名。
