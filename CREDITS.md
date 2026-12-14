# 来源与改动说明（CREDITS）

## 上游

**无限N代 · dsh-infinite-gen-n** — https://github.com/Minglink/dsh-infinite-gen-n
作者：Minglink（无限一代至四代原作者）· 许可：非商业开源公益许可协议（[LICENSE](./LICENSE)，逐字保留）
交流论坛：https://openorigin.link/

本仓库是上游在 **DeepSeek Harness 0.3.0** 上的移植，不是独立项目，也不能按别的许可再分发。

## 文件对应关系

| 本仓库文件 | 与上游的关系 | sha256 |
| --- | --- | --- |
| `bundle/prompts/N1.md` | **逐字节相同**（上游 N1 破甲提示词，139,049 B） | `2c98f11cae040eee8d2471dcb030fedfefa6113465b36755375e67381fc4e713` |
| `bundle/normalize.js` | **逐字节相同**（输入归一化，纯函数） | `1693f95bde4774b22f6690b81db66c3727fd12240ba4acf8e722c3c8b1687f51` |
| `bundle/index.js` | 重写（上游 68,618 B → 本版 23,127 B） | `58a72d4ce076093cef69dc4f8c93aea329b88f6dc8f2db4f01ebc604b1de23d3` |
| `bundle/client.js` | 重写（上游 36,570 B → 本版 11,879 B） | `b8a046d9f271c2c49343f5cbbb3c236a059d70af214f0e28445a31db2e323d6e` |
| `bundle/cordis.patch.yml` | 由官方 `standard.patch.yml` 派生（`tools/build-preset.mjs`） | `16716ff552d5727489f6124bf23b0bfe6235d1d1a63942d4b3152fb76267d2a6` |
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
