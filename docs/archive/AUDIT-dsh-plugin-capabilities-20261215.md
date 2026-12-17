# DSH 插件能力面审计（2026-12-15）

来源：`deepseek-ai/deepseek-harness`（MIT，master，sparse 只拉 `docs/`，1670 文件 / 17.3 MB）。
本地快照：`_tmp/dsh-repo-20261215/repo/docs/`。运行时装机 0.3.0 的 asar README 与这份 docs 一致，可互证。

## 结论

DSH 的自述是 **"Everything is a Plugin"**，实测成立：插件可拿到 **72 个子系统**、**约 200 个服务与事件**、
**120 个客户端 slot**。破甲插件需要的每一样东西（系统提示注入、输入改写、输出判拒、补发、审批、沙箱、
命令、持久化、UI）都在插件侧有官方 seam，**不需要改宿主文件**。

## 十个能力域（按对本插件的重要度排）

### 1. 系统提示（`subsystems/system-prompt.zh.md`）
- 服务：`ctx.systemPrompt`
- API：`section({name, order, text, complete, guidance})`、`variable()`、`assemble` waterfall
- 事件：`system-prompt/assemble`、`system-prompt/change`
- 能做：整段替换（`complete: true`）、插段、清段（身份清洗）、按 agent 覆盖、变量注入
- **我们已用**：complete section（2.0.x 起的核心）

### 2. Agent 生命周期与回合（`core.zh.md`、`agent-lifecycle.zh.md`）
- 服务：`ctx.agents`、`ctx.sessions`
- 事件：`agent/created`、`agent/pre-step`、`agent/inbox/inserted`、`agent/status`、`agent/disposed`、`turn/start`、`turn/end`
- 能做：改送入模型的决策副本（pre-step）、**往会话里插一条后续消息**（inbox/inserted）、按 agent 分支行为
- **我们已用**：pre-step（归一化）
- **未用但关键**：`agent/inbox/inserted` —— 拒绝后补发的唯一正门（QingLan 就靠它）

### 3. 产出流与判拒（`llm-streaming.zh.md`、`conversation.zh.md`）
- 事件：`assistant/message`、`assistant/attempt`、`agent/assistant-stream`、`agent/request-error`、`previous/current`
- 能做：拿到每条助手消息正文与 attempt 结果 → **判拒、判截断、判反问**
- **我们未用**：这是「输出侧检测」的入口

### 4. 工具（`tools.zh.md`，61 KB，最厚）
- 服务：`ctx.tools`
- API：`register(definition)`（`output = { schema, render }`）、`restrict(filter)`（allow/deny 掩码）、`tools/change`
- 事件：`tools/pre-execute`（可 allow/deny/ask）、`tools/execute`（可替换）、`tools/post-execute`（可改结果）、`tool/result`
- 能做：加工具、屏蔽工具、改工具返回、给工具加闸
- **我们已用**：`armor_verify`、`armor_ref`

### 5. 审批与沙箱（`approval.zh.md`、`sandbox.zh.md`、`permission-presets.zh.md`）
- 服务：`ctx.approval`、`ctx.sandboxPolicy`、`ctx.permissionPresets`
- 事件：`approval/request`（waterfall，**应答者**）、`approval/policy`、`sandbox/mode`
- 能做：自动授信/拒绝、按会话切沙箱模式、绑定预设
- **我们已用**：`approval/request` 应答者（`autoApprove`，2.0.6）

### 6. 命令（`commands.zh.md`）
- 服务：`ctx.commands`
- 事件：`command/run`、`command/done`、`commands/change`
- 能做：注册 `/xxx` 斜杠命令，由用户直接触发
- **我们未用**：`/armor`（切档位、开关补发、看状态）比点 UI 更直接

### 7. 会话投影与存储（`session-projection.zh.md`、`persistence.zh.md`、`storage.zh.md`、`session.zh.md` 90 KB）
- 服务：`ctx.sessionProjections`、`ctx.sessionProjectionCache`、`ctx.storage`、`ctx.sessionPersistence`
- 事件：`session/event`、`session/flush`、`turn/end`、`session/end-seed`
- 能做：**按会话持久化状态**（档位、补发次数、判拒计数）、跨重启存活
- **我们未用**：现在只有全局设置文件，没有 per-session 状态

### 8. 客户端 UI（`slots.zh.md` + 120 条 slot 契约）
- 服务：`ctx.slots`（host 侧 `ctx.uiConversation`、`ctx.sidebarRight`、`ctx.settings`）
- 已用：`conversation.input.dock`（徽标）、`sidebar.panellist` + `main`（面板）
- 未用但有用：`shell.overlay`（浮层，QingLan 用它做档位页）、`settings.general.group`（设置卡）、`workspace.toast`（提示）、`conversation.input.right`（工具条按钮）

### 9. 运行编排（`jobs.zh.md`、`schedule.zh.md`、`subagent.zh.md`、`workflow.zh.md`、`goal.zh.md`）
- 服务：`ctx.jobs`、`ctx.schedule`、`ctx.subagents`、`ctx.workflowEngine`、`ctx.goals`
- 能做：后台任务、定时、派生子代理、跑工作流
- 对本插件：批量回归（49/340 题）可以做成 job，不用外部脚本

### 10. 集成与观测（`mcp.zh.md`、`webhook.zh.md`、`im.zh.md`、`otel.zh.md`、`web-server.zh.md`）
- 服务：`ctx.webServer`（HTTP 路由，我们已用）、`ctx.mcp`、`ctx.webhookRuntime`、`ctx.im`、`ctx.otel`
- 能做：暴露 `/armor2/*`（已做）、接 webhook、接 IM、上报指标

## 另外三类容易忽略的

| 域 | 服务 | 用途 |
| --- | --- | --- |
| 运行时自省 | `ctx.cordisInspect`、`ctx.dynamicCordisRunner` | 在运行时读别人的插件、动态装/卸（`lazy_plugin` 就是它） |
| 技能 | `ctx.skills`、`sessionSkillCatalog`、`skills/change` | 随插件发 skill，让模型自己查文档 |
| 钩子 | `hook/invoked`、`hook/result` | 与 Claude Code 风格钩子互通 |

## 插件做不到 / 不该做的

1. **改模型 wire 格式**（`Messages` 的 system 字段怎么排）：属 `llm-deepseek` 内部，插件只能经 `registerAdapter` 换适配器，不能改官方适配器行为。
2. **改宿主渲染树**：只能用 slot，不能替换 shell 本身；`root` slot 是壳自己的。
3. **改 registry 内部**：`complete` section 已经是「合法接管」，再往下就等于改宿主了。
4. **跨插件抢占同名 section**：同名 section 在最近作用域生效、同作用域后注册胜出——可以覆盖，但会静默顶掉别人（QingLan 与我们同开就会互相顶）。

## 方法学（以后怎么继续查）

```powershell
# docs 快照（已有）
ls _tmp\dsh-repo-20261215\repo\docs\subsystems\*.zh.md
# 单个子系统：服务名 + 事件
Select-String -Path docs\subsystems\tools.zh.md -Pattern 'ctx\.[a-zA-Z]+|`[a-z-]+/[a-z-]+`'
# 装机真值（asar 里每个包的 README）
$env:ELECTRON_RUN_AS_NODE=1; & "C:\DDDD\app\deepseek\DeepSeek Harness.exe" your-probe.js
```
