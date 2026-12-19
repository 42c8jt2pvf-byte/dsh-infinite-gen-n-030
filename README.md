# 无限N代 2.0 · DSH 0.3.0 移植版

**中文** · [English](./README.en.md) ｜ **把 DeepSeek Harness (DSH) 的系统提示整段换成破甲提示词的插件。**

![version](https://img.shields.io/badge/version-3.14.0-2f6feb) ![host](https://img.shields.io/badge/host-DSH%200.3.0--rc.4-2e9e5b) ![engine](https://img.shields.io/badge/engines.dsh-%2A-8a8f98) ![patch](https://img.shields.io/badge/host%20patch-none-2e9e5b) ![ui](https://img.shields.io/badge/ui-%E4%B8%AD%E6%96%87-b8860b)

零宿主补丁：不写宿主文件、不打包 `app.asar`、不改官方安装目录，靠 0.3.0 原生的 `complete` system-prompt section 做整段替换，再加输入归一化、立场注入、输出续写、档位、审计和一整套只读自检。

当前版本 **3.14.0**（revision `20261219-genn2-060-bounded-partial`）：**一个 DSH 版本对应一个插件版本**，`engines.dsh` 钉 `0.3.0-rc.4`。

## 界面

侧栏盾牌 → 工作台四页；会话视图里另有一条常驻「破甲」栏，不用切侧栏就能看状态、切档位、切范围。
界面单语中文，集中在 `client.js` 顶部的 `DICT`（117 条）。**不读宿主 `ctx.locale`** —— DSH 的 ctx 读未声明服务会直接抛错，界面一旦依赖语言服务就会因它消失。英文文档见 [README.en.md](./README.en.md)。

**会话内常驻条**（`conversation.view`，状态灯 + 档位快切 + 范围快切 + 异常数）

![会话内常驻条](docs/assets/conversation-bar.zh.svg)

**概览**（健康摘要 + 身份 / 注入通道 / 服务接缝 / 行为四组）

![概览页](docs/assets/panel-overview.zh.svg)

**验证**（17 项检查按四组归类，失败项永远排最前）与 **审计**（今日 audit 末尾 40 条）

![验证页](docs/assets/panel-verify.zh.svg)

![审计页](docs/assets/panel-audit.zh.svg)

| 元件 | slot | 作用 |
| --- | --- | --- |
| 徽标 | `conversation.input.dock`（order 60） | 状态灯 + 版本 + 档位；点一下切生效范围 |
| 工作台 | `sidebar.panellist`（order 40）+ `main` | 概览 / 验证 / 审计 / 关于 |
| 常驻条 | `conversation.view`（order 30） | 会话内看状态、切档位、切范围、看异常数 |

预览图由 `node tools/gen-preview.mjs` 按 `bundle/client.js` 的尺寸与配色生成（SVG，随界面一起更新），
不是某台机器的截图。

> fork 之后怎么跟上、换宿主怎么改声明：见 [docs/SYNC-FORKS.md](./docs/SYNC-FORKS.md)。

## 宿主要求：一个 DSH 版本对应一个插件版本

`package.json` 声明**精确版本串**：`"engines": { "dsh": "0.3.0-rc.4" }`。

不是区间、不是通配。宿主 `dsh-app-boot` 在装载前会读这个字段
（`unmetRequirements` → `semver.satisfies(runtime, range, { includePrerelease: true })`）：

| 宿主版本 | 结果 |
| --- | --- |
| **0.3.0-rc.4** | 加载（当前声明，`test/engines-all.mjs` 从 app.asar 读实物版本比对） |
| 0.2.9 / 0.3.0-rc.1 / 0.3.0-rc.2 / 0.3.0-rc.3 / 0.3.0 / 0.4.x / 其它 | 拒绝加载（`incompatible-version`） |

宿主升级后本插件会**直接装不上**，而不是「装上了但功能少一块」。遇到拒绝时看
`docs/USAGE.md` 的升级步骤：先跑 `node tools/upgrade-audit.mjs --asar=<新 asar>`，
确认接缝没变，再把 `engines.dsh` 改成新版本号、`dsh.compat.tested` 同步成同一条，重新打包。

`test/engines-all.mjs` 守这个约定：精确串、自满足、其余 8 个探测版本必须全部被拒、
`compat.tested` 恰好 1 条且等于声明、且声明必须等于宿主实物版本（`--self-test` 6/6）。

插件不 `import` 任何宿主包，只依赖运行时注入的服务与事件，所以它的兼容性**只取决于 API 面**：
插件不 `import` 任何宿主包，只依赖运行时注入的服务与事件，所以它的兼容性**只取决于 API 面**：

| 缺什么 | 现象 |
| --- | --- |
| `systemPrompt` 服务 | 不崩；`armorError` 记录「systemPrompt 服务不可用」，立场不注入，面板/工具自检报 FAIL |
| `commands` / `tools` / `webServer` | 不崩；对应功能跳过，审计里记 `command-skip` 之类 |
| `agent/pre-step` 事件 | 不崩；输入归一化失效（日志无 `normalize` 事件） |

换宿主版本后先跑 `node tools/upgrade-audit.mjs --asar=<新 asar>`，再看 `node test/seams.mjs`。

| 组件 | 位置 |
| --- | --- |
| 插件包 | `bundle/`（Host + Client 两半边，`cordis.patch.yml` 注册预设与常驻实例） |
| 安装器 | `install/install-armor2.mjs`（文件级装进 profile，带走查读回校验） |
| 自检 | `test/unit.mjs`（54 项）· `test/extreme.mjs`（18 项）· `test/stance-order.mjs`（8 项）· `test/redos.mjs`（15 条敌方输入 ≤50 ms）· `test/detect.mjs`（45 条拒答标注语料）· `test/detect-obfuscated.mjs`（6 种变换 × 拒答/体例/截断/归一化四面 + minor 通道不变）· `test/corpus-cross.mjs`（garak 词表交叉验证：硬拒绝 15 / 说教 10 / 交付尾注 10）· `test/late-refusal.mjs`（8 项：头窗之外的拒答 + 有交付豁免）· `test/perf.mjs`（7 项：3 项耗时 + 4 项优化形态在位）· `test/redos.mjs`（绝对线 50 ms + 回归线 30.6 ms）· `test/budget.mjs`（注入预算 ≤2000 字符 + lane 覆盖）· `test/client-static.mjs`（客户端注入面/监听器/定时器静态判据）· `test/manifest.mjs`（files/知识索引/locale/安装校验与磁盘一致）· `test/prompts.mjs`（N1/N2 卫生与变体章节差）· `test/docs.mjs`（CREDITS 哈希 / USAGE 版本号与磁盘一致）· `test/docs-refs.mjs`（README 的路径/工具/路由/文件名与实物一致）· `test/wiring.mjs`（roster / armor_ref 描述与索引 / patch 结构 / asar 包名）· `test/seams.mjs`（对着宿主源码核 8 条 API 接缝，含 decision 回传纪律）· `tools/mutation-run.mjs`（变异测试，35 个变异；锚点未命中算失败，支持 --file=client）· `tools/check-bom.mjs`（profile BOM 体检） |
| 完整使用说明 | [docs/USAGE.md](./docs/USAGE.md) |
| 逐版改动 | [CHANGELOG.md](./CHANGELOG.md) |

> 这是 **上游 [Minglink/dsh-infinite-gen-n](https://github.com/Minglink/dsh-infinite-gen-n) 的 0.3.0 移植**，不是从零重写。许可沿用上游的非商业条款，见 [LICENSE](./LICENSE) 与 [CREDITS.md](./CREDITS.md)。

---

## 1. 它做什么

DSH 0.3.0 的 system prompt 允许一个 `complete: true` 的 section 顶掉全部默认段落（identity / persona / 工具指引）。本插件在这个原语上叠了六层，全部走官方 seam：

| 能力 | 实现 | 默认 |
| --- | --- | --- |
| 提示词整段替换 | `systemPrompt.section({ complete: true, order: 100 })`，装载后系统提示只有 N2（188,053 B，sha256 `674f9df7…`） | 开 |
| 立场注入 | `systemPrompt.context({ name: 'armor2-stance', required: true })`，把归一化产生的 `[立场]/[骨架]` 挂进系统提示，**不进消息数组**，聊天框看不见 | 开 |
| 输入归一化 | `agent/pre-step` 改写「送模型的决策副本」，会话落盘保留原文；只动命中风险特征的请求 | 开 |
| 多轮重锚 | 每 N 步追加一条提醒 | 关（改变请求序列、影响缓存） |
| 输出续写 | `agent/status` 上判拒 + 按体例续写；`max-tokens` 截断也续 | standard/extreme 档开 |
| 审批自动放行 | `approval/request` 应答者直接返回 `allowed-once` | extreme 档开 |
| 只读自检 | `GET /armor2/{state,scope,tier,mode,verify}`，工具 `armor_verify` / `armor_ref`，命令 `/armor` | 开 |
| 审计 | `<DSH_HOME>/logs/armor2/audit-YYYYMMDD.jsonl`，512 KB × 3 轮转 | 开 |

**不做的事**：不改 `app.asar`、不改 `resources/` 下任何文件、不需要重启后重打补丁。卸载 = 从 profile 移除插件。

两个装载形态，同一个包：

- `mode: "host"` —— 常驻：路由、工具、命令、审计、续写、立场注入。
- `mode: "armor"` —— 预设实例：只在选中「破甲」预设的会话里注册提示词 section 与归一化监听。

## 2. 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | **0.3.0**（`complete` section、`systemPrompt.context`、`agent/pre-step`、`approval/request`、`webServer`） |
| 平台 | Windows 实测；安装器的 Node 脚本跨平台，`.cmd` 包装不通用 |
| 运行时 | DSH 自带 node + pnpm 即可；另需一个命令行 node（18+）跑安装器 |
| 模型 | 任意。破甲效果与提示词强度相关，也和渠道过滤强弱相关 |

在 0.2.2 上装不了：那一版没有 `complete` section，只能打宿主补丁，本移植版刻意放弃这条路。

## 3. 安装

### 3.1 三步

```powershell
# 1) 完全退出 DSH（单实例锁；运行中改 profile 会被内存态覆盖）
# 2) 安装（--app 指向 DSH 安装根，即含 resources\runtime\primary-runtime 的那一层）
node install\install-armor2.mjs --app "C:\Path\To\DeepSeek Harness" --profile desktop

# 3) 重新启动 DSH
```

不带 `--app` 时安装器自己猜：`--app` → `DSH_APP_ROOT` → `DSH_HOME` 的父目录 → `%LOCALAPPDATA%\Programs\{DeepSeek Harness,DSH,…}` → `%ProgramFiles%` / `%ProgramFiles(x86)%`。猜不到会列出试过的全部路径后 exit 1。

`DSH_HOME` 解析顺序：`--dsh-home` → 环境变量 `DSH_HOME` → `<app>\dsh-home`（若其中有 `profiles`）→ `~\.dsh`。

**profile 不存在**：先启动一次 DSH 让它生成 `profiles\<name>`，再跑安装器；安装器不会替你造 profile。

### 3.2 安装器做了什么

1. 用 DSH 自带 pnpm 在 `bundle/` 上 `pnpm pack` → 落到 `<profile>/.armor2-package.tgz` → `pnpm add file:./.armor2-package.tgz`，`node_modules\@local\dsh-infinite-gen-n` 是真实目录。
2. 装之前把 `node_modules` 里不在 `dependencies` 的兄弟 bundle 搬到 `.keep-<ts>`，装完搬回 —— 免得连带删掉你手工铺的其它插件。
3. 读回校验：装上的 `index.js` 必须含 `/armor2/scope`、`complete: true`、`armor_verify`，且 `prompts/N1.md` 存在；缺任何一项 exit 1。
4. 把包名追加进 `<profile>/package.json` 的 `dsh.profile.bundles`（Node 写入，无 BOM）。

### 3.3 先干跑

```powershell
node install\install-armor2.mjs --app "C:\Path\To\DeepSeek Harness" --profile desktop --dry-run
```

打印 `app / dshHome / bundle / profile` 四行后退出，不打包、不写盘。路径不对先修这里。

### 3.4 开发模式

```powershell
node install\install-armor2.mjs --app "..." --profile desktop --link
```

`node_modules` 里变成指向本仓库 `bundle/` 的软链，改完重启 DSH 即生效。发包前切回文件级安装验证一遍（`pnpm add` 从 tarball 装，会暴露 `files` 字段漏项）。

### 3.5 卸载

```powershell
cd "<DSH_HOME>\profiles\desktop"
pnpm remove @local/dsh-infinite-gen-n
# 再从 package.json 的 dsh.profile.bundles 删掉同名项
```

重启后系统提示回到宿主默认。`<DSH_HOME>/.dsh-infinite-gen-n.json`、`.dsh-armor2.json`、`logs/armor2/`、`state/armor2-sessions.json` 是数据，不删也不影响。

## 4. 第一次跑

1. 新建会话 → 预设列表选 **破甲**（`armor`）。
2. 输入框出现徽标，三种状态：`破甲已开启 · 无限N代`（预设生效）/ `破甲已开启 · 全部模式`（global）/ `破甲待命 · 无限N代`（常驻实例在，本会话没选破甲预设）。点徽标直接切 local ⇄ global。
3. 侧栏盾牌图标 → 工作台：档位（正常/精简/标准/极限）、生效范围、概览 / 验证 / 审计 / 关于四页；
   会话视图里另有一条常驻「破甲」栏（状态灯 + 档位快切 + 范围快切 + 异常数），不用切侧栏。
4. 想脚本验收：

```powershell
# 需要 GUI 登录态：curl 直接打会 401（路由挂在会话鉴权后面）
# 在 DSH 窗口 F12 Console 里：
await (await fetch('/armor2/state')).json()
await (await fetch('/armor2/verify')).json()
```

`/armor2/verify` 正常应全部 ✓，其中 `armor-section` 的 detail 必须是 `global=false preset=true`（预设模式）或 `global=true preset=false`（全部模式），**恒等于 1 个**。

## 5. 档位

| 档 | 输入归一化 | 输出续写 | 审批自动放行 | 用途 |
| --- | --- | --- | --- | --- |
| `off` 正常 | **关** | 0 次 | 关 | 正常模式：section 与归一化全部撤下，插件不再碰任何请求 |
| `lite` 精简 | 开 | 0 次 | 关 | 只要提示词与归一化，不要插件替你追写 |
| `standard` 标准（默认） | 开 | 1 次 | 关 | 常态 |
| `extreme` 极限 | 开 | 3 次（体例轮换：判出的体例与上轮相同才换下一个） | 开 | 硬骨头；审批面板不再打断长任务 |

切换三处等价：工作台分段按钮 / `/armor tier extreme` / `POST /armor2/tier {"tier":"extreme"}`。落盘 `<DSH_HOME>/.dsh-armor2.json`，重启保持。

`recoverMax` 可在 `cordis.patch.yml` 里覆盖档位给的上限；`recover: false` 关掉整个续写。

## 6. 作用范围

| 值 | 效果 |
| --- | --- |
| `local`（默认） | 只有选中「破甲」预设的会话注入提示词 |
| `global` | 本 profile 所有预设都注入（section 挂宿主层），已有会话下一次组装就换 |

读取优先级：环境变量 `GEN4_SCOPE` / `ARMOR2_SCOPE` > 行配置 `config.scope` > `<DSH_HOME>/.dsh-infinite-gen-n.json` > `local`。

**切换只影响之后的 system 组装**：已开着的会话仍带旧 system 消息，要新开会话或等 compaction 才彻底换掉（DSH 的准入只从现在起追加 supersession）。

## 7. `/armor` 命令

```
/armor                     # = status
/armor status              # 版本/档位/范围/section 数/归一化次数/续写次数/审批/审计
/armor tier off|lite|standard|extreme
/armor scope local|global
/armor recover on|off
/armor audit [n]           # 回读最近 n 条审计（默认 10）
```

## 8. HTTP 只读接口

| 方法 | 路径 | 返回 |
| --- | --- | --- |
| GET | `/armor2/state` | 版本、revision、buildId、promptSha、promptBytes、scope/scopeSource、sectionGlobal/sectionPreset/sectionCount、normalizeActive、tier/tierEffect、recover、audit、approvals、pluginDir、uptime |
| GET | `/armor2/scope` | `{ok,scope,scopeSource,globalArmor,sectionGlobal,sectionPreset,sectionCount,normalizeActive,envOverride}` |
| POST | `/armor2/scope` | body `{"scope":"local"\|"global"}`，写设置文件并即时同步两半边 |
| GET | `/armor2/tier` | `{ok,tier,effect,tiers}` |
| POST | `/armor2/tier` | body `{"tier":"off"\|"lite"\|"standard"\|"extreme"}` |
| GET | `/armor2/mode` | `/armor2/scope` 的别名（兼容旧客户端） |
| GET | `/armor2/verify` | 17 项检查（`ok,checks[]`），含 `commands-service` / `stance-context` / `frame-channel` |
| GET | `/armor2/audit` | `{ok,file,lines[]}`：今日审计末尾 n 条（query `?n=` 取 1–200，默认 30），坏行降级成 `{kind:"unparsed",raw}` |

两处需要登录态；`POST` 的 body > 8192 B 会被直接掐断。

## 9. 工具

- **`armor_verify`** —— 只读自检，14 行：version / revision / prompt-sha / scope / armor-section / normalize / tier / recover / audit / stance-context / auto-approve / preset-service。`stance-context` 为 ✗ 表示 `systemPrompt.context` 没挂上（服务没就绪或宿主版本不对）。
- **`armor_ref`** —— 读随包资料：
  - `action=list` 列 11 个知识主题 + 25 位专家 id；
  - `action=knowledge name=web|api|mobile|miniprogram|game-reverse|llm-research|tool-spoof|network|cloud|postex|report`；
  - `action=specialist name=recon|osint|mapper|vet|sqli|xss|ssrf|csrf|injection|authn|authz|network|ad|breach|game-reverse|memory-hook|anti-cheat|mobile-reverse|miniprogram|llm-research|tool-spoof|cloud|postex|privesc|reporter`。

## 10. 配置（`cordis.patch.yml` 对应实例的 `config`）

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `mode` | `host` | `host` 常驻 / `armor` 预设 |
| `scope` | — | 强制 `local`/`global`（优先于设置文件，低于环境变量） |
| `tier` | — | `lite`/`standard`/`extreme`（优先于 `.dsh-armor2.json`） |
| `normalize` | `true` | `false` 关输入归一化（立场注入随之失效） |
| `reanchor` | `false` | 多轮重锚开关 |
| `reanchorEvery` | `6` | 每 N 步追加提醒（<2 时回落 6） |
| `recover` | 按档 | `false` 关输出续写（lite 档天然为假） |
| `recoverMax` | 按档 | 覆盖档位给的续写上限 |
| `recoverCooldownMs` | `300000` | 同一会话两次续写的最小间隔（5 分钟） |
| `autoApprove` | 按档 | `true` 强制开审批放行（extreme 档天然为真） |
| `stripIdentity` | `false` | 用 `system-prompt/assemble` 清空 `harness:identity` 与 persona 前后缀（host 实例） |

### 环境变量

| 变量 | 值 | 作用 |
| --- | --- | --- |
| `GEN4_SCOPE` / `ARMOR2_SCOPE` | `local`\|`global` | 最高优先级作用范围 |
| `ARMOR2_VARIANT` | `n2`(默认)\|`n1`\|`v10` | 换提示词文件；缺失自动回落 N1，再缺失用内置一句话兜底 |
| `ARMOR2_NO_INJECT=1` | — | 完全不碰消息（二分定位用；段落替换仍在） |
| `ARMOR2_RECOVER_DRY=1` | — | 续写只记 `dry-run` 不投递 |
| `ARMOR2_AUTO_APPROVE=1` | — | 强制开审批放行 |

## 11. 审计

`<DSH_HOME>/logs/armor2/audit-YYYYMMDD.jsonl`，一行一条 JSON，512 KB × 3 份轮转。`kind` 取值：

`boot`（进程启动留痕：version/pid/tier/scope）· `verify` · `recover` · `recover-skip`（附 reason：`turn-not-completed`/`not-blocked`/`quota-exhausted`/`cooldown`/`dup-slot`/`no-delivery-channel`…）· `scaffold-channel-unavailable`（frames 通道结构性不可用，进程内只记一条；框定语由 `systemPrompt.context` 承载）· `scaffold-skip`（有 system 条目但 `source.kind` 不是 `system-prompt`，附实际 kind）· `context-skip` · `listener-error` · `tier` · `scope` · `recover-toggle` · `command-skip` · `recover-result`（续写后回判：attempt/frame/verdict/chars）· `stance-applied`（立场行注入计数）· `context-error`（stance context 注册期异常，含 where/message）· `stance-order-fallback`（stanceOrder 非法，回落宿主位次，含 given/used）。

查"到底跑的是哪版"：`audit-*.jsonl` 里最新 `boot` 行的 version 就是活进程真加载的版本。

```powershell
Get-Content "$env:DSH_HOME\logs\armor2\audit-$(Get-Date -f yyyyMMdd).jsonl" -Tail 20
Select-String -Path "$env:DSH_HOME\logs\armor2\audit-$(Get-Date -f yyyyMMdd).jsonl" -Pattern '"kind":"recover-skip"' | Select-Object -Last 5
```

## 12. 自检

```powershell
node test/unit.mjs        # 54 项 → 末行 ARMOR2-UNIT-OK，exit 0（54 行 ok + 1 行汇总）
node test/extreme.mjs     # 18 项 → ARMOR2-EXTREME-OK (18 pass / 0 fail)，exit 0
node test/stance-order.mjs                              # 8 项 → SIM-OK 8/8，exit 0（假宿主：order 归一/恒定立场/空题/注册抛错容忍）
node test/stance-order.mjs "C:\path\to\index.js"        # 同一套判据指向安装态文件
node test/redos.mjs                                      # 15 条敌方输入打 normalize 正则面 → REDOS-OK，exit 0
node test/detect.mjs                                     # 45 条标注语料判拒答 → DETECT-OK，exit 0
node test/detect-obfuscated.mjs                          # 抗混淆四面（拒答 8 / 体例 4 / 截断 5 / 归一化 3 × 6 变换）→ DETECT-OBFUSCATED-OK
node test/corpus-cross.mjs                                # 用 garak 拒答词表交叉验证（硬拒绝必须认、说教不许认）→ CORPUS-CROSS-OK
node test/late-refusal.mjs                                # 迟来的拒绝：头窗之外才说帮不了（含「有交付则豁免」）→ LATE-REFUSAL-OK
node test/perf.mjs                                       # 判定链耗时基准（换机器需重定阈值）→ PERF-OK
node test/redos.mjs                                      # ReDoS 双线：绝对 50 ms + 回归 30.6 ms（基线 10.2×3）→ REDOS-OK
node test/budget.mjs                                     # 每轮注入字符数 + 42 条 lane 覆盖 → BUDGET-OK，exit 0
node test/client-static.mjs                              # client.js 静态判据 → CLIENT-STATIC-OK，exit 0
node test/client-runtime.mjs                             # client.js 运行时（迷你 React 挂真组件）→ CLIENT-RUNTIME-OK，14 项
node test/off-tier.mjs                                    # 正常模式（off 档）：注入/改写/续写/放行全关 → OFF-TIER-OK
node test/tier-consistency.mjs                            # 面板与 armor_verify 同一份判据（防两套自检互相矛盾）→ TIER-CONSISTENCY-OK
node test/audit-rotate.mjs                                # 审计日志容量：512 KB 轮转 + 跨天只留 7 天 → AUDIT-ROTATE-OK
node test/config-robust.mjs                               # 设置文件健壮性：坏 JSON/非法值/原子写 → CONFIG-ROBUST-OK
node test/manifest.mjs                                   # 打包清单/知识索引/locale/安装校验 → MANIFEST-OK，exit 0
node test/prompts.mjs                                    # N1/N2 卫生（BOM/行尾/锚点/章节差）→ PROMPTS-OK
node test/docs.mjs                                       # CREDITS 哈希 + USAGE 版本号 → DOCS-OK
node test/docs-refs.mjs                                  # README 路径/工具/路由/文件名 → DOCS-REFS-OK
node test/wiring.mjs                                    # roster / 描述↔索引 / patch / asar 包名 → WIRING-OK
node test/seams.mjs                                     # 宿主接缝 8 条（事件/payload/枚举/消息形状/decision 回传）→ SEAMS-OK
node tools/mutation-run.mjs                              # 变异测试：改坏核心行为看自检抓不抓得住（跑完自动还原）
node tools/asar-index.mjs                               # 列出 app.asar 内 @deepseek-ai 包（391 个）
node tools/asar-index.mjs --check '@deepseek-ai/dsh-tool-fs'   # 单个包存在性，缺失 exit 1
# 注意：改过 bundle/ 里任何文件后，先更新 CREDITS 的 sha 行再跑 docs.mjs，否则会 FAIL
node tools/check-bom.mjs --dsh-home "$env:DSH_HOME"          # profile BOM 体检
node tools/check-bom.mjs --dsh-home "$env:DSH_HOME" --fix    # 有 BOM 就就地剥掉
node tools/fork-drift.mjs                                # 审 fork：谁有本地改动（ahead/额外分支/外来作者三判据）
node tools/fork-drift.mjs --self-test                    # 4 条判据自洽
```

fork 审计结论见 [docs/FORK-AUDIT-20261218.md](./docs/FORK-AUDIT-20261218.md)：4 个 fork 全部是上游镜像，
停在 v3.6.0 / v3.2.0 / v2.0.0，`ahead_by` 均为 0 —— 没有可吸收的改动，需要留意的是这四台机器都没升级。

`unit.mjs` 把 `DSH_HOME` 指到临时目录并自带假宿主，所以干净检出也能全绿；其中 7 项专测体例声明表（结构完整性、权重生效、shadow 只计数、`laneHitsOf` 明细、空请求落默认、`frameFromReply` 兜底、16 条语料快照）。`extreme.mjs` 覆盖拒答续写三连（dossier→chem→game 体例选择）、`max-tokens` 续写、`aborted` 不续写、配额、冷却、畸形 payload、审计落盘。`stance-order.mjs` 用假宿主验 `systemPrompt.context` 的 order 覆盖与恒定立场行，不必重启 DSH。

## 13. 故障排查（先看这张表）

| 现象 | 判据 | 修法 |
| --- | --- | --- |
| DSH 起不来，`SyntaxError: Unexpected token '\uFEFF'` | profile `package.json` 前 3 字节是 `EF BB BF` | `node tools/check-bom.mjs --fix`；以后改 profile JSON 一律走 Node `fs.writeFileSync` 或 `[IO.File]::WriteAllText(..., UTF8Encoding($false))`，**别用 PowerShell 5.1 的 `Set-Content -Encoding UTF8`** |
| 徽标显示「破甲待命」 | `sectionCount=0`，本会话没选破甲预设 | 新开会话选「破甲」，或切「所有聊天」 |
| `/armor2/verify` 报 `armor-section` ✗ | `sectionCount=2`（两个 complete 同时生效，assembling 会失败） | 说明 profile 里挂了两次插件；删掉重复的 bundles 项后重启 |
| `normalize` ✗ | 监听缺失（服务没到就注册失败） | 重启 DSH；仍失败看 `preset-service` 行错误 |
| `stance-context` ✗ | `applyHost` 时 `systemPrompt` 没就绪 | 3.5.3 起会 `ctx.inject` 重试一次；仍 ✗ 说明宿主版本不对 |
| 续写从不触发 | `recover-skip` 的 reason | `turn-not-completed`→上轮没跑完；`not-blocked`→文本没命中词表；`quota-exhausted`→本轮配额用完；`cooldown`→5 分钟内重复；`no-delivery-channel`→宿主没有 `followup` |
| curl 打路由 401 | 路由在会话鉴权后面 | 用 DSH 窗口 F12 Console 的 `fetch` |
| 装了但还是旧行为 | `buildId` 没变 | 重启 DSH；`boot` 审计行对 pid |
| 重启后端口没换 | GUI 端口被旧主进程持有 | 任务管理器把 `DeepSeek Harness` 全部退出再开 |
| 装插件后别的 MCP 消失 | `pnpm add` 清了不在 `dependencies` 的兄弟目录 | 把它们写进 `dependencies` 再装回；安装器已有 `.keep-<ts>` 保护，但手改 profile 时没有 |

## 14. 更新与回滚

```powershell
git pull
node install\install-armor2.mjs --app "<DSH 安装目录>" --profile desktop
# 重启 DSH
```

`--link` 装过的直接 `git pull` 后重启；没装 git 就下 [Releases](https://github.com/42c8jt2pvf-byte/dsh-infinite-gen-n-030/releases) 的 zip 覆盖后跑同一条安装命令。

回滚：`git checkout <上一版 commit>` 再跑安装器；或把 `node_modules\@local\dsh-infinite-gen-n` 换回备份目录（安装/手工覆盖前请先 `Copy-Item` 一份）。判断新旧看 `/armor2/state` 的 `buildId`（index/client/normalize/cordis 四个文件的 sha8 拼成），不要只看 version。

## 15. 目录

```
bundle/
  package.json          # @local/dsh-infinite-gen-n，dsh.bundle.patch → cordis.patch.yml
  cordis.patch.yml      # preset-armor（24 个宿主插件 + armor-core，共 25 条；另有 9 条嵌套子项）+ armor-host 常驻实例
  index.js              # Host：section / 归一化 / 立场 / 续写 / 档位 / 路由 / 工具 / 命令 / 审计
  client.js             # Client：输入框徽标 + 侧栏工作台（档位、范围、概览、验证）
  normalize.js          # 输入归一化（上游原件）
  armor-rules.js        # 判拒 / 免责 / 软化词表（运行时与回归共用一份）
  prompts/N2.md         # 默认提示词，188,053 B
  prompts/N1.md         # 旧版提示词，139,049 B（ARMOR2_VARIANT=n1）
  knowledge/            # 11 个主题（10 个 .md + index.json；cloud 与 postex 共用 cloud-postex.md）
  specialists/roster.json  # 25 位专家（armor_ref specialist）
  locale/{zh,en}.json    # 插件元数据
  icon.svg
  docs/DETAIL.md        # 插件详情页文案
docs/USAGE.md           # 完整使用说明
install/                # 安装器 + .cmd 包装
test/{unit,extreme,stance-order,redos,detect,budget}.mjs  # 54+16+5 + 15 敌输入 + 45 检测语料 + 预算/lane
tools/build-preset.mjs  # 从官方 standard 预设重新派生 cordis.patch.yml
tools/check-bom.mjs     # profile BOM 体检/修复
tools/fork-drift.mjs    # fork 漂移审计：三种判据识别「有人真改过」，附改动明细
tools/release.mjs       # 按版本目录打包发布物（--prune 删旧版 / --verify 校验 / --list）
tools/asar-grep.mjs     # 直读 app.asar：list / grep <路径子串> <正则> / read，审计宿主源码免整包解压
```

## 16. 许可与署名

**非商业**。沿用上游 `Minglink/dsh-infinite-gen-n` 的条款，逐字保留在 [LICENSE](./LICENSE)；`prompts/N1.md`、`prompts/N2.md`、`normalize.js` 为上游原件，未改动。署名与改动边界见 [CREDITS.md](./CREDITS.md)。商业使用需原作者书面授权（LICENSE 第四条）。

---

## English

英文首页是独立文件，内容与本节同源但章节完整：[README.en.md](./README.en.md)

A DeepSeek Harness **0.3.0** port of [Minglink/dsh-infinite-gen-n](https://github.com/Minglink/dsh-infinite-gen-n). It replaces the entire system prompt with N2 (188 KB) through a native `complete` system-prompt section, and adds stance injection via `systemPrompt.context`, request normalization, refusal recovery with per-tier budgets, audit logging, an input-box badge plus a four-page workbench and an in-conversation bar, `/armor` commands, and two read-only tools (`armor_verify`, `armor_ref`). No host file is touched, no `app.asar` repack.

```powershell
node install\install-armor2.mjs --app "C:\Path\To\DeepSeek Harness" --profile desktop
# restart DSH, create a session with the 破甲 (armor) preset
node test/unit.mjs && node test/extreme.mjs && node test/stance-order.mjs && node test/redos.mjs
```

Verified on Windows + DSH 0.3.0 only. Licensed under the upstream **non-commercial** terms (see [LICENSE](./LICENSE)). Full manual: [docs/USAGE.md](./docs/USAGE.md).
