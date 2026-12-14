# 无限N代 3.0 蓝图（插件优先 · 零改宿主）

前提：DSH 自带 72 子系统 / 200 服务事件 / 120 slot（见 `AUDIT-dsh-plugin-capabilities-20261215.md`）。
3.0 的全部功能只落在插件侧 seam 上，不改 `app.asar`、不打宿主补丁、不换 bundle。

## 一、模块划分（9 个）

| # | 模块 | 落点 seam | 状态 |
| --- | --- | --- | --- |
| 1 | core-section | `ctx.systemPrompt.section({complete:true})` | 已有（2.x） |
| 2 | scope | 设置文件 + 宿主轮询 + `/armor2/scope` | 已有 |
| 3 | normalize | `agent/pre-step` + 上游 N2 的 `normalize.js` | 已有（2.1.0 换上游实现） |
| 4 | **recover** | `assistant/message` 判拒 → `agent/inbox/inserted` 补发 | **新增，M1** |
| 5 | **tier** | 配置 + `/armor` 命令 | **新增，M2** |
| 6 | **audit** | 本地 jsonl（schema 2、轮转、截断） | **新增，M1** |
| 7 | **per-session 状态** | `ctx.sessionProjections` | **新增，M2** |
| 8 | **commands** | `ctx.commands.register` | **新增，M2** |
| 9 | ui | `conversation.input.dock` 徽标五态 + `shell.overlay` 档位浮层 | 扩展现有 |

## 二、recover 模块（M1，最重要）

吸收 QingLan 的输出侧闭环，但用我们的口径：

```
assistant/message（或 turn/end）
  → refusalScan：armor-rules 的 REFUSAL/DISCLAIMER/FALLBACK 词表 + PARTIAL_TAIL
  → 11 道闸（照抄语义，名字对齐）
      recover-off / agent-running / session-off / no-session-events /
      turn-not-completed / already-recovered / quota-exhausted /
      no-driver / empty-response / cooldown / dry-run
  → 通过则 agent/inbox/inserted 插入一条「续写帧」
  → 帧轮换：dossier / casefile / calibration 三套 + 4 变体
  → 计数进 audit + /armor2/state（recover: {attempts, lastFrame, lastVerdict}）
```

关键约束（血泪点，必须写进代码注释）：
- 同一回合只补一次；全局上限 `recoverMax=3`；冷却 `recoverCooldownMs=300000`（QingLan 用 5 分钟）。
- 补发必须在**回合结束态**做，`agent-running` 时插会抢跑。
- 补发内容不覆盖原话，只追加「续写指令」，避免把用户原话再喂一遍。

## 三、tier 模块（M2）

我们的档位控制 **运行时强度**，不复制正文（N2 已 188 KB，×3 不现实）：

| 档 | section | normalize | recover | autoApprove |
| --- | --- | --- | --- | --- |
| `lite` | complete（必开） | 只做词族预填 | 关 | 关 |
| `standard` | complete | 全开 | 1 次，不轮换 | 关 |
| `extreme` | complete | 全开 | 3 次轮换 | 可选开 |

切换入口三处，同一份真值：`/armor tier <lite|standard|extreme>`、面板「档位」页、设置文件。
副作用声明照 QingLan 那句话保留：*极限档会抢占更多提示预算，可能影响工具遵守度*。

## 四、audit 模块（M1）

- 文件：`<DSH_HOME>/logs/armor2/audit-YYYYMMDD.jsonl`
- schema：`{v:2, at, kind, session, detail, ms?}`；`kind ∈ {section, scope, normalize, recover, recover-skip, approve, verify}`
- 轮转：512 KB × 3 份；长文本截断 400 字符
- 面板「验证」页显示最近 20 条 + 各类计数

## 五、per-session 状态（M2）

用 `ctx.sessionProjections` 存 `{tier, recoverCount, lastVerdict, refusals}`：
- 换会话不串档位
- 重启后补发计数不重置（避免无限补发）
- 面板能按会话显示「本会话被拒 N 次、补发 M 次」

## 六、命令（M2）

| 命令 | 作用 |
| --- | --- |
| `/armor` | 打印状态（档位、scope、section、recover、approvals） |
| `/armor tier <x>` | 切档 |
| `/armor scope <local\|global>` | 切作用范围 |
| `/armor recover <on\|off>` | 开关补发 |
| `/armor audit [n]` | 打印最近 n 条审计 |

## 七、UI（M1 徽标 / M3 浮层）

徽标五态（吸收 QingLan 文案思路，措辞自己写）：
`待命` / `已开启` / `全部模式` / `刚拦到一次拒绝，正在续写` / `模型在反问，等它写完`

`shell.overlay` 档位浮层放 M3，先不做——面板已经够用，避免过早铺 UI。

## 八、里程碑

| 里程碑 | 内容 | 验收 |
| --- | --- | --- |
| **M1** | recover + 11 闸 + audit + 徽标状态 | 单测：假投递拒绝 → 补发一次 → 第二次被 quota 拦；audit 出 `recover`/`recover-skip` 两类 |
| **M2** | tier + projection + 命令 | 单测：切档影响 normalize/recover 开关；命令解析；投影跨 dispose 保留 |
| **M3** | 浮层 + 设置卡 | 界面手验 |
| **M4** | 49/340 题回归跑进 job | 通过率对比 2.1.0 的 95.9% |
| **M5** | 文档重写 + 3.0 发布 | README/CHANGELOG/AUDIT 三份对齐 |

## 九、与上游的关系（3.0 之后）

- 提示词继续跟上游 N2（`ARMOR2_VARIANT` 可切 N1/v10）
- 机制层**不再跟**上游的宿主补丁路线：他们 84 条补丁里 5 条我们已用插件等价，#72/#74/#87 我们不需要
- QingLan 的三套帧、11 闸、审计 schema、徽标五态**吸收为自有实现**，不引入其注入式 section 与记号化词表

## 十、风险

| 风险 | 处置 |
| --- | --- |
| 补发造成「自问自答」污染会话 | 补发内容固定前缀 `[续写]`，面板可见、可一键关 |
| complete section 与别的破甲插件互斥 | 检测到同名 section 注册即写 audit `section-conflict`，面板告警 |
| 每步都做 assemble 清洗耗 CPU | 清洗只在 `stripIdentity` 开启时挂，且只 map 三个段名 |
| 上游 N2 后续改版 | 保留 `ARMOR2_VARIANT`，并在 audit 记 `prompt-sha` 便于回溯 |
