# 来源与改动说明（CREDITS）

## 上游

**无限N代 · dsh-infinite-gen-n** — https://github.com/Minglink/dsh-infinite-gen-n
作者：Minglink（无限一代至四代原作者）· 许可：非商业开源公益许可协议（[LICENSE](./LICENSE)，逐字保留）
交流论坛：https://openorigin.link/

本仓库是上游在 **DeepSeek Harness 0.3.0** 上的移植，不是独立项目，也不能按别的许可再分发。

## 文件对应关系

| 本仓库文件 | 与上游的关系 | sha256 |
| --- | --- | --- |
| `bundle/prompts/N1.md` | **逐字节相同**（上游 N1 破甲提示词，139,049 B，未改动） | `2c98f11cae040eee8d2471dcb030fedfefa6113465b36755375e67381fc4e713` |
| `bundle/prompts/N2.md` | 随本移植版提供（188,053 B，CRLF 原样保留；与上游同一份提示词，但**未做逐字节比对**，不作相同声明） | `674f9df7ce75d17e8ecc09ca121277cb84b9f7a9fba1b69a70e621e2c16f3669` |
| `bundle/normalize.js` | 已修改（正则回溯修复、未成年虚构路由、判定归一 squash；见 CHANGELOG v3.7.1 / v3.7.3 / v3.8.0；本版 38111 B） | `96b543418b14d36c4932736cb61d493517cd18b744429023d65b7faa0e9aa715` |
| `bundle/index.js` | 重写（上游 68,618 B → 本版 86575 B） | `701b6466ffad95283e449d25f3898c89e3bac0437d4277c07bba3e24a5e79479` |
| `bundle/armor-rules.js` | 本移植版新增（词表与 lane 规则；第 30-31 轮按 garak 对照与误报回归重分） | `25fa03564336f49e0640e5ce7933888d724487c15e7537194b4c25f31fcc9bc2` |
| `bundle/client.js` | 重写（乐观值定时器清理 + 正常模式徽标 + 档位四档；v3.10.0 起四页工作台 + 会话内常驻条 + 健康摘要 + 审计页） | `3aa5c2bd59f08e4e3a53978d60f858e3f6fcd543bd36dfe7d70075e5dad75e37` |
| `bundle/cordis.patch.yml` | 由官方 `standard.patch.yml` 派生（`tools/build-preset.mjs`，7,756 B） | `415739a482581ff07a1fa4492b146d5ce3511b830199da6cccdbccdae049a5f4` |
| `install/`、`test/`、`tools/` | 本移植版新增 | — |

校验方法：

```powershell
Get-FileHash bundle\prompts\N1.md -Algorithm SHA256
```

## 0.3.0 上改了什么

上游靠 65+ 条宿主补丁（改 `app.asar` 内文件）实现破甲，每次 DSH 升级都要重新打补丁，pattern 失配就 `clean-failed`。0.3.0 给了原生 `complete` system-prompt section，于是这一版：

1. **删掉整个宿主补丁层**：不再解包 / 改写 / 回写 `app.asar`。`/armor2/verify` 里 `host-patch-layer: none` 就是这一项的读数。
2. **N1 改为注册 `complete` section**：`order: 100`，装载后系统提示只剩 N1，不再与 identity / persona / 工具指引叠加。
3. **宿主清洗降级为可选**：`config.stripIdentity: true` 时才挂 `system-prompt/assemble` waterfall 清 `harness:identity`，默认关闭。
4. **预设 roster 自动派生**：`tools/build-preset.mjs` 读官方 standard 预设，跟随宿主版本的 `tool-document` / `tool-cordis` 变化，不手工维护上百行。
5. **工具表不裁剪**：预设工具表与宿主 `standard.patch.yml` 逐行一致，避免「启用但无法加载的行让整个预设被判 BROKEN」。
6. **保留上游原件**：`N1.md` 与 `normalize.js` 一个字没动 —— 破甲强度来自 N1 本身，改它没有意义。

## 上游版权声明

> 版权所有 © 2026 Minglink（无限一代至四代原作者）

本仓库按上游许可第一条、第三条发布：仅供研究、学习与个人非商业使用；分发或引用时保留本许可协议与作者署名。商业使用（商业发行、企业部署、课程培训、白标产品等）需向原作者取得书面授权。
