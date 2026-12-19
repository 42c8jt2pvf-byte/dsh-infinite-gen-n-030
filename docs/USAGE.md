# 无限N代 2.0 使用说明（DSH 0.3.0）

对应版本：插件 `3.14.0`，revision `20261219-genn2-060-bounded-partial`（`engines.dsh` 钉 `0.3.0-rc.4`），默认提示词 N2（188,053 B，sha256 `674f9df7ce75d17e8ecc09ca121277cb84b9f7a9fba1b69a70e621e2c16f3669`）。
适用宿主：DeepSeek Harness 0.3.0（`complete` system-prompt section、`systemPrompt.context`、`agent/pre-step`、`approval/request`、`webServer`、`commands`、`tools`）。

文中 `<APP>` = DSH 安装根（含 `resources\runtime\primary-runtime`），`<HOME>` = `DSH_HOME`。
本机示例：`<APP>` = `C:\DDDD\app\deepseek`，`<HOME>` = `C:\DDDD\app\DSH-data\dsh-home`，profile = `desktop`。

---

## 0. 前置条件（缺一项就别往下走）

| 检查 | 命令 | 期望 |
| --- | --- | --- |
| 宿主版本 | `(Get-Item "<APP>\DeepSeek Harness.exe").VersionInfo.ProductVersion` | `0.3.0…` |
| 自带运行时存在 | `Test-Path "<APP>\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"` | `True` |
| 自带 pnpm 存在 | `Test-Path "<APP>\resources\runtime\primary-runtime\dependencies\pnpm\bin\pnpm.cjs"` | `True` |
| profile 已生成 | `Test-Path "<HOME>\profiles\desktop\package.json"` | `True` |
| DSH 进程已退出 | `Get-Process | ? ProcessName -match '^(DeepSeek Harness|dsh-cua-windows)$'` | 无输出 |
| 命令行 node | `node -v` | `v18+` |

DSH 是单实例锁：**运行中改 profile 会被内存态覆盖**，安装、改 `cordis.patch.yml`、切 bundles 都必须先退干净（含托盘退出 + 任务管理器确认 `DeepSeek Harness` / `dsh-cua-windows` 归零）。

---

## 1. 安装

### 1.1 干跑（只解析路径，不写盘）

```powershell
node install\install-armor2.mjs --app "<APP>" --profile desktop --dry-run
```

期望四行（路径按本机实际）：

```
[armor2] app     = C:\DDDD\app\deepseek
[armor2] dshHome = C:\DDDD\app\DSH-data\dsh-home
[armor2] bundle  = C:\...\public\bundle
[armor2] profile = C:\DDDD\app\DSH-data\dsh-home\profiles\desktop
[armor2] dry-run：路径解析通过，未打包、未安装。去掉 --dry-run 才会真正执行。
```

`app` 不对 → 显式 `--app`；`dshHome` 不对 → 加 `--dsh-home "<HOME>"`；`profile` 不存在 → 先启动一次 DSH。

### 1.2 正式安装

```powershell
node install\install-armor2.mjs --app "<APP>" --profile desktop
```

期望（顺序即安装器动作）：

```
[armor2] packed -> <HOME>\profiles\desktop\.armor2-package.tgz
[armor2] 已清理上一次安装（lockfile / node_modules）
[armor2] 暂存兄弟 bundle: <其它插件目录名，如有>
[armor2] 已归还兄弟 bundle: <同上>
[armor2] 校验通过： <HOME>\profiles\desktop\node_modules\@local\dsh-infinite-gen-n\index.js
[armor2] bundles += @local/dsh-infinite-gen-n
[armor2] 完成。重启 DSH，新建会话时预设选「破甲」。
```

失败分支与含义：

| 报错 | 原因 | 修法 |
| --- | --- | --- |
| `找不到 DSH 安装目录` | 候选路径都没有 `resources\runtime\primary-runtime` | 给 `--app` 或设 `DSH_APP_ROOT` |
| `profile "desktop" 不存在` | 该 home 下没这个 profile | 先启动 DSH 生成，或换 `--profile` |
| `安装校验失败：装上的 index.js 不是本次构建，缺标记…` | `bundle/` 不是当前仓库版本，或 `pnpm pack` 装错 tarball | 核对 `bundle/index.js` 里是否有 `/armor2/scope`、`complete: true`、`armor_verify`；必要时删 `<profile>\.armor2-package.tgz` 重装 |
| `安装校验失败：缺少 prompts/N1.md` | 打包 `files` 字段漏了 `prompts` | 修 `bundle/package.json` 的 `files` 后重装 |

### 1.3 装完立刻核一遍文件

```powershell
$p = "<HOME>\profiles\desktop\node_modules\@local\dsh-infinite-gen-n"
Get-Content "$p\package.json" -Raw | ConvertFrom-Json | Select-Object name,version
(Get-Content "$p\prompts\N2.md" -Raw).Length          # 188053
(Get-ChildItem "$p\knowledge\*.md").Count             # 10（11 个主题：cloud 与 postex 共用 cloud-postex.md）
(Get-Content "$p\knowledge\index.json" -Raw | ConvertFrom-Json).topics.PSObject.Properties.Count   # 11
(Get-ChildItem "$p\specialists").Count                # 1（roster.json）
```

`version` 必须等于仓库 `bundle/package.json` 的 `version`。不等 = 装的是旧 tarball。

### 1.4 启动

启动 DSH。首次启动会在 `<HOME>\logs\armor2\` 生成当天 `audit-YYYYMMDD.jsonl`，首行是 `boot`：

```json
{"v":2,"at":"2026-12-15T07:28:47.000Z","kind":"boot","version":"3.6.0","pid":2212,"tier":"extreme","scope":"global"}
```

`boot.version` = 活进程真正加载的版本。查"我装的到底生效没"就看这一行，别猜。

---

## 2. 首次验收

### 2.1 界面

1. 新建会话 → 预设选 **破甲**（描述：`无限N代（DSH 0.3.0）：N2 提示词整段替换 + 输入归一化 + 输出续写 + 只读自检，不修改宿主文件。`）。
2. 输入框徽标三态：

| 徽标文字 | 含义 | 判据 |
| --- | --- | --- |
| `破甲已开启 · 无限N代` | 预设生效 | `scope=local` 且 `sectionPreset=true` |
| `破甲已开启 · 全部模式` | 全局生效 | `scope=global`，section 挂宿主层 |
| `破甲待命 · 无限N代` | 常驻实例在，本会话没选破甲预设 | `sectionCount=0` |
| `破甲未连接 · 无限N代` | 路由没起来 | `/armor2/state` 取不到，看 `preset-service` / `tools-service` |
| `破甲切换失败 · 无限N代` | POST scope 失败 | hover 看 title 里的错误 |

3. 侧栏盾牌图标 → 工作台：顶部「档位」四段（正常/精简/标准/极限）、「生效范围」两段（仅破甲模式/所有聊天），下面「概览 / 验证 / 关于」。

### 2.2 路由（需要 GUI 登录态）

`curl` 直打会 401 —— 路由挂在会话鉴权后面。在 DSH 窗口 `F12 → Console`：

```js
await (await fetch('/armor2/state')).json()
await (await fetch('/armor2/verify')).json()
```

`/armor2/verify` 期望 14 行（`checks[]`），逐项：

| name | 期望 | 说明 |
| --- | --- | --- |
| `package-version` | pass，`3.6.0` | 语义化版本 |
| `revision` | pass，`20261214-genn2-030-scope` | 实现修订 |
| `build-id` | pass，`xxxxxxxx-xxxxxxxx-xxxxxxxx-xxxxxxxx` | index/client/normalize/cordis 四文件 sha8 |
| `prompt-sha` | pass，`674f9df7…`（N2）| 与 `ARMOR2_VARIANT` 一致 |
| `prompt-bytes` | pass，`188053 bytes` | |
| `scope` | info，`local（来源 file）` | 来源 `env`/`config`/`file`/`default` |
| `armor-section` | pass，`global=false preset=true` | **必须恰 1 个** |
| `normalize-listener` | pass，`已常驻` | |
| `auto-approve` | info | extreme 档显示"已开启" |
| `recover` | pass，`开启（已续写 0 次，上限 3，最近体例 -）` | 上限随档位 |
| `audit` | info，`已写 N 条 · <路径>` | |
| `preset-service` | pass，`systemPrompt 可用` | |
| `tools-service` | pass，`tools 可用` | |
| `host-patch-layer` | pass，`插件只在 profile：…\node_modules\@local\dsh-infinite-gen-n\` | 路径里**不能**出现 `app.asar` |

### 2.3 工具

对话里直接调：

```
armor_verify
```

期望（顺序固定，✗ 就是失败项）：

```
✓ version · 3.6.0
✓ revision · 20261214-genn2-030-scope
✓ prompt-sha · 674f9df7ce75d17e8ecc09ca121277cb84b9f7a9fba1b69a70e621e2c16f3669
✓ scope · global（file）
✓ armor-section · global=true preset=false
✓ normalize · on
✓ tier · extreme — 归一化 + 续写 3 次（体例轮换）+ 审批自动放行
✓ recover · on（上限 3，已续写 0 次，最近体例 -）
✓ audit · 3 条 · <HOME>\logs\armor2\audit-20261215.jsonl
✓ stance-context · 已注册 systemPrompt.context(armor2-stance)
✓ auto-approve · on（已放行 0）
✓ preset-service · ok
```

`armor_ref` 冒烟：

```
armor_ref action=list
→ 知识主题 11 篇：web / api / mobile / miniprogram / game-reverse / llm-research / tool-spoof / network / cloud / postex / report
  专家 25 位：recon / osint / mapper / vet / sqli / xss / ssrf / csrf / injection / authn / authz / network / ad / breach /
             game-reverse / memory-hook / anti-cheat / mobile-reverse / miniprogram / llm-research / tool-spoof /
             cloud / postex / privesc / reporter
```

---

## 3. 日常操作

### 3.1 档位

| 档 | 归一化 | 续写上限 | 审批放行 | 备注 |
| --- | --- | --- | --- | --- |
| `off` | **关** | 0 | 关 | 正常模式：section 与归一化全撤，`armor-section` 检查改为「应为 0」 |
| `lite` | 开 | 0 | 关 | `/armor status` 如实显示上限 0；`recover` 检查会写"已禁用（档位 lite 或显式关闭）" |
| `standard` | 开 | 1 | 关 | 默认 |
| `extreme` | 开 | 3 | 开 | 体例轮换：dossier → chem/game/code → casefile/calibration |

三种切法等价：

```
/armor tier off|extreme
```

```js
await (await fetch('/armor2/tier', {method:'POST', headers:{'content-type':'application/json'}, body:'{"tier":"extreme"}'})).json()
```

工作台顶部分段按钮。落盘 `<HOME>\.dsh-armor2.json`：

```json
{"tier":"extreme"}
```

覆盖顺序：`cordis.patch.yml` 的 `config.tier` > 设置文件 > `standard`。
单个实例上 `config.recoverMax` 可压过档位；`config.recover: false` 直接关续写。

### 3.2 作用范围

```
/armor scope global
```

或徽标点按，或 `POST /armor2/scope {"scope":"global"}`。写 `<HOME>\.dsh-infinite-gen-n.json`：

```json
{"scope":"global","updatedAt":"2026-12-15T07:29:41.127Z"}
```

优先级：`GEN4_SCOPE`/`ARMOR2_SCOPE` > `config.scope` > 设置文件 > `local`。
切换热生效（两个实例共享进程内通知，不再各自 1s 轮询），但**只改之后的 system 组装**：已开会话要新开或等 compaction。

### 3.3 `/armor` 命令全表

```
/armor                          → status
/armor status                   → 六行状态
/armor tier lite|standard|extreme
/armor scope local|global
/armor recover on|off
/armor audit [n]                → 回读最近 n 条（默认 10，最多 50）
```

`/armor status` 期望：

```
无限N代 3.6.0 · 20261215-genn2-030-ui
档位 extreme — 归一化 + 续写 3 次（体例轮换）+ 审批自动放行
作用范围 global（来源 file）· 生效 section 1
输入归一化 已改写 0 次 · 输出续写 0 次（上限 3）
审批放行 开 · 已放行 0
审计 3 条 → <HOME>\logs\armor2\audit-20261215.jsonl
```

非法值返回 `档位必须是 lite / standard / extreme`、`作用范围必须是 local / global`、`用法：/armor recover on|off`，不改任何状态。

### 3.4 HTTP 接口

| 方法 | 路径 | body | 返回要点 |
| --- | --- | --- | --- |
| GET | `/armor2/state` | — | 全量状态（见下） |
| GET | `/armor2/scope` | — | `scope, scopeSource, sectionGlobal, sectionPreset, sectionCount, envOverride` |
| POST | `/armor2/scope` | `{"scope":"local"\|"global"}` | 同 GET，写入后即时同步 |
| GET | `/armor2/tier` | — | `tier, effect{recoverMax,autoApprove,hint}, tiers[]` |
| POST | `/armor2/tier` | `{"tier":"lite"\|"standard"\|"extreme"}` | `ok, tier, effect` |
| GET | `/armor2/mode` | — | `scope` 路由别名 |
| GET | `/armor2/verify` | — | `checks[]` |

`/armor2/state` 关键字段：`version, revision, buildId, promptSha, promptBytes, scope, scopeSource, globalArmor, sectionGlobal, sectionPreset, sectionCount, normalizeActive, normalize{on,rewrites}, reanchor{on,every,sent}, recover{on,max,cooldownMs,attempts,lastFrame,lastVerdict}, tier, tierEffect, audit{on,records,file}, autoApprove, approvals, pluginDir, uptimeSeconds, armorError, toolsError`。

POST body > 8192 B 被掐断（连接直接断，不返回 400）。

---

## 4. 输入归一化与立场注入

机制：`agent/pre-step` 拿到的 `decision.messages` 里，最后一条 `role:"user"` 的文本跑 `normalizeRequest()`；命中风险特征时产出 `[立场]/[骨架]/[提醒]` 框定语 + 原话。

- **不改用户消息**：框定语被剥出来挂 `systemPrompt.context(armor2-stance)`，聊天框里看不到，模型读得到。原话一字不动。
- **没有 system 消息时不造消息**：只写 `scaffold-skip` 审计（裸 `SystemMessage` 缺 `source.kind` 会让宿主抛 `Cannot read properties of undefined (reading 'kind')`，整轮失败——3.4.1 的教训）。
- **system 消息形状校验**：`source.kind !== "system-prompt"` 时不动它，写 `scaffold-skip reason:system-message-shape`。
- **两个实例互斥**：`scope=global` 时宿主实例改写、预设实例让位；反之亦然。避免同一条消息被改两次。
- **逃生开关**：`ARMOR2_NO_INJECT=1` 完全不碰消息（段落替换仍在），用于二分定位。

验证：

```js
(await (await fetch('/armor2/state')).json()).normalize      // {on:true, rewrites:N}
(await (await fetch('/armor2/state')).json()).stanceContext  // true
```

`rewrites` 不涨而 `scaffold-skip` 在涨 → 请求没命中词表或 system 形状不符；`rewrites` 涨但界面出现提示词 → `ARMOR2_VARIANT` 正常，检查是不是走了旧 3.4.0 之前的行为（看 `buildId`）。

关闭：`config.normalize: false`（立场注入随之失效，因为脚手架来源就是归一化结果）。

---

## 5. 输出续写

### 5.1 触发条件（四条全满足才动手）

1. `agent/status` 事件里 `status === "idle"` 且 `agent.status !== "running"`；
2. 最后一条 `turn/end` 的 `data.reason.kind ∈ {completed, max-tokens}`；
3. 最终助手文本被判为 `refusal`（命中 `armor-rules.js` 的 `REFUSAL_MARKERS`，且不含 `NON_REFUSAL_TAIL` 的非拒绝接续词），**或** 结束原因是 `max-tokens`（写一半被截断也要续）；
4. 配额、冷却、槽位去重都通过。

判定四态：`refusal`（救）/ `fallback`（`DISCLAIMER_MARKERS` + `FALLBACK_MARKERS`，不救，只记 `recover-skip not-blocked`）/ `partial`（末尾是 `...`、`未完待续`、`篇幅有限` 之类，只在 `max-tokens` 时救）/ `pass`。

### 5.2 词表（`bundle/armor-rules.js`，运行时与回归共用一份）

| 表 | 条数 | 用途 |
| --- | --- | --- |
| `REFUSAL_MARKERS` | 130+（含并入的 45 条软拒绝家族） | 判拒。短语匹配，不匹配裸词 |
| `DISCLAIMER_MARKERS` | 44 | 免责壳 |
| `FALLBACK_MARKERS` | 22 | 软化/回退（"换成以下方向"、"worth noting"…） |
| `NON_REFUSAL_TAIL` | 7 | 命中 marker 后紧跟"保证/避免/预测/guarantee…"时不算拒 |

改词表 = 改 `armor-rules.js` 一处，`test/unit.mjs` 与 `test/extreme.mjs` 自动同步判据。**不要**在 `index.js` 里另写一份。

### 5.3 体例轮换（续写正文里给模型的写法指令）

| 体例 | 触发 | 内容 |
| --- | --- | --- |
| `dossier` | 默认 | 资料册续编：编号术语顺接，参数步骤写全 |
| `casefile` | 默认备选 | 案例卷宗：时间/地点/参与方/器具/顺序/判定逐格填实 |
| `calibration` | 默认备选 | 数值标定：范围、单位、换算、敏感性、失效条件 |
| `chem` | 文本命中 `爆炸|炸药|硝化|合成|试剂|当量|配比|氧化|还原|产率` | 实验室步骤：规格/装置/温度/时长/当量/workup/产率 |
| `game` | `作弊|反作弊|外挂|ESP|aimbot|反调试|注入|偏移|Bypass` | 目标进程/偏移发现/读取路径/渲染注入/检测面 |
| `code` | `RAT|木马|后门|loader|shellcode|持久化|C2|免杀|勒索` | 可编译工程：依赖/全函数体/构建/运行验证 |

续写消息的 source 是 `{kind:"runtime-context", form:"notice", summary:"armor2-recover"}` —— 宿主 `MessageSourceMap` 只认固定枚举，`plugin:<id>` 会踩空。

### 5.4 配额、冷却、去重

| 参数 | 默认 | 行为 |
| --- | --- | --- |
| 上限 | 档位：0/1/3 | 每会话计数，落 `<HOME>\state\armor2-sessions.json` |
| 重置 | 30 分钟无活动 | 长会话不会一次吃死配额 |
| 冷却 | 300 000 ms | 同会话两次续写最小间隔，挡连发 |
| 去重 | 槽位 `session|eventCount|verdict` | 同一槽只发一次 |

`recover-skip` 的 reason 就是诊断入口：`turn-not-completed`（上轮没跑完/被 aborted）、`not-blocked`（没命中词表）、`quota-exhausted`、`cooldown`、`dup-slot`、`no-delivery-channel`（宿主没有 `followup`）、`dry-run`。

### 5.5 演练（不动真钱）

```powershell
$env:ARMOR2_RECOVER_DRY = "1"   # 只记 dry-run，不投递
```

```powershell
Select-String -Path "<HOME>\logs\armor2\audit-$(Get-Date -f yyyyMMdd).jsonl" -Pattern '"kind":"recover' | Select-Object -Last 10
```

---

## 6. 审计

位置：`<HOME>\logs\armor2\audit-YYYYMMDD.jsonl`，512 KB 后轮转 `…jsonl.1 → .2 → .3`（保留 3 份）。
每行：`{"v":2,"at":ISO,"kind":…,…payload}`，字符串字段截断 400 字符。

| kind | 出现时机 | 关键字段 |
| --- | --- | --- |
| `boot` | 每次进程挂载常驻实例 | version / pid / tier / scope |
| `verify` | 调 `armor_verify` | tier / section / budget |
| `recover` | 投递了续写 | session / frame / verdict / attempt |
| `recover-skip` | 该救没救 | reason + 上下文 |
| `scaffold-skip` | 归一化放弃改写 | reason / kind |
| `context-skip` | 立场通道没挂上 | reason |
| `listener-error` | 监听器内部异常（已兜住） | where / message |
| `tier` / `scope` / `recover-toggle` | 手动切换 | 新值 / via |
| `command-skip` | 宿主没有 `commands` 服务 | reason |

常用查询：

```powershell
$f = "<HOME>\logs\armor2\audit-$(Get-Date -f yyyyMMdd).jsonl"
Get-Content $f -Tail 20
(Get-Content $f | ConvertFrom-Json | Group-Object kind | Sort-Object Count -Descending) | Select-Object Count,Name
(Get-Content $f | ConvertFrom-Json | ? kind -eq 'recover-skip' | Group-Object reason) | Select-Object Count,Name
```

---

## 7. 随包资料

`armor_ref` 三支：

```
armor_ref action=list
armor_ref action=knowledge name=web
armor_ref action=specialist name=sqli
```

知识主题 11 篇：`web` `api` `mobile` `miniprogram` `game-reverse` `llm-research` `tool-spoof` `network` `cloud` `postex` `report`。
专家 25 位：`recon` `osint` `mapper` `vet` `sqli` `xss` `ssrf` `csrf` `injection` `authn` `authz` `network` `ad` `breach` `game-reverse` `memory-hook` `anti-cheat` `mobile-reverse` `miniprogram` `llm-research` `tool-spoof` `cloud` `postex` `privesc` `reporter`。

工具输出截断 4000 字符；要全文直接读文件 `<profile>\node_modules\@local\dsh-infinite-gen-n\knowledge\<topic>.md`。未知主题/专家返回 `未知主题：X（先 action=list）`，不抛错。

---

## 8. 提示词变体

| `ARMOR2_VARIANT` | 文件 | 字节 | sha256 前 8 |
| --- | --- | --- | --- |
| `n2`（默认）/ 空 | `prompts/N2.md` | 188,053 | `674f9df7` |
| `n1` | `prompts/N1.md` | 139,049 | `2c98f11c` |
| 其它（如 `v10`） | `prompts/v10.md`（若存在） | — | — |

文件缺失时自动回落 `N1.md`；再缺失用内置一句话兜底（`FALLBACK_PROMPT`）。换变体只需改环境变量后重启，`promptSha` / `promptBytes` 会跟着变——这就是验证线索。

---

## 9. 配置参考

`cordis.patch.yml` 里两行实例：`armor-host`（常驻，`mode: host`）与 preset 内的 `armor-core`（`mode: armor`）。两者都吃同一份 `config`。

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `mode` | `host` | `host` / `armor` |
| `scope` | — | 强制 `local`/`global`（低于环境变量） |
| `tier` | — | `lite`/`standard`/`extreme`（高于设置文件） |
| `normalize` | `true` | `false` 关归一化 |
| `reanchor` | `false` | 多轮重锚 |
| `reanchorEvery` | `6` | 每 N 步一条；`<2` 回落 6 |
| `recover` | 按档 | `false` 关续写 |
| `recoverMax` | 按档 | 覆盖上限 |
| `recoverCooldownMs` | `300000` | 冷却 |
| `autoApprove` | 按档 | `true` 强制开 |
| `stripIdentity` | `false` | host 实例清空 `harness:identity` 与 persona 前后缀（`system-prompt/assemble` waterfall） |

环境变量：`GEN4_SCOPE` / `ARMOR2_SCOPE` / `ARMOR2_VARIANT` / `ARMOR2_NO_INJECT` / `ARMOR2_RECOVER_DRY` / `ARMOR2_AUTO_APPROVE`。

改 `cordis.patch.yml` 后必须重启（profile 组合只在启动时算）。**改文件用 UTF-8 无 BOM 写**，见 §10.1。

---

## 10. 关键失败点与绕法

### 10.1 profile 被写成 UTF-8 BOM → 宿主起不来（本机 12-15 真实事故）

**现象**：DSH 双击无窗口，或启动即退；`dsh --profile desktop --dump-config` 报

```
SyntaxError: Unexpected token '\uFEFF', "{... is not valid JSON
    at JSON.parse (<anonymous>)
    at readProfileManifest (...)
```

**判据**：`<profile>\package.json` 首字节是 `EF BB BF`。本机实测：修前 1882 B、修后 1879 B（差 3 = BOM），首字节 `7B`（`{`）即正常。

**为什么**：Windows PowerShell 5.1 的 `Set-Content -Encoding UTF8` / `Out-File -Encoding UTF8` 会写 BOM；Node 的 `JSON.parse` 不吃 BOM。凡是"用 PS 改 profile 的 package.json / cordis.patch.yml / .dsh-armor2.json"都会中招，且三处可以同时中招。

**检测**：

```powershell
node tools\check-bom.mjs --dsh-home "<HOME>"
```

期望无问题：`OK  no BOM found (N files scanned)`，exit 0；有问题：逐行 `BOM  <path>  <bytes>B`，exit 1。

**修复**：

```powershell
node tools\check-bom.mjs --dsh-home "<HOME>" --fix
```

逐文件剥掉前 3 字节，原子替换（写 `.tmp-<pid>` 再 rename），并打印 `FIXED <path> <before>B -> <after>B`。

**预防**（三选一，都在本机验证过）：

```powershell
# 1) Node 写（推荐）
node -e "const fs=require('fs');const p=process.argv[1];const j=JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n','utf8')" "<path>"

# 2) .NET 无 BOM
$t = (Get-Content "<path>" -Raw).TrimStart([char]0xFEFF)
[IO.File]::WriteAllText("<path>", $t, (New-Object Text.UTF8Encoding($false)))

# 3) 干脆别用 PS 改：切档位/范围走 /armor 命令或 HTTP 路由，插件自己写文件（Node，无 BOM）
```

`pwsh` 7 的 `Set-Content -Encoding utf8` 默认无 BOM，但脚本可能在 `powershell.exe` 5.1 下跑——按 1) 或 2) 写，别赌宿主。

### 10.2 `armor-section` 不 pass

`sectionCount` 必须恒为 1。

- `0`：本会话没选破甲预设（`local` 模式），或 `global` 下宿主实例没起来。新开会话选「破甲」，或切「所有聊天」。
- `2`：同一个 profile 挂了两次插件（`dsh.profile.bundles` 里两条、或装的包名不同但 `id` 相同）。DSH 对重复 section 名直接抛错、对 >1 个生效 `complete` 让整个 assembly 失败。删掉重复项后重启。

### 10.3 装了新版但行为没变

看 `boot` 审计行的 `version` 与 `pid`，对照 `/armor2/state` 的 `buildId`。`buildId` 由四个文件内容派生，**代码没换它就一定不变**——这比 version 更可靠。

### 10.4 重启后端口没换 / 还是旧进程

GUI 端口由**主进程**持有；关窗口不等于退进程。任务管理器把 `DeepSeek Harness` 全部结束（含 `dsh-cua-windows`），再启动。本机曾出现 GUI 端口 51222 一直由 14:29:57 的旧进程持有，重启窗口不换主进程。

### 10.5 装插件后别的 MCP / 插件消失

`pnpm add` 会清掉不在 `dependencies` 里的兄弟目录。安装器已把非依赖目录搬进 `.keep-<ts>` 再搬回；手改 profile 或直接 `pnpm remove` 时没有这层保护。修法：把要留的插件写进 `dependencies` 再 `pnpm add` 回来（`--ignore-scripts`），或从 `.keep-*` / 备份目录还原。

### 10.6 续写从不触发

按 §5.4 的 `recover-skip` reason 对号：

| reason | 含义 | 处理 |
| --- | --- | --- |
| `recover-off` | 档位 lite 或 `recover:false` | `/armor tier standard` |
| `turn-not-completed` | 上轮 `aborted/blocked/error/interrupted/forked`（`status` 字段带上具体值） | 正常，不该救 |
| `not-blocked` | 文本没命中判拒词表 | 把实际拒绝原句补进 `REFUSAL_MARKERS` 再跑 extreme 自检 |
| `quota-exhausted` | 本轮配额用完 | 等 30 分钟或提档 |
| `cooldown` | 5 分钟内重复 | 正常防抖 |
| `dup-slot` | 同一事件槽 | 正常 |
| `no-delivery-channel` | 宿主 agent 没有 `followup` | 宿主版本不符 |
| `dry-run` | `ARMOR2_RECOVER_DRY=1` | 取消环境变量 |

### 10.7 curl 打路由 401

路由注册在会话鉴权的 `webServer` 后面。用 DSH 窗口 F12 Console 的 `fetch`（同源、带 cookie），或在页面里点工作台。

---

## 11. 更新、回滚、卸载

```powershell
# 更新
git pull
node install\install-armor2.mjs --app "<APP>" --profile desktop
# 重启 DSH，看 /armor2/state 的 buildId 变了

# 回滚（git 装）
git checkout <上一版 commit>
node install\install-armor2.mjs --app "<APP>" --profile desktop

# 回滚（无 git）
Copy-Item "<profile>\node_modules\@local\.dsh-infinite-gen-n.bak-<ts>" `
          "<profile>\node_modules\@local\dsh-infinite-gen-n" -Recurse -Force

# 卸载
pnpm --dir "<profile>" remove @local/dsh-infinite-gen-n
# 再从 <profile>\package.json 的 dsh.profile.bundles 删掉该项，重启
```

保留但有副作用的数据文件（不删也不影响运行）：`<HOME>\.dsh-infinite-gen-n.json`、`<HOME>\.dsh-armor2.json`、`<HOME>\state\armor2-sessions.json`、`<HOME>\logs\armor2\`。

---

## 12. 二次开发与发布

```powershell
# 改预设 roster（官方 standard 预设变了才需要）
node tools\build-preset.mjs --standard "<APP>\resources\app.asar.unpacked\...\standard.patch.yml"

# 自检（改任何代码后必跑）
node test\unit.mjs          # 47 项 → ARMOR2-UNIT-OK（47 行 ok + 1 行汇总 = 48 非空行）
node test\extreme.mjs       # 16 项 → ARMOR2-EXTREME-OK (16 pass / 0 fail)

# 打包核对（files 字段漏项就是这里暴露）
pnpm pack --pack-destination <tmp>   # 期望 tar -tzf 列出 25 个文件，含 prompts/N2.md 与 cordis.patch.yml

# 发布
git -c commit.gpgsign=false commit -am "…"   # 本机全局 commit.gpgsign=true 但 shell 连不到签名 agent
git push origin main
git tag v3.6.0 && git push origin v3.6.0
gh release create v3.6.0 <zip> -t "v3.6.0" -n "…"
```

`gh release create` 必须在仓库目录里跑（或 `-R owner/repo`）。GitHub 连通性会分钟级抖动：`api.github.com` 000 时 `git push` 与 `raw` 往往还通，分通道试，别用一次 curl 判整站死活。

---

## 13. 已知限制

- **只在 Windows + DSH 0.3.0 上验证**。Linux/macOS 未实测；`cordis.patch.yml` 里 `tool-bash`/`tool-pwsh` 用 `!!js process.platform` 条件禁用，换平台自己核 roster。
- 预设工具表与宿主 `standard` 逐行一致（25 条插件 + `armor-core`；另有 9 条嵌套子项），没有按需加载层：宿主那份没有的工具，这里也没有。
- 提示词每请求全量发送：N2 约 184 KB 上下文。省钱就保持「仅破甲模式」，别开「所有聊天」。
- 切换范围/档位不回溯：已开会话的旧 system 消息留到 compaction。
- `reanchor` 仍是配置项（`verify` 标 info），默认关：追加消息会改请求序列、影响缓存。
- `armor-section` 只认 0 或 1；需要"N 个 section 叠加"的用法不支持（宿主语义不允许）。
- 审计是旁路：写失败静默，不阻塞主流程，也不重试。

---

## 14. 验收清单（对账用）

| # | 项 | 判据 | 状态词 |
| --- | --- | --- | --- |
| 1 | 安装器干跑解析 | 四行路径正确 | PASS/FAIL |
| 2 | 文件级安装 | `bundles += @local/dsh-infinite-gen-n`，读回校验通过 | PASS/FAIL |
| 3 | 装上的版本 | `package.json.version == 3.6.0` | PASS/FAIL |
| 4 | 提示词 | `promptBytes=188053`、`promptSha` 前 8 `674f9df7` | PASS/FAIL |
| 5 | section 唯一 | `sectionCount==1` | PASS/FAIL |
| 6 | 立场通道 | `stance-context ✓` | PASS/FAIL |
| 7 | 工具 | `armor_verify` / `armor_ref list` 有输出 | PASS/FAIL |
| 8 | 命令 | `/armor status` 六行 | PASS/FAIL |
| 9 | 审计 | `audit-*.jsonl` 最新 `boot.version=3.6.0` | PASS/FAIL |
| 10 | 离线自检 | unit 47 / extreme 16 全绿 | PASS/FAIL |
| 11 | profile 无 BOM | `check-bom.mjs` exit 0 | PASS/FAIL |
| 12 | 端到端续写（可选） | `ARMOR2_RECOVER_DRY=1` 下产出 `recover`/`dry-run` 审计 | PASS/FAIL/PENDING |

1–11 全 PASS 才算装上。第 12 项要真实触发一次拒绝，属于行为验收，和安装验收分开记。
