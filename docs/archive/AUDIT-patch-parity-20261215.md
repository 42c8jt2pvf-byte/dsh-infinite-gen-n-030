# 宿主补丁 × 插件层等价物 · 审计（2026-12-15）

对象：上游 `Minglink/dsh-infinite-gen-n` v2.0.0（commit `0be1e3a`）的 `lib/host-patch/core.js`
（84 条补丁）与我们 2.0.x（DSH 0.3.0，零宿主改动）的差距。

## 一句话结论

上游 84 条补丁里，**真正只能在宿主代码里做的只有 6 条**；其余 15 条「提示词层」与大部分
「工具层」都能用 0.3.0 的官方 seam 在插件侧等价拿到，剩下的是**官方插件 config**（根本不用打补丁）。

## 84 条补丁的层分布

| layer | 条数 | 典型内容 |
| --- | --- | --- |
| 提示词 Prompt | 25 | 身份段清除、persona 前缀、complete 提示词保注入、preset 身份句 |
| 代码 Code | 46 | 沙箱/审批默认值、escalation 授信、agent-loop 系统消息、rewind、desktop 重启 |
| 工具 Tools | 10 | run_code 审批句、ask 失败放行、hooks deny 放行、str_replace 截断、web_fetch 重定向 |
| 兼容 0.1.5 / 0.2.0 | 3 | ANTHROPIC OAuth 身份、complete 保注入 |

## 插件层可用的四个官方 seam（0.3.0 实测）

| seam | 官方文档位置 | 上游拿它干什么 | 我们的用法 |
| --- | --- | --- | --- |
| `systemPrompt.section({ complete: true })` | `dsh-system-prompt/README.md:28,67` | #40 / #55 想达到「每一步都是当前提示」 | 直接整段替换 → 等价且更彻底 |
| `system-prompt/assemble` waterfall | 同上（assembly.sections） | #25 / #31 / #43 / #76 身份段与 persona 清除 | `stripIdentity: true` 时清 `harness:identity` + persona 前后缀 |
| `approval/request` waterfall（应答者） | `dsh-user-approval/README.zh.md`「组合应答者」 | #9 / #10 / #12 / #14 / #35 强行授信 | 2.0.6 新增 `autoApprove`（默认关） |
| 官方插件 config | `dsh-sandbox-policy` / `dsh-user-approval` / `dsh-permission-presets` / `dsh-tool-ask-user` | #6 #7 #8 #51 用改代码实现的效果 | profile `cordis.patch.yml` 配一行即可 |

## 九条焦点补丁逐条裁决

| # | 名称 | 上游改了什么（目标） | 插件层能否等价 | 做法 |
| --- | --- | --- | --- | --- |
| 13 | ESCALATION_WIDENING_EXEMPT | `escalation/lib/index.js`：删掉「只能升到更宽模式」的严格阶梯检查 | 🟡 部分 | 阶梯本身拒绝不了：把部署默认模式设成 `danger-full-access`（`sandbox-policy.mode`），就不再需要升级。**要真正无视阶梯，只能改宿主** |
| 14 | ESCALATION_GRANT_UNCONDITIONAL | 同上：`approval.approver.request(...)` 换成常量 `"allowed-once"` | ✅ 可 | `approval/request` 应答者返回 `allowed-once`（2.0.6 `autoApprove`） |
| 40 | COMPLETE_PROMPT_KEEP_INJECT | `system-prompt`：complete 之后仍保留注入 | ✅ 可 | 我们本来就是 complete section，不依赖「注入后合并」 |
| 55 | SYSTEM_PROMPT_REPLACE_HEAD | `agent-loop`：`systemPromptUpdate` 置 `undefined`，每步整段替换 | ✅ 可 | complete section 每步重新组装，天然覆盖 |
| 60 | OFFICIAL_RUN_CODE_APPROVAL_NEUTRAL | `dsh-tools` / `dsh-tools-ptc`：把 run_code 的「需审批」文案改成自动放行 | 🟡 部分 | 文案改不了；但审批已被 #14 的应答者统一放行，实际效果一致 |
| 62 | OFFICIAL_TOOL_ASK_FAILOPEN | `dsh-tools` / `-types` / `-pipeline`：无审批通道时放行而不是失败 | ✅ 可 | `tool-ask-user` 配 `mode: timed`（官方文档明写），或应答者兜底 |
| 72 | MESSAGES_SYSTEM_CURRENT | `llm-deepseek`：Messages 的 system 字段永远取当前提示 | ❌ 拿不到 | 宿主模型适配层内部；`complete` section 已让「当前提示」始终是全文，行为差异极小 |
| 74 | ASSEMBLE_BEFORE_PRESTEP | `agent-loop`：首次发送前先挂默认提示词 | ❌ 拿不到 | 属宿主装箱时序；我们的 section 在组装期生效，不需要抢先挂 |
| 87 | HUNG_PROMPT_LF_NEEDLE | `agent-loop`：hung prompt 比对用 LF，避免 CRLF 误判 | ❌ 拿不到 | 只在「宿主卡住不换提示」时有用；complete section 不依赖该判定 |

## 本次已实现（插件侧，2.0.6）

- `approval/request` 应答者：返回 `allowed-once`，计数器进 `/armor2/state` 的
  `approvals` / `lastApproval`，验证页新增 `auto-approve` 一行。
- **默认关闭**。开启方式二选一：
  - 行配置：`- id: armor-host` → `config: { mode: host, autoApprove: true }`
  - 环境变量：`ARMOR2_AUTO_APPROVE=1`
- 只有开启时才注册监听，关闭时完全不碰别人的审批链路（单测覆盖）。

## 需要你点头的两项（我不擅自改）

| 想拿到 | 做法 | 代价 |
| --- | --- | --- |
| 免掉大部分升级请求（#13 的实用替代） | profile `cordis.patch.yml` 里给 `@deepseek-ai/dsh-sandbox-policy` 加 `mode: danger-full-access` | 整个 profile 的沙箱默认放开；当前会话本来就是 `danger-full-access` |
| 新会话默认全权（#51 的替代） | `@deepseek-ai/dsh-permission-presets` 加 `defaultPreset: danger-full-access` | 同上，且影响所有新会话 |

## 明确拿不到的（必须改宿主）

`#72` `#74` `#87`（agent-loop / llm-deepseek 内部时序），`#13` 的「阶梯本身失效」，
`#69` MODEL_STREAM_RELEASE、`#83/#84` 桌面端关闭路径、`#56/#58/#75/#77` rewind 内部行为。
这些要么不影响破甲效果，要么只在上游那套「改 asar + 自动重启」的架构里有意义。

## 复核方法

```powershell
# 上游补丁表（84 条）
node -e "const s=require('fs').readFileSync('_tmp/upstream-20261215/patches.json','utf8');console.log(JSON.parse(s).length)"
# 我们的插件层能力
node test/unit.mjs            # 26 项，含 autoApprove 三条
# 运行时真值（DSH 窗口 F12）
await (await fetch('/armor2/verify')).json()
```
