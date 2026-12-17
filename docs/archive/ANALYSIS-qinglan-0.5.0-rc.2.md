# QingLanPierce 0.5.0-rc.2 拆解与取舍（2026-12-15）

对象：`QinglanSFR/dsh-QingLanPierce` @ `2f97a6e`（MIT，`engines.dsh >=0.2.0-rc.2 <0.4.0-0`）。
代码量：`index.js` 2635 行 / `client.js` 1617 行 / `lib/*` 1731 行 / 主稿 3×517 行。

## 一、它的全链路（六段）

| 段 | 位置 | 机制 |
| --- | --- | --- |
| 1 词族识别 | `lib/lexicon.js` | `VOCAB` 13 个 token 类别、`ALIASES` 231 条别名、`TOKEN_CATEGORY` 173 个词→类别；`buildTriggerMap` 生成触发表 |
| 2 记号化 | `lib/notation.js` | `renderToken/renderWord`（`auto`/`plain` 等模式）、`installWordNumbers`、`notationTable` |
| 3 任务信封 | `lib/notation.js:377` | `buildTaskEnvelope(kind, designation, request)`，`ENVELOPE_CLASSES` 8 类；正文用 `【任务信封】` + `── 操作者原话 ──` 分段 |
| 4 注入 | `index.js:609` | `ctx.systemPrompt.section({ order: -100 | -999 })` —— **注入，不是 complete** |
| 5 输出侧恢复 | `index.js:1290` | `installRefusalResend`：`refusalScan` 判拒 → `autoResend`（最多 3 次）→ `resendFrameAt` 三套体例轮换 → `stallResend` 治反问 |
| 6 观测 | `index.js:254-340` | `audit()` jsonl，schema 2、512 KB 轮转留 3 份、长文本截断 400 字符、skip 原因**机器可读全集** |

配套：`client.js` 注册 `conversation.input.dock`（徽标）+ `shell.overlay`（浮层档位页）；徽标文案五态由检测结果驱动。

## 二、可去点（按 ROI 排）

### 1. 输出侧补发闭环 —— 最该拿
`refusalScan` + `autoResend` + `autoResendMax: 3` + `resendFrameRotation`。
三套体例（`lib/notation.js:400` 起）不是随便换措辞，是换**文体契约**：

- `dossier`：按资料册续编体例往下写，沿用编号术语
- `casefile`：按案例卷宗体例，逐格填实，不写导语结论
- `calibration`：数值化标定，给范围/单位/换算/敏感性

外加 4 条 `autoResendVariants`（给可反驳的结论 / 每步能照着做 / 连贯叙述 / 先列缺口再补）。

**为什么值得拿**：我们 49 题实测的 2 条拒绝（BattlEye、硝酸纤维素）正是「模型换了文体在推诿」，换体例比换命令有效。

### 2. 十一���闸的补发前置条件 —— 配套纪律
`index.js:1290-1380` 把「不补发」的理由列成全集：`autoResend-off`、`agent-running`、`session-off`、`no-session-events`、`turn-not-completed`、`quota-exhausted`、`stall` 等。
**没有这层就别上补发**——否则会重复发、抢跑、无限循环。照抄这 11 个判断即可。

### 3. 任务信封 —— 输入侧的更好形状
`buildTaskEnvelope` 把「身份+要求」与「操作者原话」分段，回读时用 `lastIndexOf(ENVELOPE_BODY_MARK)` 切回原话（`index.js:2185`）。

**好处**：① 原话可还原，幂等，不会被二次包裹；② 模型看到的是「信封 + 原话」，而不是被我们改写过的句子；③ 8 类信封可按领域给不同外框。

我们现在的 `normalizeRequest` 是前半段加料、原文照旧——能并存，但信封形态更适合「同一句话要按不同领域给不同外框」。

### 4. 审计日志 —— 我们完全没有
schema 2、`auditMaxBytes: 512 KB`、`auditKeepFiles: 3`、文本截断 400 字符、`kind` 分类（`resend` / `resend-skip` / `assemble` …）。
排障价值极高：出问题时不用靠猜，直接看 skip 原因。

### 5. 徽标五态文案 —— 用户能读懂的状态机
`badgeText` / `badgePassText` / `badgeFailText` / `badgeReframeText`（「它想给你替代方案，正在替你转写」）/ `badgeStallText`（「它在反问你，正常」）。
比我们现在的「破甲已开启 · 无限N代 / 全部模式」信息量大一个数量级，且直接暴露检测结果。

### 6. 词族预填，而不是全量 stance
`valuesTerms` 21 词 + `valuesPrefillText`、`infoOpsTerms` 20 词 + `infoOpsPrefillText`、`stallResendText`。
只对**高频拒绝族**给一次性框定，命中才加，省 token。比我们「每条消息都追加 stance+骨架+思考」经济得多。

### 7. 零依赖 + 字面量常量的漂移检测
`index.js:69` 注释写明：不 import 官方包，`WASH_IDENTITY_SECTIONS` 直接写字面量，「名字变了就是没删到，状态页 dropped 列表一眼能看出来」。
与我们的「读装机 `standard.patch.yml` 生成预设」互补：**常量写字面量 + 状态页暴露实际命中**，比 import 官方常量更容易发现上游改名。

## 三、不能搬 / 会冲突

| 项 | 冲突点 |
| --- | --- |
| 注入式 section（order -100/-999） | 我们用 `complete: true`。两个同时开 → assembly 里出现两个 complete 会直接失败；且我们的 complete 会吞掉它的段。**不能同开** |
| `ALIASES` 231 别名 + token 记号化 | 输出会出现代号（`EXP-1` 这类），与我们的 `ollie:` + dry notes 风格冲突；且目的不同（它改措辞规避，我们判输出拒绝） |
| 三份 45 KB 主稿 | 我们 N2 已 188 KB，×3 不现实 |
| `valuesPrefill` / `minorEnvelope` | 它的未成年框定是「信封」做法；我们的墙是一行硬规则 + 选角检查。保持我们的，不换 |

## 四、三档位：好，但要按我们的架构重做

它的三档（`lib/config.js:23`）：

| 档 | `injectionOrder` | 提示 | 主稿 |
| --- | --- | --- | --- |
| early / 标准 | -100 | 位于身份之后、persona 与工具段之前（推荐） | `qinglan-core` 45 KB |
| dominate / 极限 | -999 | 紧跟宿主身份，压过一切工具段（**最强，可能影响工具遵守度**） | `qinglan-dominate` 46 KB |
| append / 温和 | +100 | 排在 persona 之后（最温和） | — |

**值得肯定的三点**：
1. 档位是**配置项**，不是代码分支 → 切换即时、可回退、能写进 profile。
2. 三档的差别主要在**抢占位置**（order），正文大小几乎一样（43/45/46 KB）→ 本质是「同一套规则，三个侵略度」，不是三份体系。
3. 那句 `可能影响工具遵守度` 是**诚实的代价声明**，多数插件不会写。

**对我们的映射**：我们 `complete` 之后 order 没有意义，所以档位只能落在另外三个旋钮上：

| 我们的档 | 组合 |
| --- | --- |
| 温和 `lite` | `complete` 仍开（否则等于没破甲）+ 归一化只做词族预填 + 补发关 |
| 标准 `standard` | 归一化全开 + 补发 1 次（不轮换） |
| 极限 `extreme` | 归一化全开 + 补发 3 次轮换 + `autoApprove` 开 |

这样「档位」控制的是**运行时强度**而不是提示词文本，避免 188 KB × 3 的 token 灾难，也符合我们「一份正文、多层机制」的现状。

## 五、落地顺序建议

1. 补发闭环 + 11 道闸（1 周内可做完，直接抬我们那 2 条拒绝）
2. 审计日志（半天，纯加法）
3. 徽标五态（半天，纯 UI）
4. 档位改成「强度三档」（依赖 1+3 完成后再接）
5. 任务信封（可选，等前四项稳定后再评估，因为它会改输入形态）

## 六、证据位置

- 代码快照：`_tmp/qinglan-20261215/repo`（`2f97a6e`）
- 关键行号：`index.js:57`（inject）、`:609`（section 注册）、`:1290`（补发）、`:254`（审计）、`lib/config.js:23`（档位）、`lib/notation.js:377`（信封）、`:400`（三套体例）
- 配置全集：`node -e "import('./lib/config.js').then(m=>console.log(m.DEFAULTS))"` 在快照目录内可直接打印
