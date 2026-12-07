# 常用开发技术栈（Development Stack）

> **定位**：跨项目、按需读取的开发选型标准，记录用户常用的成熟工具与默认分工；不是自动加载的 Skill，也不是固定脚手架。项目现有约束与实际需求优先。当前先维护 Web 前端部分，其他领域在有明确实践后补充。

## 1. 默认技术选型

| 职责 | 优先选用 | 使用边界 |
| --- | --- | --- |
| UI 与语言 | React + TypeScript | 功能组件负责业务依赖，展示组件通过 props 接收数据与事件。 |
| 通用组件 | shadcn/ui | 参考官方组件源码、组合与样式规范，按需维护组件；不使用 shadcn CLI。 |
| 图标 | Keyline Icons | 优先直接导入 React SVG 组件；沿用项目已经选定的 shadcn 兼容图标库也可以，如 Lucide。不要手绘现成图标。 |
| 路由 | React Router | 页面导航、路径参数和可分享的筛选条件（query params）。 |
| 状态 | Zustand | 共享业务状态、selectors 与 actions；简单局部展示状态仍使用 React。 |
| 状态更新 | Zustand Immer middleware + Immer | 对嵌套状态使用 `set(draft => { ... })`，避免手工复制、合并及维护多个副本。 |
| 状态持久化 | Zustand persist middleware | 按需保存明确需要恢复的状态，使用内建 hydration 和存储适配能力。 |
| HTTP 通信 | Axios | 使用实例、请求配置、响应处理、超时及取消机制，不另外制造通用请求框架。 |
| 包管理 | pnpm | 正常依赖安装生成锁文件，按项目需要固定依赖和构建环境。 |

Keyline 是我们的图标选型偏好，并非 shadcn/ui 唯一官方推荐；shadcn 默认示例使用 Lucide。选型不要求每个项目安装全部工具：只在对应需求实际存在时引入。

## 2. 组件

- React 组件的功能/展示边界遵循 [react-component-coding](../.agents/skills/react-component-coding/SKILL.md)，审查使用 [react-component-review](../.agents/skills/react-component-review/SKILL.md)。优先同文件私有 View，不为简单组件机械拆分。
- shadcn/ui 是开放组件源码与组合规范。参考 [官方 Skill](https://raw.githubusercontent.com/shadcn-ui/ui/refs/heads/main/skills/shadcn/SKILL.md) 的组件编写部分，直接阅读与维护需要的组件源码；遵循 composition、variant、语义化 token、表单与可访问性约定。无需 CLI、预设或全量组件。
- Dialog、Popover 等具有复杂交互的组件优先复用成熟原语及其焦点、遮罩、键盘和关闭机制，按产品需求配置，不自行重新实现一套事件系统。
- 优先使用 Keyline React 图标组件（`@keyline-icons/react` 或官方单图标 JSX），按需导入，保留复制源码所需的许可。导航链接与操作按钮的语义参考 [frontend-development](../.agents/skills/frontend-development/SKILL.md)。

## 3. 数据与状态

**React UI → Zustand Action → Axios → 服务端；响应通过 Store 更新 UI。**

- 一个业务事实尽量只有一个状态所有者；共享实体按需以稳定 ID 引用，派生结果使用 selector，不以组件回调维护互相同步的数据副本。
- Zustand 的 `get/set` 与同步 action 足以协调同一 Store 的状态变更；需要避免重复请求时，在开始异步操作之前更新状态。它不是跨客户端事务或数据库并发控制。
- Immer 负责不可变状态更新。需要复杂转换时继续使用可测试的纯函数；网络请求等副作用放在 action 或明确的服务边界，不在 Immer producer 中执行异步操作。
- persist 通过 `partialize` 指定持久化字段、`createJSONStorage` 选择存储；需要版本迁移时用其内建能力。浏览器存储可用于草稿、偏好等可恢复状态，不默认持久化所有 API 响应、凭据、请求状态或自动回放写入。正式业务数据由服务端确认；恢复草稿后按业务需要读取最新数据，避免用旧快照覆盖新事实。
- URL 持有需要分享、刷新恢复或前进后退的导航与筛选条件；Store 持有共享业务状态；React 局部状态持有仅当前展示组件需要的状态。不要在三处重复维护同一事实。
- Axios 使用项目实际需要的实例配置与类型化业务请求。可使用 interceptor 处理真正共有的通信行为，但不默认自动重试写入、不吞掉明确失败，也不把业务规则放进通用请求拦截器。取消客户端请求不等于撤销服务端写入。

## 4. 实践与审查原则

优先复用成熟开源库的通用能力；评价依赖时既考虑引入成本，也考虑它消除的自有实现、测试及长期维护责任。

当同类问题反复导致防御逻辑和专项测试增长时，先检查职责是否错置、现有库是否已提供能力，再决定是否继续实现。无需重新验证依赖库自身的通用机制，但必须验证它与本项目业务约定的集成行为；遵循 [effective-testing](../.agents/skills/effective-testing/SKILL.md)。只在真实需求出现时抽象，不为了统一技术栈重写已满足要求的实现。

## 官方参考

- [React](https://react.dev/learn)
- [shadcn/ui](https://ui.shadcn.com/docs) · [组件 Skill](https://raw.githubusercontent.com/shadcn-ui/ui/refs/heads/main/skills/shadcn/SKILL.md) · [主题](https://ui.shadcn.com/docs/theming)
- [Keyline Icons](https://github.com/keyline-icons/keyline-icons) · [Lucide](https://lucide.dev/)
- [React Router](https://reactrouter.com/) · [useSearchParams](https://reactrouter.com/api/hooks/useSearchParams)
- [Zustand](https://zustand.docs.pmnd.rs/) · [persist](https://zustand.docs.pmnd.rs/reference/middlewares/persist) · [immer](https://zustand.docs.pmnd.rs/reference/middlewares/immer)
- [Immer](https://immerjs.github.io/immer/)
- [Axios](https://axios-http.com/docs/intro)
- [pnpm](https://pnpm.io/)

插件式 Web 应用另参考 [React + Cordis](react-cordis.md) 与 [Function-first Cordis Plugin Programming](function-first-cordis-plugin-programming.md)，不因此要求普通 Web 项目引入 Cordis。
