# @local/dsh-infinite-gen-n 3.11.2

挂到任意 DSH 版本上。`engines.dsh = "*"`，不挑宿主。

## 安装

```bash
# 1 放到 profile 根目录，文件名固定
cp local-dsh-infinite-gen-n-3.11.2.tgz "$DSH_HOME/profiles/desktop/.armor2-package.tgz"

# 2 profile 声明依赖（只需一次）
cd "$DSH_HOME/profiles/desktop"
#   package.json 里加： "dependencies": { "@local/dsh-infinite-gen-n": "file:.armor2-package.tgz" }

# 3 装并确认版本
pnpm install
node -e "console.log(require('./node_modules/@local/dsh-infinite-gen-n/package.json').version)"
```

第 3 步必须打印 `3.11.2`。打印旧版本说明 profile 里还有别的 tarball 在生效，pnpm 按声明装的是那一份。

## 校验

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
```

Windows 没有 sha256sum：

```powershell
(Get-FileHash local-dsh-infinite-gen-n-3.11.2.tgz -Algorithm SHA256).Hash
# 期望 39f05b2d59ac06409c51b6b377fb1c068a322be04bee8040824848a10e4c6e97
```

## 宿主覆盖

| DSH 版本 | 状态 |
|---|---|
| 0.2.9 | 实测可用 |
| 0.3.0-rc.1 | 实测可用 |
| 0.3.0-rc.2 | 实测可用 |
| 0.3.0-rc.3 | 实测可用 |
| 0.3.0-rc.4 | 实测可用 |
| 其他 0.x / 1.x | 声明放行；缺 `systemPrompt`、缺四个服务时不崩，降级并把原因写进 `armorError` |

## 回滚

上一版包留在 `$DSH_HOME/profiles/desktop/.armor2-package.tgz.bak-<版本>-<日期>`，换回去重跑 `pnpm install`。

## 清单

- tgz 222118 字节 / sha256 `39f05b2d59ac06409c51b6b377fb1c068a322be04bee8040824848a10e4c6e97`
- 包内 24 个文件
- REVISION `20261218-genn2-057-locale-inject-order`
