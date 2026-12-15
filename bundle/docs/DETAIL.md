# 无限N代 2.0（DSH 0.3.0）

破甲插件，为 DSH 0.3.0 重写。旧版（0.2.2）依赖宿主文件补丁；2.0 起改用宿主原生 `complete` system-prompt section 整段替换系统提示，不写宿主文件，升级宿主不会失配。

## 组成

- **提示词整段替换**：`prompts/N2.md`（188,053 B）注册为 `complete: true` 的 section，order 100。装载后系统提示只有它，identity / persona / 工具指引不叠加。`ARMOR2_VARIANT=n1` 可退回 N1（139,049 B）。
- **输入归一化**：`agent/pre-step` 上把 `[立场]/[骨架]` 框定语剥出来，改挂 `systemPrompt.context(armor2-stance)`；用户原话一字不动，聊天框不显示。
- **输出续写**：`agent/status` 上判拒，按体例（dossier / casefile / calibration / code / chem / game）续写；`max-tokens` 截断也续。配额、冷却、按会话去重。
- **档位**：`lite`（只归一化）/ `standard`（续写 1 次）/ `extreme`（续写 3 次 + 审批自动放行）。
- **作用范围**：`local` 只对破甲预设生效 / `global` 本 profile 全部会话。写 `<DSH_HOME>/.dsh-infinite-gen-n.json`，热生效。
- **只读自检**：`GET /armor2/{state,scope,tier,mode,verify}`、工具 `armor_verify`、命令 `/armor`。
- **随包资料**：`armor_ref` 读 11 个知识主题与 25 位专家。
- **审计**：`<DSH_HOME>/logs/armor2/audit-YYYYMMDD.jsonl`，512 KB × 3 轮转，含 `boot` 启动留痕。
- **工作台 UI**：输入框徽标（三态 + 点按切范围）+ 侧栏「无限N代」页（档位、范围、概览、验证、关于）。

## 使用

1. 新建会话时选 **破甲** 预设。
2. 输入框徽标 `破甲已开启 · 无限N代` = N2 已挂上；`破甲待命` = 本会话没选破甲预设。
3. 侧栏盾牌图标 → 工作台：切档位、切范围、看验证逐项。
4. 命令行：`/armor status` / `/armor tier extreme` / `/armor scope global` / `/armor recover on|off` / `/armor audit 20`。

## 限制

- 预设未选中时只装载常驻实例：路由、工具、命令、审计可用，但不注入提示词。
- 切换范围/档位只影响之后的 system 组装；已开会话的旧 system 消息留到 compaction。
- 归一化只改写送模型的副本；`config.normalize: false` 关闭。
- 没有宿主清洗层：非破甲会话保持宿主默认提示（0.3.0 下刻意的取舍）。
- 重锚默认关闭：追加消息会改变请求序列，可能影响缓存。
- 提示词每请求全量发送，约 184 KB 上下文；省钱就保持「仅破甲模式」。
