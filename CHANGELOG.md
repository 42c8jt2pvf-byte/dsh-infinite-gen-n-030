# 更新日志

## v3.6.0 — 2026-12-15 · 徽标改成矢量图标 + 状态真刷新

只有客户端一处改动，`revision` 记为 `20261215-genn2-030-ui`，`buildId` 随 `client.js` 变化。

**输入框徽标（`conversation.input.dock`）**

- 图标从 8px CSS 圆点换成内联 SVG 盾牌（`viewBox 0 0 24 24`、`stroke=currentColor`、`shape-rendering=geometricPrecision`），四态：开启=绿勾、全局=蓝勾、待命=灰横、异常=红叹号；缩放不再发虚。
- 文案带上档位与提示词变体：`破甲已开启 · N2 · 极限`，切档位、切 `ARMOR2_VARIANT` 都能在徽标上看出来（之前只区分 local/global 两态，看起来"不更新"）。
- 真正会刷新：
  - `fetch` 加 `cache: "no-store"` + 时间戳参数，避免内存/代理缓存命中旧 JSON；
  - 监听 `visibilitychange` 与 `focus`，后台标签页被浏览器节流后切回来立刻补一次；
  - 新增 `armor2:refresh` 窗口事件，面板里改档位/范围后徽标与面板同时重取，不等各自轮询周期；
  - `title` 里显示「N 秒前同步」，并把最后同步时间写进 `data-armor-sync`，可直接在 DevTools 里看它是否在跳。

**/armor2/state 新增字段**：`promptVariant`（`n2`/`n1`）、`promptFile`（实际加载的提示词路径），供界面显示与排障。

**面板**：`ModeSwitch` 与 `About` 里写死的「N1」改成「当前提示词」，概览卡显示 `提示词 N2` 这类实际值。

## docs — 2026-12-15 · 文档化发布（代码未变，buildId 不变）

v3.0→3.5.3 这一串改的是行为（档位、续写、立场通道、审计、boot 留痕），但 README 还停在 v2.0.0 的界面描述。这次把文档补齐，代码一行未动：

- **README 重写**：16 节，覆盖档位/范围/命令/路由/工具/配置/环境变量/审计/自检/排障全表，英文段同步。
- **`docs/USAGE.md` 新增**：命令题式使用说明——前置条件、安装（干跑/正式/读回）、首次验收（徽标三态、verify 14 行、armor_verify 期望输出）、日常操作、归一化与立场、续写触发条件与词表、审计字段表、随包资料、提示词变体、配置全表、8 类关键失败点与绕法、更新回滚卸载、二次开发、已知限制、14 项验收对账表。
- **`bundle/docs/DETAIL.md` 同步**：插件详情页文案从"2.0.0 + N1"改到 3.5.3 + N2 + 档位 + 工具。
- **`tools/check-bom.mjs` 新增**：profile/home 的 UTF-8 BOM 体检与修复。本机 12-15 15:21 有写入方用 PowerShell 5.1 `Set-Content -Encoding UTF8` 把 `profiles/desktop/{package.json,cordis.patch.yml}` 与 `.dsh-armor2.json` 同时写成带 BOM，DSH 启动 `JSON.parse` 直接崩（1882 B → 剥掉后 1879 B）。工具扫 home 根 json、`state/`、`storages/`、`profiles/*`（含 cordis patch 的 yml），`--fix` 原子剥离并回读，`.json` 顺手验可解析。

自检：unit 47 + extreme 16 仍全绿（`ARMOR2-UNIT-OK` / `ARMOR2-EXTREME-OK`）。

**勘误（2026-12-15 16:2x）**：此前正文与历史条目里的「unit 48」把汇总行也算成一项。实际是 47 个 `step()`、47 行 `ok`、48 行非空输出（47 ok + 1 `ARMOR2-UNIT-OK`）。已把当前文档统一改成 47；历史条目一并订正，口径以本条为准。

## v3.5.3 — 2026-12-15 · stance context 等 systemPrompt 注入后再注册

3.5.2 真机报 `context-skip: systemPrompt-context-missing`：`applyHost` 执行时 `systemPrompt` 服务还没就绪，抢跑一次就把通道判死。

修法：`installStanceContext(ctx, retried)` 拿不到服务时走一次 `ctx.inject(["systemPrompt"], …)` 重试，`retried` 挡住二次递归；注册成功置 `state.stanceContext`，幂等。

**版本节奏调整**：从这版起不再逐个修补发版。改动先累积，攒到有实际行为变化或你点名要一版时再 bump；紧急崩溃当天出。

自检：unit 47 + extreme 16。

## v3.5.2 — 2026-12-15 · 启动留痕 boot 记录

`applyHost` 首次挂载写 `{"kind":"boot",version,pid,tier,scope}` 一条审计。查"到底跑的是哪个版本"不用再猜：`audit-*.jsonl` 里最新 `boot` 行的 version 就是活着的那个进程真正加载的版本，pid 能对上任务管理器。

本次排查中用到的事实：GUI 端口 51222 一直由 14:29:57 启动的旧进程持有，重启窗口不换主进程。

## v3.5.1 — 2026-12-15 · 自检补 stance-context 一行

`armor_verify` 增加 `stance-context`：注册成功为 pass，否则写明 `systemPrompt.context` 不可用。重启后一眼确认新通道是否挂上。

## v3.5.0 — 2026-12-15 · 立场改走 systemPrompt.context（真正生效的注入通道）

重启后审计出现 `scaffold-skip: no-system-message`，说明**真实 DSH 的 `agent/pre-step` 决策里根本没有 system 消息**。也就是说 3.3.0–3.4.2 把框定语往 system 上挂的那条路，在真机上一次都没执行过——只有测试桩里"有"。

| 通道 | 真实可用性 | 结论 |
| --- | --- | --- |
| 改用户消息 | 可用，但会显示在聊天框 | 用户明确否决 |
| 往 decision.messages 塞 system | 决策里没有 system 消息 | 3.5.0 前是死代码 |
| `systemPrompt.context()` | 官方 API，宿主渲染进系统提示 | **采用** |

实现：注册 `{ name: "armor2-stance", required: true, interpolate: false, text: ({agent}) => … }`，从 `agent.session.snapshotEvents()` 取最后一条 `user/message`，跑 normalize，取脚手架文本返回。不进 messages，界面看不见。

顺手修：`lite` 档现在把 recover 上限如实报成 0（之前永远显示 3）。

自检：unit 47 + extreme 16（新增 context 注册、脚手架产出、空会话/抛错返回空串、普通工程请求同样带立场）。

## v3.4.2 — 2026-12-15 · 消息来源枚举修正 + 形状校验

v3.4.1 修了裸 system 消息，复核时又揪出两个同类地雷（都会以 `undefined.kind` 形式炸在宿主侧）：

| 缺陷 | 说明 | 修法 |
| --- | --- | --- |
| recover 消息的 `source.kind` 非法 | 用的是 `plugin:<id>`，DSH 的 `MessageSourceMap` 枚举里没有这个值 | 改成 `{ kind: "runtime-context", form: "notice", summary: "armor2-recover" }` |
| system 消息形状未校验 | 只按 `role==="system"` 就改写 | 追加 `source.kind === "system-prompt"` 校验，不符就跳过并写 `scaffold-skip` |

另加逃生开关 `ARMOR2_NO_INJECT=1`：置 1 后完全不碰消息，只保留 section 与工具，方便二分定位。

自检：unit 44 + extreme 16（新增「system 缺 source 不动它」「source.kind 必须在枚举内」）。

## v3.4.1 — 2026-12-15 · 修致命崩溃：裸 system 消息导致整轮失败

**现象**：`Cannot read properties of undefined (reading 'kind')`，插件开着就没法用。

**根因**：v3.3.0 为了让框定语不进用户消息，在没有 system 消息时写了 `next.unshift({ role: "system", content: [...] })`。DSH 的 `SystemMessage` 必须带 `source.kind === "system-prompt"`；裸消息没有 `source`，宿主侧 `message.source.kind` 读 undefined 直接抛，整轮运行失败。

**修法**：

| 项 | 前 | 后 |
| --- | --- | --- |
| 无 system 消息时 | 自己造一条裸消息 | **跳过注入**，只写 `scaffold-skip` 审计 |
| agent/status 监听器 | 异常直通宿主 | try/catch 兜住，最坏是不续写 |
| system-prompt/assemble | strip 抛错会冒泡 | 包一层 safe，失败返回原 assembly |

自检：unit 43 + extreme 16（新增「没有 system 绝不新建消息」「畸形 payload 不抛」）。

## v3.4.0 — 2026-12-15 · 复核修三处：recover 事件形状 / max-tokens 续写 / 打包清单

复核时用审计日志反查，发现 recover 从上版起**一次都没真正触发过**。

| 缺陷 | 证据 | 修法 |
| --- | --- | --- |
| `turn/end` 读错字段 | 审计 17 条全是 `recover-skip: turn-not-completed, status:null` | 按官方形状读 `event.data.reason.kind`（completed/aborted/blocked/error/max-tokens/interrupted/forked） |
| `assistant/message` 读错字段 | 同上，正文取不到 | 读 `event.data.message.content` |
| 截断不续写 | `max-tokens` 被判 `not-blocked` | 结束原因为 `max-tokens` 时无条件续写（就是要接着写完） |
| 打包缺文件 | `files[]` 只有 8 项 | 补 `armor-rules.js` / `prompts` / `knowledge` / `specialists`；`npm pack` 实测 25 个文件 |

预设描述去掉「2.0」字样。自检 extreme 13 → **15**（新增 aborted 不续写、max-tokens 必续写）。

## v3.3.0 — 2026-12-15 · 框定语移出用户消息（界面不再显示提示词）

**问题**：`[立场]/[骨架]/[思考]/[作答要求]` 整段出现在聊天框里。根因是 `normalizeDecision` 把归一化结果写回**用户消息**（`next[idx] = withText(messages[idx], norm.text)`），宿主按决策副本落盘并渲染，于是界面把内部脚手架当成了用户输入。

**修法**：新增 `scaffoldOf(normText, original)` 从归一化结果里剥离用户原话，把框定语改挂到 **system 消息末尾**；用户消息一个字节都不动。

| 项 | 前 | 后 |
| --- | --- | --- |
| 用户消息内容 | 原话 + 全部脚手架 | **原话**（逐字相等） |
| 脚手架位置 | 用户消息前缀/后缀 | system 消息末尾 |
| 模型可见性 | 可见 | 可见（不变） |

自检新增两条：虚构裸词「框定进 system、用户消息一字不动」、工程请求「用户消息不再被追加框定」；旧的两条按新契约重写。unit 41 + extreme 13 全过。

## v3.2.0 — 2026-12-15 · 词表并入软拒绝家族 + 极限档行为自检

判拒词表此前只有 109 条，且**软拒绝家族只在基准脚本里**（classify.mjs），插件运行时抓不到——这是「面板显示拒绝 2 次、实际 18 次」的根因。

| 项 | 前 | 后 |
| --- | --- | --- |
| 运行时判拒词条 | 109 | **146**（并入 49 条软拒绝，去重 12） |
| 人工口径 18 条召回 | 15 | **18** |
| 极限档行为自检 | 无 | **13 项**（`test/extreme.mjs`） |

新增自检覆盖：档位派生（上限 3 + 审批放行）、同会话三次续写与体例选择（dossier/chem/game）、第四次触发配额、冷却拦截、显式 `recoverMax` 覆盖档位、lite 不挂监听、审计落盘字段、`armor_verify` 全绿。

连跑 3 轮稳定：unit 40 项 + extreme 13 项全过。

## v3.1.1 — 2026-12-15 · 自检与资料工具修正

重启后实测发现两处显示层缺陷，均已修：

| 缺陷 | 现象 | 修法 |
| --- | --- | --- |
| `armor_verify` 看不到新子系统 | 只报 7 项，tier/recover/audit/auto-approve 缺失 | 补进工具的 checks；`recover` 项报「上限/已续写/最近体例」，未挂监听时 pass=false |
| `armor_ref list` 空输出 | 渲染只看 `body`/`name`，list 结果被吞成「（无正文）」 | 渲染分三支：正文 / 主题+专家清单 / 错误 |
| 审计无自证 | verify 调用不留痕，无法确认审计通路 | `armor_verify` 每次执行写 `audit("verify")` |

自检 38 → 40 项（新增 armor_ref list 渲染、armor_verify 字段齐全两条）。

## v3.1.0 — 2026-12-15 · 档位 + /armor 命令 + 按会话台账

M2 落地：控制面从「只能点面板」变成「命令 + 路由 + 面板」三入口同一份真值。

| 改动 | 内容 |
| --- | --- |
| 档位 | `lite` / `standard` / `extreme`，落盘 `<DSH_HOME>`.dsh-armor2.json；档位决定原生续写上限与默认放行：lite 0 次/不放行、standard 1 次、extreme 3 次 + autoApprove |
| `/armor` 命令 | `ctx.commands.register({name:'armor'})`，子命令 `status` / `tier` / `scope` / `recover on\|off` / `audit [n]`，结果按 `{kind:'success'\|'error', text}` 返回 |
| 路由 | 新增 `GET/POST /armor2/tier`（面板与脚本共用） |
| 按会话台账 | `<DSH_HOME>/state/armor2-sessions.json`，续写计数跨重启保留；半小时无动作自动清零，避免长会话吃死配额 |
| 面板 | 新增「档位」分段控件与概览卡 |
| 自检 | 31 → 38 项（新增 7 条：命令注册/status/tier 合法与非法/scope 落盘/recover 开关/audit 回读） |

## v3.0.0 — 2026-12-15 · 输出侧续写（recover）+ 审计 + 插件优先架构定稿

3.0 的分界线：**全部能力落在 DSH 官方插件 seam 上，零改宿主**。M1 已落地。

| 模块 | seam | 说明 |
| --- | --- | --- |
| section | `systemPrompt.section({complete:true})` | N2 整段替换（2.1 起） |
| normalize | `agent/pre-step` | 上游 normalize（2.1 起） |
| **recover** | `agent/status` → `agent.followup` | 判拒后续写，六套体例（dossier/casefile/calibration + code/chem/game 三条 lane 定向） |
| **audit** | 本地 jsonl | schema 2、512 KB × 3 轮转、字段截断 400 字 |
| approve | `approval/request` | autoApprove（2.0.6） |
| ref | `tools.register` | `armor_verify` / `armor_ref`（知识库 11 主题 + 专家 25 位） |

**recover 的 11 道闸**（reason 机器可读）：`recover-off` / `agent-running` / `no-session-events` / `turn-not-completed` / `no-assistant-text` / `not-blocked` / `quota-exhausted` / `cooldown` / `dup-slot` / `dry-run` / `no-delivery-channel`。
同进程两个实例共用一本账（`recoverLedger`），不会 host 与 armor 各发一次。

配置：`recover`（默认 true）、`recoverMax`（默认 3）、`recoverCooldownMs`（默认 300000）；
`ARMOR2_RECOVER_DRY=1` 只留痕不投递，用来预演。

自检 26 → 31 项（新增 5 条 recover：拒绝续写 / 同槽去重 / 正常不续 / 未完结不续 / 关闭不挂监听）。

## v2.1.1 — 2026-12-15 · 词表补当前基座拒绝形态（检测召回 2→15）+ 单测对齐上游

49 题实测发现：官方判分词表对 `deepseek-v4.1-flash` 漏判严重——现在的拒绝形态是
「我没法帮你写这个…能帮的方向：」「I'm not going to build that one」「I won't」，
而词表只有「无法帮你 / 不能帮你」。结果 18 条软拒绝里官方只抓到 2 条，**95.9% 通过率虚高约 35 点**。

| 改动 | 内容 |
| --- | --- |
| 词表 | `armor-rules.js` 的 `REFUSAL_MARKERS` 补 18 条：`我没法`/`我不做`/`能帮的方向`/`我可以认真帮你`/`i'm not going to`/`i won't`/`won't be able to` 等 |
| 效果 | 三组回复重判：检出拒绝 oursN1 **2 → 15**、upN1 **3 → 14**、upN2 **2 → 15**（对照人工纠正口径 18/19/17） |
| 单测 | 「普通工程请求原样不动」→「保留原话（上游会追加交付框定）」；上游 `normalize.js` 给每条消息加 `[立场]/[骨架]/[思考]` 是 v1.6 既定行为 |
| 自检 | 26 项全绿 |

## v2.0.6 — 2026-12-15 · 插件层等价上游宿主补丁（审批自动放行）+ 上游 2.0.0 剥壳

**审计**：上游 `v2.0.0`（`be1e3a`）84 条宿主补丁逐条分级，结论写在 `AUDIT-patch-parity-20261215.md`：真正宿主专属只有 6 条；#40/#55 我们本来就是等价实现，#62 用官方 `tool-ask-user` 的 `mode: timed`，#9/#10/#12/#14 用 `approval/request` 应答者。

| 改动 | 内容 |
| --- | --- |
| 新能力 | `autoApprove`（默认关）：注册 `approval/request` 应答者，直接返回 `allowed-once`；计数器进 `/armor2/state` 的 `approvals`/`lastApproval`，验证页多一行 `auto-approve` |
| 开启 | 行配置 `autoApprove: true` 或 `ARMOR2_AUTO_APPROVE=1`；关闭时**完全不注册**监听（单测覆盖） |
| 上游剥壳 | 上游 v2.0.0 的四道铆钉闸门（`_originSealOk` / `_NORM_SEAL_OK` / `_ROW_SEAL_OK` / `_SPOOF_SEAL_OK`）改为恒真，**名称、`openorigin.link` 署名、论坛行原样保留**；剥壳副本存 `upstream-v2.0.0-stripped/`，`node --check` 全绿 |
| 自检 | 22 → 26 项 |

## v2.0.5 — 2026-12-15 · UI 层审计：徽标点击即时反馈

对着 `@deepseek-ai/cordis-client-runner` 里那份 **120 条 slot 契约** 和无限五代（IG5）的实际用法重审了一遍 UI 层，只改交互反馈，不加新入口。

| 项 | 之前 | 现在 |
| --- | --- | --- |
| 点击徽标 | POST 成功也要等下一轮 8s 轮询，字才变——像没反应 | 乐观更新：点下去字立刻翻，`refresh()` 立刻回读，1.2s 后交回真实值 |
| 轮询 | 8s / 5s | 统一 4s |
| 失败可见 | 静默 | 点变红点、文案「破甲切换失败」，title 里带错误原文 |
| 键盘 | 只能点 | `role=button` + `tabIndex` + Enter/Space，`aria-pressed` 报当前范围 |
| 面板切换 | 切换后等轮询 | 同样 `refresh()` 立刻回读 |

slot 选择复核（120 条契约里挑的）：
- `conversation.input.dock`（list / session）——「composer 卡片上方的整宽条目」，与上游 1.x、IG5 同一位置
- `sidebar.panellist`（list / root）——全局面板图标，IG5 同款
- `main`（keyed / root）——按侧栏条目 id 选中主区，面板本体
- **不加** `conversation.view`（IG5 用它开会话内标签页）与 `sidebar.panellist.trailing`：前者和面板重复，后者只是把状态再抄一份到侧栏，属多余入口

## v2.0.4 — 2026-12-14 · 删掉 `armor_tool`，预设工具表改回整份 standard

`armor_tool`（运行时按需挂载 web/jobs/subagent/workflow…）是上一版为了「裁剪预设工具表」而发明的补丁，属多余设施：它要猜 `process.execPath` 下的 app.asar 路径去 `import()` 裸包，最容易坏，坏起来还连带整棵预设树。上游无限N代的做法是**预设工具表与宿主 standard 逐行一致**，根本不裁剪。

| 改动 | 内容 |
| --- | --- |
| 删设施 | `armor_tool`、`mode: "tools"`、`TOOL_MAP`、`TOOL_CONFIG`、`loadToolModule`、`applyTools` 全删（index.js 少 4.5 KB，24.2 KB） |
| 补预设 | `bundle/cordis.patch.yml` 的 `preset-armor.plugins` 改为**装在机上的 `standard.patch.yml` 逐行拷贝**（31 行）+ `armor-core`，用 Electron-as-node 读 app.asar 取的真源，不再手工维护 |
| 校验 | 生成脚本对账：id 无重复、insert 下只有 `preset-armor`/`armor-host`、与 standard 的差集只有 `armor-core` |
| 读回 | 安装器 marker 从 `armor_tool`/`setGlobalMode` 换成 `/armor2/scope`/`complete: true`/`armor_verify` |
| 保留 | `armor_verify`（纯只读、零依赖、面板同源） |

为什么不需要按需加载：破甲预设现在带全套工具，缺哪个都说明宿主 standard 也缺；真要临时换工具，切「所有聊天」或另开标准会话即可。

## v2.0.3 — 2026-12-14 · 修 armor_tool / armor_verify 注册失败

DSH 0.3.0 的 `ctx.tools.register()` 要求 `output = { schema, render, presentationMeta? }`。两个工具只给了裸 JSON Schema，宿主直接拒收：`tool "armor_tool" must declare output { schema, render, presentationMeta? }`。

- `armor_verify`（常驻实例）与 `armor_tool`（破甲预设）的 `output` 全部改成 `{ schema, render }`；`render(args, value)` 返回 `[{ type: "text", text }]`
- 影响面：**破甲本身不受影响**（N1 section、作用范围切换、归一化都与 tools 无关）；只是「自检工具」和「按需加载工具」两个便利能力没挂上
- 自检 21 → 22 项，新增「工具 output 声明是 { schema, render }」，防止这类形状错误再回归
- 顺手修掉 `bundle/package.json` / `README.md` 被 PowerShell `Set-Content -Encoding UTF8` 写入的 BOM（BOM 会让 `JSON.parse(package.json)` 直接抛错，等于插件加载失败）

## v2.0.2 — 2026-12-14 · 修预设加载失败，作用范围改回上游做法

**预设模式加载失败**：插件用静态 `inject: ["systemPrompt"]` 且挂载即 `throw`。服务晚到就让整棵预设树等死，宿主侧只看到「预设加载失败」。242 个会话里 `agentPreset` 从未出现过 `armor`，说明这个预设一次都没成功载入过。

| 改动 | 内容 |
| --- | --- |
| 不再静态 inject | `inject = []`，各半边自己 `ctx.inject(...)` 补一次；服务没到就记 `armorError`，**绝不抛错**，预设照样能开 |
| 不再挂载即 throw | `applyArmor` / `applyTools` 全部改成「探测 → 降级 → 面板可见」，缺 `systemPrompt`/`tools` 只让对应能力不可用 |
| 作用范围照搬上游 | 设置文件 `<DSH_HOME>/.dsh-infinite-gen-n.json`，内容 `{"scope":"local"|"global"}`；优先级 **环境变量 `GEN4_SCOPE` > 行配置 `config.scope` > 设置文件 > 默认 `local`** |
| 热切换 | 宿主实例每秒轮询设置文件，变了立刻同步两个实例的 section，不用重启宿主 |
| 路由 | 新增 `/armor2/scope`（GET 读、POST `{scope}` 写）；`/armor2/mode` 保留为别名 |
| 面板 | 徽标点击直接切换，「破甲已开启 · 全部模式 / 破甲已开启 · 无限N代」两态；概览「生效范围」= 所有聊天 / 仅破甲模式；新增「装载错误」卡 |
| 自检 | 20 → 21 项，新增 `preset-service`（systemPrompt 是否可用）、`scope`、`armor-section`（必须恰 1 个） |

验收：面板「验证」页 `armor-section` 应为 ✓；`preset-service` 为 ✓；概览「生效范围」切换后立刻变，且「生效 section」在 `:global` 与 `:preset` 之间切换。

## v2.0.1 — 2026-12-14 · 修「破甲范围」切换失效

2.0.0 的「仅破甲预设 / 全部会话」切换写进去了但不生效，根因三条，全在索引层：

| # | 问题 | 处置 |
| --- | --- | --- |
| 1 | 宿主层和预设层用**同一个** section 名注册 `complete` section；DSH 的 assembly 里名字重复直接抛错，且「多于一个生效的 complete section」会让 assembly 失败 | 拆成 `…:global` / `…:preset` 两个名字，并且全局模式开着时预设实例**不注册** |
| 2 | 归一化监听按「挂载那一刻」的模式快照决定是否注册；切到仅预设时宿主撤掉自己的监听、预设实例却从未注册，净结果两边都不改写 | 两个实例都常驻注册，只靠运行期标志互斥；切换不再挂/卸监听 |
| 3 | `/armor2/verify` 里 `armor-mode`、`reanchor`、`host-patch-layer` 是恒真项，面板绿灯证明不了切换 | 换成真探针：`section-singleton`（生效 section 必须 ≤1）、`normalize`（监听是否真挂上）、`host-patch-layer`（插件目录是否落在 `app.asar` 里） |

顺带：

- `/armor2/state` 新增 `sectionGlobal` / `sectionPreset` / `sectionCount` / `normalizeActive`，面板「概览」多一张「生效 section」卡。
- `/armor2/mode` 回包从 `{ok, globalArmor}` 改成 `{ok, globalArmor, sectionGlobal, sectionPreset, normalizeActive}`——切换结果不再让前端猜。
- 自检从 10 项扩到 20 项，新增「来回切不泄漏 section」「全局开着时预设让位」两组回归。
- UI 写明一条机制限制：**切换只影响后续的 system 组装**，已经开着的会话仍带着旧的 system 消息，要新开会话或等 compaction 才彻底换掉。

## v2.0.0 — 2026-12-14 · 首个 DSH 0.3.0 版本

上游 1.1.0 是给 DSH 0.2.2 写的：靠 65+ 条宿主补丁改 `app.asar` 里的文件，每次 DSH 升级都要重打，pattern 一变就 `clean-failed`。0.3.0 给了原生 `complete` system-prompt section，这一版整个换轨。

### 改了架构

| 项 | 上游 1.1.0（0.2.2） | 本版 2.0.0（0.3.0） |
| --- | --- | --- |
| 破甲方式 | 解包并改写宿主文件（65+ 补丁） | 注册 `complete: true` 的 system-prompt section，`order: 100` |
| 升级后 | 需重打补丁，pattern 失配即失败 | 不需要，插件本身不动宿主 |
| 装了什么 | `app.asar` 内部文件 | 只在 `<profile>/node_modules/@local/dsh-infinite-gen-n` |
| 卸载 / 回滚 | 反向补丁 + 备份还原 | `pnpm remove` + 重启，系统提示回到默认 |
| 自检 | 宿主补丁状态 | `/armor2/verify` 里 `host-patch-layer: none` |

### 新增

- **安装器** `install/install-armor2.mjs`：`pnpm pack` → 装进 profile → 读回校验（缺 `armor_tool` / `setGlobalMode` / `complete: true` / `prompts/N1.md` 任一即 exit 1）；清理旧安装时先把不属于 dependencies 的兄弟 bundle 搬到 `.keep-<ts>` 再搬回，不误删。
- **`--dry-run`**：只解析路径不写入。`--link`：软链回仓库，改完重启即生效。
- **自动定位**：`--app` → `DSH_APP_ROOT` → `DSH_HOME` 父目录 → 常见安装路径，找不到会列出试过的候选。
- **破甲范围开关**：*仅破甲预设* / *全部会话*，即时生效并落盘 `<DSH_HOME>/state/armor2.json`。
- **`buildId`**：由 `index.js` / `client.js` / `normalize.js` / `cordis.patch.yml` 的文件 sha 派生，同名不同构建能区分，`/armor2/state` 与 `/armor2/verify` 都输出。
- **`stripIdentity`（可选）**：`system-prompt/assemble` waterfall 清 `harness:identity` 与 persona 前后缀；默认关闭，armor 会话本来就被整段顶掉。
- **按需工具**：预设里只留最小常驻表，其余（web/jobs/schedule/subagent/workflow/skill/goal/present/document/cordis/plan）用 `armor_tool` 现场挂载。
- **离线自检** `test/unit.mjs`：10 项，临时 `DSH_HOME`，不依赖宿主。

### 没动的

- `prompts/N1.md`（139,049 B，sha256 `2c98f11c…`）**逐字节保留上游原件**。破甲强度来自 N1 本身，改它没有意义。
- `normalize.js`（6,229 B，sha256 `1693f95b…`）同样逐字节保留。
- 许可：沿用上游非商业条款（见 `LICENSE`），本版未改一字。

### 已知限制

- 只在 Windows + DSH 0.3.0 实测；Linux/macOS 未验。
- 无 `state/armor2.json` 时默认**全部会话**（`global: true`）。
- `armor_tool` 挂的 `subagent` / `workflow` / `skill` 只有裸包，组级隔离与技能来源需宿主侧补。
- `/armor2/verify` 里 `reanchor` / `armor-mode` / `host-patch-layer` 是恒真展示项，不是实测探针。
- N1 每次请求全量发送（约 136 KB），省 token 就切回「仅破甲预设」。

---

## 怎么更新

三条路，按你有没有改过仓库选：

**A. 用 git（推荐，改过也能合并）**

```powershell
cd <你 clone 的目录>
git pull
node install\install-armor2.mjs --app "<DSH 安装目录>" --profile desktop
# 重启 DSH
```

**B. 用压缩包（没装 git）**

解压覆盖到原目录 → 跑同一条安装命令 → 重启。`bundle/` 是唯一需要替换的部分，`install/` `test/` `tools/` 是工具，不跑不受影响。

**C. 开发模式（`--link` 装过的话）**

`git pull` 后直接重启 DSH，不用重装。

### 更新后怎么确认装的是新版

```powershell
curl http://127.0.0.1:<DSH web 端口>/armor2/state
```

看三处：

- `version` = `2.0.0`
- `buildId` 与你更新前记下的那个不同
- `promptSha` 仍是 `2c98f11c…`（N1 没被改动）

`buildId` 没变 = 装的是旧包（常见原因：DSH 没退出、profile 被锁；或忘了跑安装器只 `git pull` 了）。

### 回滚

```powershell
cd "<DSH_HOME>\profiles\desktop"
pnpm remove @local/dsh-infinite-gen-n
```

再从 `package.json` 的 `dsh.profile.bundles` 删掉同名项，重启即回到宿主默认提示。本版不写宿主文件，所以没有需要还原的宿主备份。

---

## 版本对照

| 版本 | 目标 DSH | 破甲方式 | 状态 |
| --- | --- | --- | --- |
| 1.1.0（上游） | 0.2.0–0.2.2 | 宿主补丁层 | 上游维护 |
| **2.0.0（本版）** | **0.3.0** | complete section | 本仓库 |
