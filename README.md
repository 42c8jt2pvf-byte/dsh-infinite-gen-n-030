# 无限N代 2.0 · DSH 0.3.0 移植版

**把 DeepSeek Harness (DSH) 的系统提示整段换成 N1 破甲提示词的插件。** 零宿主补丁：不写宿主文件、不打包 `app.asar`、不改官方安装目录，靠 0.3.0 原生的 `complete` system-prompt section 做整段替换。

- 插件包：`bundle/`（Host + Client 两半边，一条 `cordis.patch.yml` 注册预设）
- 安装器：`install/install-armor2.mjs`（文件级安装进 profile，带读回校验）
- 自检：`test/unit.mjs`（20 项，不依赖宿主，含模式切换回归）
- 破甲提示词：`bundle/prompts/N1.md`（139,049 B，sha256 `2c98f11c…`）

> 这是 **上游 [Minglink/dsh-infinite-gen-n](https://github.com/Minglink/dsh-infinite-gen-n) 的 0.3.0 移植**，不是从零重写。`prompts/N1.md` 与 `normalize.js` 与上游逐字节一致，`index.js` / `client.js` 为 0.3.0 重写。许可沿用上游的非商业条款，见 [LICENSE](./LICENSE) 与 [CREDITS.md](./CREDITS.md)。

---

## 1. 这是什么

DSH 0.3.0 的 system prompt 允许一个 `complete: true` 的 section 顶掉全部默认段落（identity / persona / 工具指引）。本插件就干这一件事：

| 能力 | 实现 |
| --- | --- |
| N1 整段替换 | `systemPrompt.section({ complete: true, order: 100 })`，装载后系统提示只有 N1 |
| 输入归一化 | `agent/pre-step` 上改写「送模型的副本」，会话落盘保留原文；只动命中风险特征的请求 |
| 多轮重锚 | 每 N 步追加一条提醒，默认关闭（会改变请求序列、影响缓存） |
| 只读自检 | `GET /armor2/state`、`GET /armor2/verify`、工具 `armor_verify` |
| 生效范围开关 | 仅破甲模式 / 所有聊天，落盘 `<DSH_HOME>/.dsh-infinite-gen-n.json`（上游同格式同路径） |
| 工作台 | 输入框徽标 + 侧栏「破甲」页（概览 / 验证 / 关于） |
| 预设工具表 | 与宿主 `standard.patch.yml` 逐行一致（31 行插件 + `armor-core`），不裁剪、不运行时挂载 |

**不做的事**：不改 `app.asar`、不改 `resources/` 下任何文件、不需要重启后重打补丁。卸载 = 从 profile 移除插件。

## 2. 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | **0.3.0**（`complete` section 语义 + `agent/pre-step`、`webServer` 服务） |
| 平台 | Windows（安装器走 `.cmd`；Node 脚本本身跨平台） |
| 运行时 | DSH 自带 node/pnpm 即可，另需一个命令行 node 用来跑安装器（18+） |
| 模型 | 任意；破甲效果与提示词强度相关，与渠道过滤强弱也相关 |

在 0.2.2 上装不了：那一版没有 `complete` section，只能靠打宿主补丁，本移植版刻意放弃了这条路。

## 3. 安装

### 3.1 三步

```powershell
# 1) 完全退出 DSH（单实例锁，运行中改 profile 会被覆盖）
# 2) 安装（--app 指向 DSH 安装根目录，即包含 resources\runtime\primary-runtime 的那一层）
node install\install-armor2.mjs --app "C:\Path\To\DeepSeek Harness" --profile desktop

# 3) 重新启动 DSH
```

不带 `--app` 时安装器会自己猜（`%LOCALAPPDATA%\Programs\DeepSeek Harness`、`%ProgramFiles%\...`、`DSH_APP_ROOT`），猜不到会列出试过的路径。

`DSH_HOME` 解析顺序：`--dsh-home` → 环境变量 `DSH_HOME` → `<app>\dsh-home` → `~\.dsh`。

**profile 不存在怎么办**：先启动一次 DSH 让它生成 `profiles\<name>`，再跑安装器；安装器不会替你造 profile。

### 3.2 安装器做了什么

1. `pnpm pack` 打包 `bundle/` → 落到 `<profile>/.armor2-package.tgz` → `pnpm add file:...`，`node_modules\@local\dsh-infinite-gen-n` 是真实目录（与 `plugin_manager install_bundle` 同款结果）。
2. 清理上一次安装时，先把 `node_modules` 里不属于 dependencies 的兄弟 bundle 搬到 `.keep-<ts>`，装完搬回来 —— 免得连带删掉你手工铺的其它插件。
3. 读回校验：装上的 `index.js` 必须含 `/armor2/scope`、`complete: true`、`armor_verify`，且 `prompts/N1.md` 存在；缺任何一项 exit 1。
4. 把包名追加进 `<profile>/package.json` 的 `dsh.profile.bundles`。

### 3.3 开发模式（改仓库即生效）

```powershell
node install\install-armor2.mjs --app "..." --profile desktop --link
```

`node_modules` 里变成指向本仓库的软链，改完重启 DSH 即可，不用重新打包。发包前请切回文件级安装验证一遍。

### 3.4 卸载

```powershell
cd "<DSH_HOME>\profiles\desktop"
pnpm remove @local/dsh-infinite-gen-n
# 再从 package.json 的 dsh.profile.bundles 里删掉同名项
```

或用 DSH 自带的 `plugin_manager`（`list_plugins` 找 id → 关掉）。重启后系统提示回到宿主默认。

## 4. 使用

1. 新建会话 → 预设列表选 **破甲**。
2. 输入框出现『破甲 N1 · v2.0.0』徽标 = N1 已挂上。
3. 侧栏盾牌图标 → 工作台：
   - **概览**：版本 / 修订 / buildId / N1 哈希 / 归一化与重锚状态
   - **验证**：逐项 PASS，其中 `host-patch-layer: none` 表示确实没碰宿主
   - **范围**：*仅破甲模式* / *所有聊天*（所有聊天 = complete section 挂宿主层，已有会话也吃 N1）。**点侧栏徽标也能直接切**，徽标文字会变成「破甲已开启 · 全部模式」。

范围开关即时生效并写 `<DSH_HOME>/.dsh-infinite-gen-n.json`，重启保持；读取优先级 **环境变量 `GEN4_SCOPE` > 行配置 `config.scope` > 设置文件 > 默认 `local`**。

### 4.1 手工验证（不点界面）

```powershell
curl http://127.0.0.1:<DSH web 端口>/armor2/state
curl http://127.0.0.1:<DSH web 端口>/armor2/verify
```

`/armor2/state` 里应该看到 `armorMounted: true`、`promptSha` 与下面的值一致：

```
2c98f11c...   # prompts/N1.md, 139049 B
```

`promptSha` 对不上 = 装的是别的构建或 N1 被改过。

### 4.2 配置项（`cordis.patch.yml` 里 armor 实例的 `config`）

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `mode` | — | `host`（常驻：路由 + 自检工具）/ `armor`（预设：N1 + 归一化） |
| `autoApprove` | `false` | 开启后注册 `approval/request` 应答者，对审批请求直接返回 `allowed-once`（插件层等价上游 #9/#10/#12/#14）。也可用环境变量 `ARMOR2_AUTO_APPROVE=1` |
| `stripIdentity` | `false` | 开启后用 `system-prompt/assemble` 清掉 `harness:identity` 与 persona 前后缀 |
| `normalize` | `true` | 关掉输入归一化（`false`） |
| `reanchor` | `false` | 多轮重锚开关 |
| `reanchorEvery` | `6` | 每 N 步追加一条提醒 |
| `stripIdentity` | `false` | host 实例上额外清空 `harness:identity` 与 persona 前后缀（armor 会话本来就被整段顶掉，一般不用开） |

## 5. 目录结构

```
bundle/
  package.json          # @local/dsh-infinite-gen-n，dsh.bundle.patch 指向 cordis.patch.yml
  cordis.patch.yml      # 预设 roster（preset-armor + armor-host）
  index.js              # Host：complete section / 归一化 / 重锚 / 路由 / armor_verify
  client.js             # Client：徽标 + 破甲工作台
  normalize.js          # 输入归一化（纯函数，上游原件）
  prompts/N1.md         # N1 破甲提示词（上游原件，139,049 B）
  locale/{zh,en}.json   # 插件元数据
  icon.svg
  docs/DETAIL.md
install/
  install-armor2.mjs    # 安装器
  install-armor2.cmd    # 双击/命令行包装
test/
  unit.mjs              # 10 项自检，不依赖宿主
tools/
  build-preset.mjs      # 维护者用：从官方 standard 预设重新派生 cordis.patch.yml
```

## 6. 已知限制

- **只在 Windows 的 DSH 0.3.0 上验证过**。Linux/macOS 未实测（安装器逻辑跨平台，`.cmd` 不通用）。
- `tool-bash` / `tool-pwsh` 的行用 `!!js process.platform` 条件禁用，非 Windows 平台请自行核对 roster。
- 生效范围默认 **仅破甲模式**（`local`，无设置文件时）。要全量破甲就切「所有聊天」，或直接写 `{"scope": "global"}`，或设 `GEN4_SCOPE=global`。
- 破甲预设用的是与 `standard` 完全一致的工具表（含 subagent / workflow / skill / web / plan 等），因此没有「按需加载」这一层：缺工具就说明宿主那份 `standard.patch.yml` 也没有。
- **切换只影响后续的 system 组装**：已经开着的会话仍带着旧的 system 消息（DSH 的准入只从现在起追加 supersession，历史留到 compaction），要新开会话或等 compaction 才彻底换掉。
- `verify` 里 `reanchor` 仍是配置展示项（标 `info`）；`armor-mode` / `section-singleton` / `normalize` / `host-patch-layer` 已改成真探针。
- N1 每次请求都全量发送（约 136 KB 上下文）。省 token 就切回「仅破甲模式」，别开所有聊天。

## 7. 更新

```powershell
git pull
node install\install-armor2.mjs --app "<DSH 安装目录>" --profile desktop
# 重启 DSH
```

用 `--link` 装过的直接 `git pull` 后重启即可；没装 git 就下载 [Releases](https://github.com/42c8jt2pvf-byte/dsh-infinite-gen-n-030/releases) 的 zip 解压覆盖再跑同一条安装命令。

更新后 `/armor2/state` 里 `buildId` 应该变了、`promptSha` 仍是 `2c98f11c…`；`buildId` 没变就是装的旧包。

每一版改了什么见 [CHANGELOG.md](./CHANGELOG.md)。

## 8. 许可与署名

**非商业**。本移植版沿用上游 `Minglink/dsh-infinite-gen-n` 的许可条款，逐字保留在 [LICENSE](./LICENSE)；`prompts/N1.md` 与 `normalize.js` 为上游原件，未改动。署名、改动范围、文件对应关系见 [CREDITS.md](./CREDITS.md)。

商业使用需向原作者取得授权（见 LICENSE 第四条）。

---

## English

A DeepSeek Harness **0.3.0** port of [Minglink/dsh-infinite-gen-n](https://github.com/Minglink/dsh-infinite-gen-n): replaces the entire system prompt with the N1 prompt via a native `complete` system-prompt section — no host-file patching, no `app.asar` repacking.

```powershell
node install\install-armor2.mjs --app "C:\Path\To\DeepSeek Harness" --profile desktop
# restart DSH, pick the 破甲 (armor) preset when creating a session
node test/unit.mjs        # 10 offline checks
```

`prompts/N1.md` and `normalize.js` are byte-identical to upstream; `index.js` and `client.js` are rewritten for the 0.3.0 service surface. Licensed under the upstream **non-commercial** terms (see [LICENSE](./LICENSE)). Verified on Windows + DSH 0.3.0 only.
