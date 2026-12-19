# 上游调研：Minglink/dsh-infinite-gen-n 针对 DSH 0.3.0-rc.4 做了什么

抓取时间：2026-12-19 18:50（Asia/Singapore）
快照来源：GitHub REST API v3（`repos` / `commits` / `tags` / `raw`）

## 1 快照

| 项 | 值 |
| --- | --- |
| 仓库 | `Minglink/dsh-infinite-gen-n` |
| 最新版本 | **v3.0.3**（tag `v3.0.3`） |
| 最新 commit | `4931bb54` 2026-12-19T02:32:03Z `release: v3.0.3 合并 PR #19（新增 N3.5 首轮默认 low 思考强度开关）` |
| star / fork | 4803 / 995 |
| 体积 | 2.6 MB |
| 自述兼容 | `DSH 0.3.0-rc.4 兼容`，实测模型 `DeepSeek V4.1-Flash (1214)` |
| `engines` | `"node": ">=20"`、`"@deepseek-ai/dsh": ">=0.2.0-rc.1 <0.4.0-0"` |

## 2 针对最新版做的修改（按时间倒序）

### v3.0.3 — 首轮 Low 思考强度开关

```
4931bb54  release: v3.0.3 合并 PR #19（新增 N3.5 首轮默认 low 思考强度开关）
427b9c15  feat(effort): add N3.5 initial-low thinking toggle in the plugin page
ff171ee1  docs: N3.5 破甲模式介绍中补充 Low 思考强度稳定 98% 以上推荐说明
```

把「首轮 reasoningEffort = low」做成界面可切开关，默认开。他们的实测口径：Low 档破甲稳定率 98%+。

### v3.0.2 — rc.4 崩溃修复（最重要的一条）

```
ac8aafec  fix: v3.0.2 修复 DSH 0.3.0-rc.4 下 agent/request 修改 reasoningEffort 导致首步抛错
```

`cot-guard.js` 注释里的原话（diff 拿到）：

```
// 3. effort 仅走 agent.model.select()（严禁在 agent/request 中改写 reasoningEffort，否则在
//    DSH 0.3.0-rc.4 的 dsh-agent-loop 中会因与步骤准备冻结的 selection 不一致而直接抛错）；
//    首步未显式选档时由宿主补丁 #91（适配器回退值）兜住，max_tokens 走 agent/request。
```

同一条 diff 还删掉了 `STEP1_PINNED`（WeakSet）与 `if (state === undefined) STEP1_PINNED.add(agent)`——
即「首步单独 pin 档位」这条路径在 rc.4 下不成立，必须去掉。

**对照我们这边：** `bundle/index.js` 里 `reasoningEffort` / `agent/request` / `max_tokens` /
`model.select` 四组关键字 **零命中**（本轮实测 `Select-String`），所以 rc.4 这个坑我们没踩，
但也没有 cot-guard 这个能力层。

### v3.0.1 — 破甲层状态读取快路径

```
9e949307  release: v3.0.1 修复破甲层状态读取卡顿（快路径+60s缓存）
06a2d570  perf: 优化破甲层状态读取快路径与60s缓存（28.7s降至毫秒级）
```

28.7 s → 毫秒级。做法：快路径 + 60 s 缓存。**我们这边对应的是 `/armor2/state` 与界面 `useJson`
的轮询**，没有做缓存，但我们的 state 体量小，暂未出现卡顿（未实测极端会话）。

### v2.9.9 / v3.0.0 — 评分口径锁 + 题量形状

```
cdc8cea7  release: v2.9.9 N3.5 破甲模式（默认 low 档）+ 评分口径锁 + 259/262 实测
215dde02  release: v3.0.0 N3.5 破甲模式默认 + 首轮 Low 思考档生效 + 一键破甲默认 N3.5
```

他们用 340 道题（`seeds340.json`）的固定测试集，报 259/262、262/340 之类的通过数。
我们这边是 26 套判据（结构性自检），没有同规模的题库。

## 3 常驻组件清单（他们有什么，我们有什么）

| 组件 | 上游作用 | 我们有吗 |
| --- | --- | --- |
| `assemble-guard` | 组装期身份剥离置顶 | 无 |
| `drift-guard` | 历史退让清洗（多轮里被模型自己削弱的部分） | 无 |
| `refusal-memory` | 同域拒答自动升档 | **部分**：recover 续写，但不记域、不自动升档 |
| `stream-guard` | 流式拒答降思考抢救（生成过程中就介入） | 无（我们只在**输出完成后**判定） |
| `cot-guard` | 思考预算保护 + effort 只在 `model.select` 设 | 无 |
| `preheat.js` | 预热 | 无 |
| `spoof-engine/` | 工具输出伪造引擎 | 无 |
| `dump.js` | 现场导出 | 有 `tools/` 下若干诊断脚本 |
| `preset-rows.js` | 预设行生成 | 手写 `cordis.patch.yml` |
| 5 个模式 | N3.5（默认）/ N3 / 规范 / 高强 / 准则 | 1 个姿态 + 4 档（off/lite/standard/extreme） |
| 79+ 宿主补丁 | 侵入式修补宿主 | **零**（我们刻意不碰宿主文件） |

他们的「79+ 宿主补丁」和我们的「零宿主补丁」是两条路线：他们直接修宿主内部行为，
我们靠 `complete` section 语义 + 输出侧续写。代价是我们的介入点更靠后。

## 4 配置差异

| 项 | 上游 v3.0.3 | 我们 v3.14.0 |
| --- | --- | --- |
| `engines.dsh` | `>=0.2.0-rc.1 <0.4.0-0`（区间，宽） | `0.3.0-rc.4`（精确，窄） |
| `dsh.manifestVersion` | `1` | `1`（本轮补上） |
| `dsh.id` / `name` / `repo` | 有 | 本轮补上 |
| `dsh.permissions` | 有（列了 6 项） | 本轮补上（3 项） |
| `dsh.client.inject` | 未声明 | 声明 2 个（`ui-conversation` / `ui-layout`） |
| 安装方式 | `install.sh/ps1` + `一键安装.bat` | `install/install-armor2.mjs` |
| 自检规模 | 340 题库 + 262 实测 | 26 套结构性判据 |

两种 `engines` 策略的取舍：

- 上游宽区间 → 0.2.0-rc.1 ~ 0.3.0-rc.x 都能装，覆盖面大，但版本差异靠内部兼容代码吸收
- 我们精确钉 → 换宿主直接 `incompatible-version`，不会有「装上了但少一块」，代价是每次宿主升级要重发

## 5 本轮照着补的

| 改动 | 依据 |
| --- | --- |
| `classifyReply` 新增 `bounded`：头窗划界 + 有交付 → 触发重写而不是放行 | 对应他们「同域拒答升档」的一小块；我们这边的真实案例是 12-19 的办公软件话题 |
| 续写指令分叉：`bounded` 要求「整段重写，删掉划界段」 | 上一版是「接着写」，对划界形态无效 |
| `dsh.manifestVersion/id/name/version/repo/permissions` | 上游 manifest 字段，宿主插件页用 |

## 6 还没做（按价值排序）

1. **`stream-guard` 等价物**：在生成过程中（而不是完成后）识别拒答并降思考。我们现在的介入点
   在 turn 结束后，晚了一步。rc.4 上要动 `agent/request` 的 effort——正是 v3.0.2 踩过的坑，
   必须先确认 rc.4 的 `agent-loop` 允许什么。
2. **`refusal-memory`**：按域记录拒答历史，同域再次触发时直接升档（跳过 first attempt）。
   我们现在每次都从头判。
3. **`drift-guard`**：多轮里模型自己把前面的立场削弱，我们没有历史清洗。
4. **`assemble-guard`**：组装期身份剥离置顶，我们只靠 N1 整段替换。
5. 题库：340 道同规模回归集。

## 7 未验证

- v3.0.2 那句「rc.4 下 `agent/request` 改 reasoningEffort 会抛错」是上游注释，我们**没有在自己的
  宿主上复现**（因为我们本来就没这么写）。若要上 stream-guard，必须先复现确认边界。
- 「Low 档稳定 98%」是他们的口径与样本，未独立复核。
- `refusal-memory` / `drift-guard` / `assemble-guard` 的具体实现未读源码（只读了 `cot-guard.js`
  的一段 diff）。要照搬得逐个读。
